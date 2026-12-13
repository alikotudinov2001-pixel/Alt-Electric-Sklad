"""Пуш-уведомления о новых и изменённых задачах.

Запускается GitHub Actions каждые 5 минут. Берёт из Firestore только задачи с pushPending=true
(если их нет — почти не тратит чтений), отправляет FCM получателям и снимает отметку.
Пустой список assignees = всем сотрудникам, кроме автора.
"""
import json, os, sys, urllib.parse
from datetime import datetime, timezone, timedelta

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

SITE_URL = os.environ.get('SITE_URL', './')
TZ = timezone(timedelta(hours=5))      # Казахстан, UTC+5
SUMMARY_HOUR = 20                      # вечерний итог задач админам — после 20:00


def val(v):
    """Firestore REST value -> Python."""
    if 'integerValue' in v: return int(v['integerValue'])
    if 'arrayValue' in v: return [val(x) for x in v['arrayValue'].get('values', [])]
    if 'mapValue' in v: return {k: val(x) for k, x in v['mapValue'].get('fields', {}).items()}
    return None if 'nullValue' in v else next(iter(v.values()), None)


def fields(doc):
    return {k: val(x) for k, x in doc.get('fields', {}).items()}


def recipients(task, staff):
    """Кому слать: выбранные сотрудники, а если никто не выбран — все, кроме автора."""
    chosen = {str(e).strip().lower() for e in task.get('assignees') or []}
    if chosen: return chosen & staff
    return staff - {str(task.get('createdBy') or '').lower()}


def day(due):
    y, m, d = due.split('-'); return f'{d}.{m}'


def message(tasks, key):
    """Одна задача — заголовок и подробности; пачка (batch) — одним уведомлением списком."""
    first = tasks[0]
    if len(tasks) == 1:
        title = 'Задача' + (' на ' + day(first['due']) if first.get('due') else '')
        body = (first.get('title') or 'Новая задача') + ('\n' + first['text'] if first.get('text') else '')
    else:
        title = f'Задачи{" на " + day(first["due"]) if first.get("due") else ""}: {len(tasks)}'
        body = '\n'.join('• ' + (t.get('title') or '') for t in tasks)
    # FCM принимает до 4 КБ, длинный текст обрезаем — полностью он в приложении
    if len(body) > 500: body = body[:497] + '…'
    return {'title': title, 'body': body, 'url': SITE_URL + '#tasks', 'tag': 'task-' + key[:60]}


def load_tokens(s, docs):
    tokens, page = [], None
    while True:
        r = s.get(docs + '/pushTokens', params={'pageSize': 300, **({'pageToken': page} if page else {})}); r.raise_for_status()
        j = r.json()
        tokens += [(d['name'].rsplit('/', 1)[1], fields(d)) for d in j.get('documents', [])]
        page = j.get('nextPageToken')
        if not page: break
    return tokens


def push(s, project, docs, tokens, who, data):
    """Отправить data всем устройствам из who. Возвращает (доставлено, временных ошибок)."""
    sent = retry = 0
    for tok_id, tok in tokens:
        if str(tok.get('email') or '').lower() not in who: continue
        r = s.post(f'https://fcm.googleapis.com/v1/projects/{project}/messages:send', json={'message': {
            'token': tok.get('token') or tok_id,
            'webpush': {'headers': {'Urgency': 'high', 'TTL': '86400'}, 'data': data}}})
        if r.ok: sent += 1
        elif r.status_code in (400, 404) and ('UNREGISTERED' in r.text or 'not a valid FCM' in r.text):
            s.delete(f'{docs}/pushTokens/{urllib.parse.quote(tok_id, safe="")}')   # устройство отписалось
        else:
            retry += 1; print('FCM ошибка', r.status_code, r.text[:200])
    return sent, retry


