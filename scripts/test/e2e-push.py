# Уведомления в настоящем Chromium. Подписку у Google заменяет локальный приёмник (в песочнице внешней сети нет),
# а само уведомление service worker получает и показывает по-настоящему: событие push подаётся через CDP.
# python3 scripts/test/e2e-push.py http://localhost:4183 http://127.0.0.1:4193/
import sys, json, re, time, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.sync_api import sync_playwright
BASE, SINK = sys.argv[1], sys.argv[2]
sys.argv = ['x', BASE]
src = open(__file__.replace('e2e-push', 'e2e-pwa')).read()
exec(src[:src.index('def watch(pg)')])          # те же подмены jsdelivr и счёт проверок
exec(src[src.index('def watch(pg)'):src.index('with sync_playwright()')])
got = []
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get('content-length') or 0); got.append((self.path, dict(self.headers), self.rfile.read(n))); self.send_response(201); self.end_headers()
    def log_message(self, *a): pass
srv = HTTPServer(('127.0.0.1', int(SINK.rstrip('/').rsplit(':', 1)[1])), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
FAKE = """(() => { let sub = null; const p = PushManager.prototype;
 const b = u => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
 p.getSubscription = async () => sub;
 p.subscribe = async o => { if (!o.userVisibleOnly || o.applicationServerKey.length !== 65) throw new Error('bad options');
  const k = await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'}, true, ['deriveBits']); const raw = b(await crypto.subtle.exportKey('raw', k.publicKey)), auth = b(crypto.getRandomValues(new Uint8Array(16)));
  const endpoint = '%s' + Math.random().toString(36).slice(2);
  return sub = { endpoint, options: { applicationServerKey: o.applicationServerKey.buffer }, unsubscribe: async () => { sub = null; return true; }, toJSON: () => ({ endpoint, keys: { p256dh: raw, auth } }) }; }; })()""" % SINK

def signup(pg, nick):
    pg.goto(BASE + '/app/', wait_until='load'); pg.wait_for_selector('#gate', state='visible'); pg.click('#gateswitch button')
    pg.fill('#nick', nick); pg.fill('#pass', 'secret-push'); pg.fill('#again', 'secret-push'); pg.click('#go'); pg.wait_for_selector('#gate', state='hidden')
def post(pg, method, path, body): return pg.evaluate("([m,p,b]) => api(m,p,b)", [method, path, body])
def notes(pg): return pg.evaluate("navigator.serviceWorker.ready.then(r => r.getNotifications()).then(l => l.map(n => ({t:n.title,b:n.body,tag:n.tag})))")
vis = lambda pg, s: pg.locator(s).is_visible()

with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', args=['--no-proxy-server'])
    ca, cb = stub_cdn(b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True)), stub_cdn(b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True))
    cb.add_init_script(FAKE)
    a, m = watch(ca.new_page()), watch(cb.new_page())
    signup(a, 'Пётр'); signup(m, 'Мила')
    post(a, 'POST', '/api/friends', {'nick': 'Мила'}); post(m, 'POST', '/api/friends', {'nick': 'Пётр'})
    ok(m.evaluate("Notification.permission") != 'granted' and not got, 'само ничего не включается')
    cb.grant_permissions(['notifications'], origin=BASE)
    m.click('#friendstab'); m.wait_for_selector('#frbell', state='visible')
    ok('Включить' in m.locator('#frbell').inner_text(), 'в списке друзей предложено включить уведомления', m.locator('#frbell').inner_text())
    m.click('#frpeople .say2'); m.wait_for_selector('#chatbell', state='visible'); m.screenshot(path='/tmp/p-bell.png')
    m.click('#chatbell button'); m.wait_for_selector('#chatbell', state='hidden'); ok(m.evaluate('pushOn'), 'включились из переписки')
    m.click('#chatback'); m.wait_for_function("document.querySelector('#frbell').textContent.includes('Выключить')"); m.screenshot(path='/tmp/p-on.png'); m.click('#frclose')

    post(a, 'POST', '/api/messages', {'with': 'Мила', 'text': 'Едем в Рим?'}); 
    for _ in range(30):
        if got: break
        time.sleep(.1)
    ok(len(got) == 1 and got[0][1].get('Content-Encoding') == 'aes128gcm' and 'Рим'.encode() not in got[0][2], 'сервер отправил зашифрованное уведомление')

    # то же содержимое, как его расшифрует браузер
    cdp = cb.new_cdp_session(m); regs = []
    cdp.on('ServiceWorker.workerRegistrationUpdated', lambda e: regs.extend(e['registrations'])); cdp.send('ServiceWorker.enable'); m.wait_for_timeout(800)
    rid = [r['registrationId'] for r in regs if '/app/' in r['scopeURL']][-1]
    push = lambda d: cdp.send('ServiceWorker.deliverPushMessage', {'origin': BASE, 'registrationId': rid, 'data': json.dumps(d)})
    push({'from': 'Пётр', 'text': 'Едем в Рим?', 'unread': 1}); time.sleep(.8)
    ok(notes(m) == [{'t': 'Пётр', 'b': 'Едем в Рим?', 'tag': 'chat:Пётр'}], 'телефон показал уведомление: от кого и что', notes(m))
    m.wait_for_function("document.querySelector('#friendstab .badge').textContent === '1' && !document.querySelector('#friendstab .badge').hidden"); ok(True, 'значок на «Друзьях» обновился сразу')

    # нажатие: приложение открыто
    m.evaluate("navigator.serviceWorker.dispatchEvent(new MessageEvent('message', {data: {type: 'open-chat', from: 'Пётр'}}))")
    m.wait_for_selector('#chatlog .m'); ok('Рим' in m.locator('#chatlog').inner_text(), 'нажатие открывает переписку')
    time.sleep(.6); ok(notes(m) == [], 'прочитанное уведомление убирается')
    post(a, 'POST', '/api/messages', {'with': 'Мила', 'text': 'Ау'}); push({'from': 'Пётр', 'text': 'Ау', 'unread': 1})
    m.wait_for_function("document.querySelector('#chatlog').textContent.includes('Ау')", timeout=3000); ok(True, 'в открытой переписке новое видно сразу')
    # нажатие: приложение было закрыто
    m.goto(BASE + '/app/?chat=' + 'Пётр', wait_until='load'); m.wait_for_selector('#chatlog .m')
    ok(m.locator('#chath').inner_text() == 'Пётр' and m.evaluate('location.search') == '', 'из закрытого приложения открывается та же переписка')
    m.wait_for_function('pushOn'); ok(True, 'после перезапуска уведомления остались включены')
    m.click('#chatback'); m.wait_for_selector('#frbell', state='visible'); m.click('#frbell button'); time.sleep(.6)
    n = len(got); post(a, 'POST', '/api/messages', {'with': 'Мила', 'text': 'тихо'}); time.sleep(.4); ok(len(got) == n, 'выключил — больше не приходят')
    m.reload(); m.wait_for_selector('#friendstab', state='visible'); time.sleep(.6); ok(not m.evaluate('pushOn'), 'и сами обратно не включаются')

    ios = stub_cdn(b.new_context(**p.devices['iPhone 13'])); ios.add_init_script("delete window.PushManager; delete window.Notification")
    i = watch(ios.new_page()); signup(i, 'Айфон'); i.click('#friendstab'); i.wait_for_selector('#frbell', state='visible')
    ok('на экран' in i.locator('#frbell').inner_text(), 'в Safari на iPhone подсказано сначала установить')
    i.click('#frbell button'); i.click('#instclose'); ok(not vis(i, '#inst'), 'и показаны шаги поверх окна')
    b.close()
failed = [n for c, n in checks if not c]
print(f'проверок: {len(checks)}, прошло: {len(checks) - len(failed)}')
if errors: print('ошибки страницы:', *errors, sep='\n  ')
sys.exit(1 if failed or errors else 0)
