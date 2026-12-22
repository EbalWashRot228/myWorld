# Проверка входа и сохранения в настоящем браузере: сайт и макет базы запускает scripts/test/dev-server.mjs
# python3 scripts/test/e2e-accounts.py [http://localhost:4180]
import sys, json, re, time
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4180'
NM = '/opt/npm-tools/node_modules/'
STUB_TOPO = "window.topojson={feature:()=>({type:'FeatureCollection',features:[]}),mesh:()=>null};"
STUB_ATLAS = "export default {type:'Topology',objects:{countries:{type:'GeometryCollection',geometries:[]},land:{type:'GeometryCollection',geometries:[]}},arcs:[]};"
errors, checks = [], []

def ok(cond, name, extra=''):
    checks.append((bool(cond), name))
    if not cond: print('✗', name, extra)

def new_page(ctx):
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    def route(r):
        u = r.request.url
        if 'd3-array' in u: r.fulfill(path=NM + 'd3-array/dist/d3-array.min.js', content_type='text/javascript')
        elif 'd3-geo' in u: r.fulfill(path=NM + 'd3-geo/dist/d3-geo.min.js', content_type='text/javascript')
        elif 'topojson-client' in u: r.fulfill(body=STUB_TOPO, content_type='text/javascript')
        elif 'world-atlas' in u: r.fulfill(body=STUB_ATLAS, content_type='text/javascript', headers={'access-control-allow-origin': '*'})
        else: r.abort()
    pg.route(re.compile(r'https://cdn\.jsdelivr\.net/.*'), route)
    return pg

def gate_visible(pg): return pg.locator('#gate').is_visible()
def toast_text(pg): return pg.locator('#toast span').inner_text() if pg.locator('#toast').is_visible() else ''
def note(pg): return pg.locator('#gatenote').inner_text() if pg.locator('#gatenote').is_visible() else ''

def sign_in(pg, nick, pw, expect_create=False):
    if expect_create: pg.click('#gateswitch button')
    pg.fill('#nick', nick); pg.fill('#pass', pw)
    if expect_create: pg.fill('#again', pw)
    pg.click('#go')
    pg.wait_for_selector('#gate', state='hidden', timeout=8000)

def add_city(pg, city, country):
    if pg.locator('#openform').is_visible(): pg.click('#openform')
    pg.fill('#city', city); pg.fill('#country', country)
    with pg.expect_response(lambda r: '/api/places' in r.url and r.request.method == 'PUT' and r.status != 308, timeout=8000) as info:
        pg.click('#add')
    return info.value