def summary(s, project, docs, now=None):
    """Раз в день после 20:00: админам — что из задач на сегодня не сделано и у кого."""
    if now is None and os.environ.get('TASKS_SUMMARY') != '1': return     # включается в tasks.yml
    now = now or datetime.now(TZ)
    if now.hour < SUMMARY_HOUR: return
    today = now.strftime('%Y-%m-%d')
    mark = f'{docs}/notified/tasks-summary-{today}'
    if s.get(mark).ok: return                                   # уже отправляли сегодня
    r = s.post(docs + ':runQuery', json={'structuredQuery': {
        'from': [{'collectionId': 'tasks'}],
        'where': {'fieldFilter': {'field': {'fieldPath': 'due'}, 'op': 'EQUAL', 'value': {'stringValue': today}}},
        'limit': 200}})
    r.raise_for_status()
    tasks = [fields(x['document']) for x in r.json() if 'document' in x]
    left = [t for t in tasks if t.get('status') != 'done']
    if tasks and left:
        r = s.get(docs + '/config/access'); r.raise_for_status()
        acc = fields(r.json())
        admins = {str(e).strip().lower() for e in acc.get('admins') or []}
        names = acc.get('names') or {}
        def name(e):
            login = str(e).split('@')[0]
            return str(names.get(login) or login.capitalize())
        lines = ['• ' + (t.get('title') or '') + (' — ' + ', '.join(name(e) for e in t.get('assignees')) if t.get('assignees') else '') for t in left]
        body = '\n'.join(lines)
        if len(body) > 500: body = body[:497] + '…'
        data = {'title': f'Итог дня: не сделано {len(left)} из {len(tasks)}', 'body': body, 'url': SITE_URL + '#tasks', 'tag': 'summary-' + today}
        sent, retry = push(s, project, docs, load_tokens(s, docs), admins, data)
        print(f'Итог дня: не сделано {len(left)} из {len(tasks)}, отправлено устройств: {sent}')
        if retry and not sent: return                           # попробуем в следующий запуск
    else:
        print('Итог дня: задач на сегодня нет или всё сделано' if tasks else 'Итог дня: задач на сегодня нет')
    s.patch(mark, json={'fields': {'at': {'timestampValue': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}}})


def reminders(s, project, docs, now=None):
    """Напоминалка: когда наступило время — пуш автору напоминания."""
    now = now or datetime.now(timezone.utc)
    r = s.post(docs + ':runQuery', json={'structuredQuery': {
        'from': [{'collectionId': 'reminders'}],
        'where': {'fieldFilter': {'field': {'fieldPath': 'pushPending'}, 'op': 'EQUAL', 'value': {'booleanValue': True}}},
        'limit': 300}})
    r.raise_for_status()
    due = []
    for x in r.json():
        if 'document' not in x: continue
        d = x['document']; rem = fields(d)
        try: at = datetime.fromisoformat(str(rem.get('at') or '').replace('Z', '+00:00'))
        except ValueError: at = None
        if rem.get('status') == 'done' or at is None or at <= now: due.append((d, rem))
    if not due: return
    tokens = load_tokens(s, docs)
    for d, rem in due:
        doc_id = d['name'].rsplit('/', 1)[1]
        sent = retry = 0
        if rem.get('status') != 'done' and rem.get('at'):
            body = str(rem.get('text') or '')
            if len(body) > 500: body = body[:497] + '…'
            data = {'title': 'Напоминание', 'body': body, 'url': SITE_URL + '#rem', 'tag': 'rem-' + doc_id[:60]}
            sent, retry = push(s, project, docs, tokens, {str(rem.get('createdBy') or '').lower()}, data)
            if retry and not sent: continue                       # попробуем в следующий запуск
        r = s.patch(f'{docs}/reminders/{urllib.parse.quote(doc_id, safe="")}', params=[
            ('updateMask.fieldPaths', 'pushPending'), ('updateMask.fieldPaths', 'pushSent'),
            ('currentDocument.updateTime', d['updateTime'])], json={'fields': {
                'pushPending': {'booleanValue': False}, 'pushSent': {'integerValue': str(sent)}}})
        if not r.ok and r.status_code not in (400, 404, 409): r.raise_for_status()
        print(f'Напоминание: отправлено устройств: {sent}')      # текст в публичный журнал не пишем


