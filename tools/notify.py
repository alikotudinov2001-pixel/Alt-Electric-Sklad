"""Напоминания о невозвращённых выездах.

Запускается GitHub Actions по расписанию. Читает склад из Firestore (сервисный аккаунт,
секрет FIREBASE_SA), ищет выезды «На выезде», у которых демонтаж закончился больше 12 часов
назад, и отправляет пуш (FCM) на устройства того, кто оформил выезд. Стационар не трогает.
Отправленное запоминает в коллекции notified, чтобы не слать одно и то же каждые 15 минут;
если время демонтажа изменили, напоминание придёт снова.
"""
import json, os, sys, urllib.parse
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

OVERDUE = timedelta(hours=12)      # время на демонтаж и дорогу после окончания демонтажа
GIVE_UP = timedelta(hours=72)      # старше этого не напоминаем (например, после долгого простоя)
LOCAL_TZ = ZoneInfo('Asia/Almaty')
SITE_URL = os.environ.get('SITE_URL', './')

if not os.environ.get('FIREBASE_SA'):
    print('Секрет FIREBASE_SA ещё не добавлен — пропускаю'); sys.exit(0)
sa = json.loads(os.environ['FIREBASE_SA'])
PROJECT = sa['project_id']
creds = service_account.Credentials.from_service_account_info(sa, scopes=[
    'https://www.googleapis.com/auth/datastore',
    'https://www.googleapis.com/auth/firebase.messaging'])
creds.refresh(Request())
S = requests.Session()
S.headers['Authorization'] = 'Bearer ' + creds.token
DOCS = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents'


def val(v):
    """Firestore REST value -> Python."""
    if 'stringValue' in v: return v['stringValue']
    if 'integerValue' in v: return int(v['integerValue'])
    if 'doubleValue' in v: return v['doubleValue']
    if 'booleanValue' in v: return v['booleanValue']
    if 'timestampValue' in v: return v['timestampValue']
    if 'nullValue' in v: return None
    if 'arrayValue' in v: return [val(x) for x in v['arrayValue'].get('values', [])]
    if 'mapValue' in v: return {k: val(x) for k, x in v['mapValue'].get('fields', {}).items()}
    return None


def list_docs(collection):
    out, token = [], None
    while True:
        params = {'pageSize': 300}
        if token: params['pageToken'] = token
        r = S.get(f'{DOCS}/{collection}', params=params); r.raise_for_status()
        j = r.json()
        for d in j.get('documents', []):
            out.append((d['name'].rsplit('/', 1)[1], {k: val(x) for k, x in d.get('fields', {}).items()}))
        token = j.get('nextPageToken')
        if not token: return out


def parse_time(iso):
    try: return datetime.fromisoformat(iso.replace('Z', '+00:00'))
    except Exception: return None


now = datetime.now(timezone.utc)

# 1. Выезды «На выезде» с временем демонтажа
trips = {}
for _, item in list_docs('items'):
    for m in item.get('moves') or []:
        if m.get('type') != 'out' or not m.get('qty'): continue
        key = m.get('tripId') or m.get('id')
        t = trips.setdefault(key, {'place': m.get('place') or 'точка', 'teardown': '', 'emails': set(), 'items': 0})
        t['items'] += 1
        if m.get('teardownAt') and m['teardownAt'] > t['teardown']: t['teardown'] = m['teardownAt']
        if m.get('byEmail'): t['emails'].add(m['byEmail'].lower())

due = {}
for key, t in trips.items():
    td = parse_time(t['teardown']) if t['teardown'] else None
    if td and td + OVERDUE <= now < td + OVERDUE + GIVE_UP and t['emails']:
        due[key] = t
print(f'Выездов на выезде: {len(trips)}, пора напомнить: {len(due)}')
if not due: sys.exit(0)

# 2. Уже напомненные (по тому же времени демонтажа) пропускаем
notified = {doc_id: data for doc_id, data in list_docs('notified')}
tokens = list_docs('pushTokens')


def doc_id(key): return urllib.parse.quote(key, safe='')


for key, t in due.items():
    did = doc_id(key)
    if notified.get(did, {}).get('teardownAt') == t['teardown']: continue
    when = parse_time(t['teardown']).astimezone(LOCAL_TZ).strftime('%d.%m %H:%M')
    data = {
        'title': 'Выезд не возвращён на базу',
        'body': f'«{t["place"]}»: демонтаж закончился {when}. Проверьте оборудование и нажмите «Вернулось на базу».',
        'url': SITE_URL, 'tag': 'trip-' + did[:60]}
    sent = 0
    for tok_id, tok in tokens:
        if (tok.get('email') or '').lower() not in t['emails']: continue
        r = S.post(f'https://fcm.googleapis.com/v1/projects/{PROJECT}/messages:send', json={'message': {
            'token': tok.get('token') or tok_id,
            'webpush': {'headers': {'Urgency': 'high', 'TTL': '86400'}, 'data': data}}})
        if r.ok: sent += 1
        elif r.status_code in (400, 404) and ('UNREGISTERED' in r.text or 'not a valid FCM' in r.text or 'INVALID_ARGUMENT' in r.text):
            S.delete(f'{DOCS}/pushTokens/{urllib.parse.quote(tok_id, safe="")}')   # устройство отписалось
        else:
            print('FCM ошибка', r.status_code, r.text[:200])
    print(f'{t["place"]}: отправлено {sent}')
    if sent:  # если у человека ещё не включены уведомления, попробуем снова в следующий раз
        S.patch(f'{DOCS}/notified/{did}', json={'fields': {
            'teardownAt': {'stringValue': t['teardown']},
            'sentAt': {'timestampValue': now.strftime('%Y-%m-%dT%H:%M:%SZ')}}}).raise_for_status()
