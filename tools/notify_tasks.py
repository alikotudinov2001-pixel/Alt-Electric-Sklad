"""Пуш-уведомления о новых и изменённых задачах.

Запускается GitHub Actions каждые 5 минут. Берёт из Firestore только задачи с pushPending=true
(если их нет — почти не тратит чтений), отправляет FCM получателям и снимает отметку.
Пустой список assignees = всем сотрудникам, кроме автора.
"""
import json, os, sys, urllib.parse
from datetime import datetime, timezone

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

SITE_URL = os.environ.get('SITE_URL', './')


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


def message(task, doc_id):
    text = task.get('text') or ''
    body = task.get('title') or 'Новая задача'
    if text: body += '\n' + text
    if task.get('due'):
        y, m, d = task['due'].split('-'); body += f'\nСрок: {d}.{m}.{y}'
    # FCM принимает до 4 КБ, длинный список оборудования обрезаем — полностью он в приложении
    if len(body) > 500: body = body[:497] + '…'
    return {'title': 'Задача', 'body': body, 'url': SITE_URL + '#tasks', 'tag': 'task-' + doc_id[:60]}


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
        'limit': 20}})
    r.raise_for_status()
    pending = [x['document'] for x in r.json() if 'document' in x]
    print('Задач к отправке:', len(pending))
    if not pending: return

    r = s.get(docs + '/config/access'); r.raise_for_status()
    staff = {str(e).strip().lower() for e in fields(r.json()).get('emails') or []}
    tokens, page = [], None
    while True:
        r = s.get(docs + '/pushTokens', params={'pageSize': 300, **({'pageToken': page} if page else {})}); r.raise_for_status()
        j = r.json()
        tokens += [(d['name'].rsplit('/', 1)[1], fields(d)) for d in j.get('documents', [])]
        page = j.get('nextPageToken')
        if not page: break

    failed = False
    for d in pending:
        task, doc_id = fields(d), d['name'].rsplit('/', 1)[1]
        sent = retry = 0
        if task.get('status') != 'done':
            who, data = recipients(task, staff), message(task, doc_id)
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
        r = s.patch(f'{docs}/tasks/{urllib.parse.quote(doc_id, safe="")}', params=[
            ('updateMask.fieldPaths', 'pushPending'), ('updateMask.fieldPaths', 'pushSent'), ('updateMask.fieldPaths', 'pushedAt'),
            ('currentDocument.updateTime', d['updateTime'])], json={'fields': {
                'pushPending': {'booleanValue': False}, 'pushSent': {'integerValue': str(sent)},
                'pushedAt': {'timestampValue': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}}})
        if not r.ok and r.status_code not in (400, 404, 409): r.raise_for_status()
        print('Отправлено устройств:', sent)     # названия задач в публичный журнал не пишем
    if failed: sys.exit(1)


if __name__ == '__main__':
    main()