def me(pg):
    r = pg.request.get(BASE + '/api/me', headers={'X-Globe': '1'})
    return r.status, (r.json() if r.status == 200 else None)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx1 = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, service_workers='block')
    pg = new_page(ctx1)
    pg.goto(BASE + '/app/', wait_until='load')
    pg.wait_for_selector('#gate', state='visible', timeout=8000)
    ok(gate_visible(pg), 'без входа показан экран входа')
    ok('на сервере' in pg.locator('#fine').inner_text(), 'в подписи сказано, что глобус хранится на сервере', pg.locator('#fine').inner_text())
    pg.screenshot(path='/tmp/e2e-gate.png')

    # --- слабый ввод
    pg.fill('#nick', 'A'); pg.fill('#pass', 'abcdefgh'); pg.click('#go')
    ok('два символа' in note(pg), 'короткий ник отклоняется', note(pg))
    pg.fill('#nick', 'Тест Один'); pg.fill('#pass', '123'); pg.click('#go')
    ok('6 символов' in note(pg), 'короткий пароль отклоняется', note(pg))

    # --- создание
    pg.fill('#nick', 'Тест Один'); pg.fill('#pass', 'test-pass-123'); pg.click('#go')
    pg.wait_for_function("document.querySelector('#gatenote').textContent.includes('Аккаунта с ником')")
    ok(pg.locator('#go').inner_text() == 'Войти', 'вход с неизвестным ником: ошибка, аккаунт не создаётся', note(pg))
    pg.click('#go'); time.sleep(.6)
    ok(gate_visible(pg), 'и второе нажатие «Войти» его тоже не создаёт')
    ok('Зарегистрировать аккаунт' in pg.locator('#gateswitch').inner_text() and not pg.locator('#again').is_visible(), 'внизу «Зарегистрировать аккаунт»')
    pg.click('#gateswitch button')
    ok(pg.locator('#gatehead').inner_text() == 'Регистрация' and pg.input_value('#nick') == 'Тест Один', 'экран регистрации, ник сохранился')
    pg.fill('#pass', 'test-pass-123'); pg.fill('#again', 'test-pass-124'); pg.click('#go')
    ok('не совпадают' in note(pg), 'разные пароли не проходят', note(pg))
    pg.fill('#again', 'test-pass-123'); pg.screenshot(path='/tmp/e2e-signup.png'); pg.click('#go')
    pg.wait_for_selector('#gate', state='hidden', timeout=8000)
    ok(pg.locator('#who span').inner_text() == 'Тест Один', 'вошёл: ник показан под заголовком')
    ok(pg.locator('#openform').is_visible() and not pg.locator('#form').is_visible() and pg.locator('#openform').bounding_box()['height'] < 50, 'форма свёрнута в маленькую кнопку')
    pg.screenshot(path='/tmp/e2e-fold.png'); cy0 = pg.evaluate('cy')
    pg.click('#openform')
    ok(pg.locator('#form').is_visible() and pg.evaluate("document.activeElement.id") == 'city' and pg.evaluate('cy') == cy0, 'раскрылась, курсор в «Город», глобус не прыгает')
    pg.fill('#city', 'Лис'); time.sleep(.6); pg.screenshot(path='/tmp/e2e-unfold.png')
    pg.click('#closeform'); ok(not pg.locator('#form').is_visible() and not pg.locator('#suggest').is_visible(), 'крестик сворачивает вместе с подсказками')
    pg.click('#openform'); pg.mouse.click(195, 560); ok(not pg.locator('#form').is_visible(), 'касание глобуса тоже сворачивает'); pg.evaluate("$('city').value=''")
    ok('Аккаунт создан' in toast_text(pg), 'сообщение о создании', toast_text(pg))
    st, data = me(pg)
    ok(st == 200 and data['user']['nick'] == 'Тест Один' and data['places'] == [], 'на сервере пустой глобус', data)

    # --- добавление города
    r = add_city(pg, 'Лиссабон', 'Португалия')
    ok(r.status == 200 and r.json()['rev'] == 1, 'добавили город → сохранено на сервере (rev 1)', r.status)
    st, data = me(pg)
    ok(len(data['places']) == 1 and data['places'][0]['city'] == 'Лиссабон' and data['places'][0]['cc'] == 'PT', 'город лежит на сервере', data)
    pg.screenshot(path='/tmp/e2e-added.png')

    # --- перезагрузка: остаёмся внутри
    pg.reload(wait_until='load')
    pg.wait_for_selector('#who span', state='visible', timeout=8000)
    ok(not gate_visible(pg) and pg.locator('#list li').count() == 1, 'после перезагрузки вход сохранился, город на месте')

    # --- другое устройство
    ctx2 = b.new_context(viewport={'width': 1000, 'height': 800}, service_workers='block')
    pg2 = new_page(ctx2)
    pg2.goto(BASE + '/app/', wait_until='load')
    pg2.wait_for_selector('#gate', state='visible', timeout=8000)
    ok(pg2.locator('#known button').count() == 0, 'на новом устройстве нет подсказок с чужими никами')
    pg2.fill('#nick', 'тест один'); pg2.fill('#pass', 'неверный-пароль'); pg2.click('#go')
    pg2.wait_for_function("document.querySelector('#gatenote') && !document.querySelector('#gatenote').hidden")
    ok('не подходит' in note(pg2), 'неверный пароль: понятное сообщение', note(pg2))
    pg2.click('#gateswitch button'); pg2.fill('#nick', 'тест один'); pg2.fill('#pass', 'test-pass-123'); pg2.fill('#again', 'test-pass-123'); pg2.click('#go')
    pg2.wait_for_function("document.querySelector('#gatenote').textContent.includes('занят')")
    ok(gate_visible(pg2), 'зарегистрировать занятый ник нельзя'); pg2.click('#gateswitch button')
    sign_in(pg2, 'тест один', 'test-pass-123')
    ok(pg2.locator('#list li').count() == 1 and pg2.locator('#who span').inner_text() == 'Тест Один', 'на втором устройстве вход (ник без учёта регистра), город виден')
    add_city(pg2, 'Токио', 'Япония')

    # --- устаревшее первое устройство: конфликт и слияние
    r = add_city(pg, 'Рим', 'Италия')
    pg.wait_for_function("document.querySelectorAll('#list li').length === 3", timeout=8000)
    for _ in range(40):
        st, data = me(pg)
        if len(data['places']) >= 3: break
        time.sleep(0.25)
    cities = sorted(x['city'] for x in data['places'])
    ok(r.status == 409 or len(cities) == 3, 'устаревшая версия не затёрла чужое', (r.status, cities))
    ok(cities == ['Лиссабон', 'Рим', 'Токио'], 'после слияния на сервере три города из двух устройств', cities)

    # --- второе устройство подтягивает изменения при возврате на вкладку
    pg2.evaluate("sync.pulled = 0; document.dispatchEvent(new Event('visibilitychange'))")
    pg2.wait_for_function("document.querySelectorAll('#list li').length === 3", timeout=8000)
    ok(True, 'второе устройство подтянуло третий город при возврате на вкладку')

    # --- без сети: сохранится позже
    ctx1.set_offline(True)
    pg.click('#openform'); pg.fill('#city', 'Берлин'); pg.fill('#country', 'Германия'); pg.click('#add')
    pg.wait_for_function("document.querySelector('#toast') && document.querySelector('#toast').textContent.includes('Нет связи')", timeout=8000)
    ok(pg.locator('#list li').count() == 4, 'без сети город всё равно отмечается на глобусе')
    cache = pg.evaluate("JSON.parse(localStorage.getItem('globe.c.' + 'тест один'))")
    ok(cache and cache['dirty'] and len(cache['places']) == 4, 'несохранённое лежит в копии на устройстве', cache and cache['dirty'])
    ctx1.set_offline(False)
    with pg.expect_response(lambda r: '/api/places' in r.url and r.request.method == 'PUT' and r.status != 308, timeout=15000):
        pg.evaluate("dispatchEvent(new Event('online'))")
    st, data = me(pg)
    ok(len(data['places']) == 4, 'связь вернулась → Берлин сохранился на сервере', len(data['places']))

    # --- выход
    pg.click('#who')
    pg.wait_for_selector('#acct', state='visible')
    pg.screenshot(path='/tmp/e2e-account.png')
    pg.click('#acctout')
    pg.wait_for_selector('#gate', state='visible', timeout=8000)
    ok(pg.evaluate("localStorage.getItem('globe.c.' + 'тест один')") is None and pg.evaluate("localStorage.getItem('globe.last')") is None, 'при выходе копия на устройстве стёрта')
    ok(me(pg)[0] == 401, 'после выхода сервер вход не признаёт')
    ok(pg.locator('#known button').count() == 1 and pg.locator('#known button').inner_text() == 'Тест Один', 'ник остался в подсказках «Уже на этом устройстве»')
    pg.locator('#known button').click()
    ok(pg.input_value('#nick') == 'Тест Один', 'подсказка подставляет ник')

    # --- перенос глобуса, созданного в браузере до серверных аккаунтов
    ctx3 = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    pg3 = new_page(ctx3)
    pg3.goto(BASE + '/app/', wait_until='load')
    pg3.wait_for_selector('#gate', state='visible', timeout=8000)
    seeded = pg3.evaluate("""async () => {
      const nick = 'Старый', pass = 'old-pass-123';
      const places = [{ id: 'old1', city: 'Париж', country: 'Франция', cc: 'FR', lat: 48.8566, lon: 2.3522, at: 1 }, { id: 'old2', city: 'Прага', country: 'Чехия', cc: 'CZ', lat: 50.0755, lon: 14.4378, at: 2 }];
      const keys = await derive(nick, pass);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(keys.raw), new TextEncoder().encode(JSON.stringify(places))));
      let text = ''; for (const b of data) text += String.fromCharCode(b);
      const d = accounts(); d.users[keys.id] = { name: nick, iv: b64(iv), data: btoa(text) }; writeAccounts(d);
      return Object.keys(accounts().users).length;
    }""")
    ok(seeded == 1, 'подготовили старый локальный глобус')
    pg3.reload(wait_until='load'); pg3.wait_for_selector('#gate', state='visible')
    ok(pg3.locator('#known button').count() == 1 and pg3.locator('#known button').inner_text() == 'Старый', 'старый ник предложен подсказкой')
    pg3.click('#gateswitch button'); pg3.fill('#nick', 'Старый'); pg3.fill('#pass', 'old-pass-123'); pg3.fill('#again', 'old-pass-123')
    with pg3.expect_response(lambda r: '/api/places' in r.url and r.request.method == 'PUT' and r.status != 308, timeout=15000):
        pg3.click('#go')
    pg3.wait_for_function("document.querySelectorAll('#list li').length === 2", timeout=8000)
    st, data = me(pg3)
    ok(sorted(x['city'] for x in data['places']) == ['Париж', 'Прага'], 'старые места перенесены на сервер', data)
    ok(pg3.evaluate("Object.keys(accounts().users).length") == 0, 'старая запись в браузере убрана после переноса')

    # --- удаление аккаунта
    pg3.click('#who'); pg3.wait_for_selector('#acct', state='visible')
    pg3.click('#acctdel'); pg3.fill('#acctpass', 'совсем-не-тот'); pg3.click('#acctsure')
    pg3.wait_for_function("!document.querySelector('#acctnote').hidden")
    ok('не подходит' in pg3.locator('#acctnote').inner_text(), 'удаление с неверным паролем не проходит', pg3.locator('#acctnote').inner_text())
    pg3.fill('#acctpass', 'old-pass-123'); pg3.click('#acctsure')
    pg3.wait_for_selector('#gate', state='visible', timeout=8000)
    ok('Аккаунт удалён' in note(pg3), 'после удаления — экран входа с пояснением', note(pg3))
    pg3.fill('#nick', 'Старый'); pg3.fill('#pass', 'old-pass-123'); pg3.click('#go')
    pg3.wait_for_function("document.querySelector('#gatenote').textContent.includes('Аккаунта с ником')")
    ok(True, 'удалённого ника больше нет')

    print('JS-ошибки:', [e for e in errors if 'Карта' not in e][:6])
    b.close()

good = sum(1 for c, _ in checks if c)
print(f'проверок пройдено: {good} из {len(checks)}')
sys.exit(0 if good == len(checks) and not [e for e in errors if 'pageerror' in e] else 1)