def main():
    if not os.environ.get('FIREBASE_SA'):
        print('Секрет FIREBASE_SA ещё не добавлен — пропускаю'); return
    sa = json.loads(os.environ['FIREBASE_SA'])
    project = sa['project_id']
    creds = service_account.Credentials.from_service_account_info(sa, scopes=[
        'https://www.googleapis.com/auth/datastore',
        'https://www.googleapis.com/auth/firebase.messaging'])
    creds.refresh(Request())
    s = requests.Session()
    s.headers['Authorization'] = 'Bearer ' + creds.token
    docs = f'https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents'

    r = s.post(docs + ':runQuery', json={'structuredQuery': {
        'from': [{'collectionId': 'tasks'}],
        'where': {'fieldFilter': {'field': {'fieldPath': 'pushPending'}, 'op': 'EQUAL', 'value': {'booleanValue': True}}},
        'limit': 100}})
    r.raise_for_status()
    pending = [x['document'] for x in r.json() if 'document' in x]
    # «Вам везут оборудование» и другие разовые уведомления (коллекция notices).
    r = s.post(docs + ':runQuery', json={'structuredQuery': {
        'from': [{'collectionId': 'notices'}],
        'where': {'fieldFilter': {'field': {'fieldPath': 'pushPending'}, 'op': 'EQUAL', 'value': {'booleanValue': True}}},
        'limit': 50}})
    notices = [x['document'] for x in r.json() if 'document' in x] if r.ok else []
    if not r.ok: print('notices', r.status_code)
    print('Задач к отправке:', len(pending), '· уведомлений:', len(notices))
    try:
        reminders(s, project, docs)
    except Exception as e:
        print('Напоминалка: ошибка', e)
    try:
        summary(s, project, docs)
    except Exception as e:                                       # итог — не главное, отправку задач не ломаем
        print('Итог дня: ошибка', e)
    if not pending and not notices: return

    r = s.get(docs + '/config/access'); r.raise_for_status()
    staff = {str(e).strip().lower() for e in fields(r.json()).get('emails') or []}
    tokens = load_tokens(s, docs)

    # Задачи, созданные одной пачкой, отправляем одним уведомлением.
    groups = {}
    for d in pending:
        task, doc_id = fields(d), d['name'].rsplit('/', 1)[1]
        groups.setdefault(task.get('batch') or doc_id, []).append((d, task, doc_id))

    failed = False
    for d in notices:
        n, doc_id = fields(d), d['name'].rsplit('/', 1)[1]
        who = {str(e).strip().lower() for e in n.get('to') or []} & staff
        body = n.get('body') or ''
        if len(body) > 500: body = body[:497] + '…'
        data = {'title': n.get('title') or 'Уведомление', 'body': body, 'url': SITE_URL, 'tag': 'notice-' + doc_id[:60]}
        sent = retry = 0
        for tok_id, tok in tokens:
            if str(tok.get('email') or '').lower() not in who: continue
            r = s.post(f'https://fcm.googleapis.com/v1/projects/{project}/messages:send', json={'message': {
                'token': tok.get('token') or tok_id,
                'webpush': {'headers': {'Urgency': 'high', 'TTL': '86400'}, 'data': data}}})
            if r.ok: sent += 1
            elif r.status_code in (400, 404) and ('UNREGISTERED' in r.text or 'not a valid FCM' in r.text):
                s.delete(f'{docs}/pushTokens/{urllib.parse.quote(tok_id, safe="")}')
            else:
                retry += 1; print('FCM ошибка', r.status_code, r.text[:200])
        if retry and not sent:
            failed = True; continue
        r = s.patch(f'{docs}/notices/{urllib.parse.quote(doc_id, safe="")}', params=[
            ('updateMask.fieldPaths', 'pushPending'), ('updateMask.fieldPaths', 'pushSent')], json={'fields': {
                'pushPending': {'booleanValue': False}, 'pushSent': {'integerValue': str(sent)}}})
        if not r.ok and r.status_code not in (400, 404, 409): r.raise_for_status()
        print(f'Уведомление: отправлено устройств: {sent}')
    for key, items in groups.items():
        sent = retry = 0
        live = [t for _, t, _ in items if t.get('status') != 'done']
        if live:
            who, data = recipients(live[0], staff), message(live, key)
            for tok_id, tok in tokens:
                if str(tok.get('email') or '').lower() not in who: continue
                r = s.post(f'https://fcm.googleapis.com/v1/projects/{project}/messages:send', json={'message': {
                    'token': tok.get('token') or tok_id,
                    'webpush': {'headers': {'Urgency': 'high', 'TTL': '86400'}, 'data': data}}})
                if r.ok: sent += 1
                elif r.status_code in (400, 404) and ('UNREGISTERED' in r.text or 'not a valid FCM' in r.text):
                    s.delete(f'{docs}/pushTokens/{urllib.parse.quote(tok_id, safe="")}')   # устройство отписалось
                else:
                    retry += 1; print('FCM ошибка', r.status_code, r.text[:200])
        if retry and not sent:
            failed = True; continue     # ничего не ушло — попробуем в следующий запуск
        # Снимаем отметку, только если задачу не изменили, пока мы отправляли (иначе отправится новая версия).
        for d, _, doc_id in items:
            r = s.patch(f'{docs}/tasks/{urllib.parse.quote(doc_id, safe="")}', params=[
                ('updateMask.fieldPaths', 'pushPending'), ('updateMask.fieldPaths', 'pushSent'), ('updateMask.fieldPaths', 'pushedAt'),
                ('currentDocument.updateTime', d['updateTime'])], json={'fields': {
                    'pushPending': {'booleanValue': False}, 'pushSent': {'integerValue': str(sent)},
                    'pushedAt': {'timestampValue': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}}})
            if not r.ok and r.status_code not in (400, 404, 409): r.raise_for_status()
        print(f'Задач: {len(items)}, отправлено устройств: {sent}')     # названия задач в публичный журнал не пишем
    if failed: sys.exit(1)


if __name__ == '__main__':
    main()
