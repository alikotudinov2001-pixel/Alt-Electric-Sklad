import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
head = (root/'src'/'head.html').read_text(encoding='utf-8')
logo = (root/'src'/'logo-96.b64').read_text().strip()
head = head.replace('<header class="top"><div class="brand"><div class="logo">С</div><div><b>Склад</b><small>Учёт оборудования</small></div></div></header>',
 '<header class="top"><div class="brand"><img class="logoimg" src="data:image/png;base64,' + logo + '" alt="" width="46" height="46"></div><div class="userbox" id="userbox"></div></header>')
head = re.sub(r'<div class="bottomnote">[^<]*</div>', '<div class="bottomnote" id="bottomnote"></div>', head)
pwa = ('<meta name="robots" content="noindex,nofollow"><link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">')
extra = ('<style>.userbox{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)}.action.small{padding:6px 10px;font-size:12px}'
 '.empty.warn{color:#a33;background:#fff1ef;border:1px solid #efc7c1;border-radius:10px;margin-bottom:10px}.where .r{background:#fdecea;color:#a33}'
 '.setup{background:white;border:1px solid var(--line);border-radius:13px;padding:22px;display:grid;gap:10px;max-width:460px}.setup h2{margin:0}.setup p{margin:0;color:var(--muted)}'
 '.login{position:fixed;inset:0;background:var(--bg);display:none;align-items:center;justify-content:center;padding:18px;z-index:20}.login.open{display:flex}'
 'html{-webkit-text-size-adjust:100%;text-size-adjust:100%}html,body,button,input,select,summary,a{touch-action:manipulation}button{-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}.stockline{display:none;font-size:12px;color:var(--muted);margin-top:3px}.stockline b{color:var(--ink)}.addbanner{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#eef6f0;border:1px solid #cfe5d6;color:var(--green);border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:13px}.outhead .btns{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}@media(max-width:680px){input,select,textarea{font-size:16px!important}.stockline{display:block}.where .home{display:none}.outhead .btns .action{padding:8px 10px;font-size:13px}}'
 '.safety{text-align:center;padding:6px 4px 2px}.warnsign{width:132px;height:119px;display:block;margin:4px auto 6px}.safety h2{font-size:23px;line-height:1.25;margin:6px 0 18px}.safety .action{width:100%;padding:13px;font-size:16px}'
 '.logoimg{width:46px;height:46px;border-radius:12px;display:block}'
 '.err{color:#a33;font-size:13px;min-height:18px}@media(max-width:680px){.userbox .who{display:none}}</style>')
login = ('<div class="login" id="login"><form class="modal" id="loginForm"><h2>Склад · вход</h2><p>Войдите под учётной записью сотрудника</p>'
 '<div class="field"><label>Логин</label><input id="loginEmail" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="ваш логин" required></div>'
 '<div class="field"><label>Пароль</label><input id="loginPass" type="password" autocomplete="current-password" required></div>'
 '<div class="err" id="loginErr"></div><div class="foot"><button type="button" class="action" id="loginReset">Забыли пароль?</button>'
 '<button class="action primary" id="loginBtn">Войти</button></div></form></div>')
app = (root/'src'/'app.js').read_text(encoding='utf-8')
NL = chr(10)
body = extra + login + '<script>' + NL + app + NL + '</script></body></html>' + NL
# Hosted version (GitHub Pages): PWA links + Firebase config -> shared cloud mode.
web = head.replace('<title>', pwa + '<title>') + body.replace('<script>', '<script src="firebase-config.js"></script>' + NL + '<script>', 1)
(root/'docs'/'index.html').write_text(web, encoding='utf-8')
# Standalone single file: no external files, local mode (data only in this browser).
(root/'sklad-inventory-app.html').write_text(head + body, encoding='utf-8')
print('built docs/index.html', len(web), '+ sklad-inventory-app.html', len(head + body))
