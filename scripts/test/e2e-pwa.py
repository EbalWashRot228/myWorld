# Проверка установки и работы без интернета в настоящем Chromium.
# Нужен сайт (scripts/test/dev-server.mjs), его запускает scripts/test/pwa.sh.
# cdn.jsdelivr.net подменяется внутри Playwright: context.route перехватывает и запросы самого воркера, во внешнюю сеть ничего не уходит.
# python3 scripts/test/e2e-pwa.py http://localhost:4182
import sys, json, re, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4182'
NM = '/opt/npm-tools/node_modules/'
FILES = {
    '/npm/d3-array@3.2.4/dist/d3-array.min.js': open(NM + 'd3-array/dist/d3-array.min.js', 'rb').read(),
    '/npm/d3-geo@3.1.1/dist/d3-geo.min.js': open(NM + 'd3-geo/dist/d3-geo.min.js', 'rb').read(),
    '/npm/topojson-client@3.1.0/dist/topojson-client.min.js': b"window.topojson={feature:()=>({type:'FeatureCollection',features:[]}),mesh:()=>null};",
    '/npm/world-atlas@2.0.2/countries-50m.json/+esm': b"export default {type:'Topology',objects:{countries:{type:'GeometryCollection',geometries:[]},land:{type:'GeometryCollection',geometries:[]}},arcs:[]};",
}
hits = {}
errors, checks = [], []

def stub_cdn(ctx):
    def handle(route):
        path = route.request.url.split('cdn.jsdelivr.net', 1)[1].split('?')[0]
        body = FILES.get(path)
        if body is None: return route.fulfill(status=404, body='not found')
        hits[path] = hits.get(path, 0) + 1
        route.fulfill(body=body, content_type='text/javascript; charset=utf-8', headers={'access-control-allow-origin': '*', 'cache-control': 'public, max-age=31536000, immutable'})
    ctx.route(re.compile(r'https://cdn\.jsdelivr\.net/.*'), handle)
    return ctx

def ok(cond, name, extra=''):
    checks.append((bool(cond), name))
    if not cond: print('✗', name, extra)

warns = []

def watch(pg):
    pg.on('console', lambda m: warns.append(m.text) if m.type == 'warning' else None)
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'net::ERR' not in m.text else None)
    return pg

def visible(pg, sel): return pg.locator(sel).is_visible()

def sign_in_and_add(pg, nick, pw, city, country):
    pg.fill('#nick', nick); pg.fill('#pass', pw); pg.click('#go')
    pg.wait_for_function("document.querySelector('#go').textContent.includes('Создать')")
    pg.click('#go')
    pg.wait_for_selector('#gate', state='hidden', timeout=8000)
    pg.fill('#city', city); pg.fill('#country', country)
    with pg.expect_response(lambda r: '/api/places' in r.url and r.request.method == 'PUT' and r.status != 308, timeout=8000):
        pg.click('#add')

JS_CACHES = """async () => {
  const out = {};
  for (const n of await caches.keys()) out[n] = (await (await caches.open(n)).keys()).map(r => new URL(r.url).pathname + (new URL(r.url).host !== location.host ? '@' + new URL(r.url).host : ''));
  return out;
}"""

with sync_playwright() as p:
    b = p.chromium.launch(args=['--no-proxy-server'])
    mobile = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx = stub_cdn(b.new_context(**mobile))
    pg = watch(ctx.new_page())

    # ---- служебные файлы
    r = pg.request.get(BASE + '/app/sw.js')
    ok(r.status == 200 and 'javascript' in r.headers.get('content-type', ''), 'sw.js отдаётся как скрипт', r.headers)
    ok(r.text().startswith('self.SW_CONFIG = {'), 'в начале sw.js лежит конфиг версий')
    man = pg.request.get(BASE + '/manifest.webmanifest')
    mj = man.json() if man.status == 200 else {}
    ok(man.status == 200 and mj.get('scope') == '/app/' and mj.get('id') == '/app/', 'манифест отдаётся, scope и id = /app/', mj)

    # ---- старые копии должны исчезнуть после установки воркера, чужие остаться
    pg.goto(BASE + '/offline/')
    ok('Нет интернета' in pg.locator('h1').inner_text(), 'страница «Нет интернета» открывается')
    ok(pg.locator('meta[name=robots]').get_attribute('content').startswith('noindex'), 'страница «Нет интернета» закрыта от индекса')
    pg.evaluate("""async () => { for (const n of ['globe-shell-old', 'globe-data-old', 'globe-libs-v0', 'foreign-cache']) { const c = await caches.open(n); await c.put('/x', new Response('x')); } }""")

    # ---- первый заход: воркер ставится, данные докладываются
    pg.goto(BASE + '/app/', wait_until='load')
    reg = pg.evaluate("navigator.serviceWorker.ready.then(r => ({scope: r.scope, url: r.active && r.active.scriptURL}))")
    ok(reg['scope'] == BASE + '/app/' and reg['url'] == BASE + '/app/sw.js', 'воркер зарегистрирован на /app/', reg)
    try:
        pg.wait_for_function("""async () => {
          const k = await caches.keys(), d = k.find(n => n.startsWith('globe-data-'));
          if (!d || !k.includes('globe-libs-v1') || !k.find(n => n.startsWith('globe-shell-'))) return false;
          const dc = await caches.open(d), lc = await caches.open('globe-libs-v1'), sc = await caches.open(k.find(n => n.startsWith('globe-shell-')));
          return (await dc.keys()).length >= 3 && (await lc.keys()).length >= 4 && !!(await sc.match('/app/'));
        }""", timeout=20000)
        warmed = True
    except Exception as e:
        warmed = False; print(e)
    ok(warmed, 'после первого захода в кэше: карта, города, индекс улиц, 4 сторонних файла и страница глобуса')
    caches_now = pg.evaluate(JS_CACHES)
    names = list(caches_now)
    ok(not any(n in names for n in ['globe-shell-old', 'globe-data-old', 'globe-libs-v0']), 'старые копии globe-* стёрты', names)
    ok('foreign-cache' in names, 'чужие кэши не тронуты', names)
    shell = next((v for k, v in caches_now.items() if k.startswith('globe-shell-')), [])
    for need in ['/offline/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/favicon.svg', '/app/']:
        ok(need in shell, f'в кэше оболочки есть {need}', shell)
    data = next((v for k, v in caches_now.items() if k.startswith('globe-data-')), [])
    ok(sorted(data) == ['/app/cities.json', '/app/s/index.json', '/app/world.json'], 'в кэше данных ровно карта, города и индекс улиц', data)
    libs = caches_now.get('globe-libs-v1', [])
    ok(len(libs) == 4 and all(x.endswith('@cdn.jsdelivr.net') for x in libs), 'в кэше библиотек 4 файла с jsdelivr', libs)
    ok(not any('/api/' in u for v in caches_now.values() for u in v), 'запросы к /api/ нигде не кэшируются', caches_now)

    # ---- Chrome считает сайт устанавливаемым
    cdp = ctx.new_cdp_session(pg)
    cdp.send('Page.enable')
    inst = cdp.send('Page.getInstallabilityErrors')
    ok(not inst.get('installabilityErrors'), 'Chrome не видит препятствий для установки', inst)
    am = cdp.send('Page.getAppManifest')
    ok(not am.get('errors'), 'манифест без ошибок', am.get('errors'))
    ok(not (am.get('errors') or []) and am.get('url', '').endswith('/manifest.webmanifest'), 'Chrome нашёл манифест по ссылке со страницы', am.get('url'))

    # ---- вход, одно место, затем без интернета
    sign_in_and_add(pg, 'Путник', 'secret-pass-1', 'Лиссабон', 'Португалия')
    pg.wait_for_function("document.querySelector('#list').textContent.includes('Лиссабон')")
    time.sleep(0.8)
    ctx.set_offline(True)
    pg.reload(wait_until='load')
    pg.wait_for_function("document.querySelector('#list') && document.querySelector('#list').textContent.includes('Лиссабон')", timeout=15000)
    ok(True, 'без интернета страница глобуса открылась из копии и показала сохранённое место')
    ok(pg.evaluate("typeof d3 === 'object' && typeof topojson === 'object'"), 'без интернета библиотеки загрузились из кэша')
    time.sleep(0.8)
    # подменённая карта в проверке пустая и сама по себе может не отрисоваться, поэтому смотрим не на сообщение, а на причину: загрузка модуля из сети
    print('предупреждения страницы:', warns[-3:])
    ok(not any('dynamically imported module' in w or 'Failed to fetch' in w for w in warns), 'без интернета карта мира (модуль с jsdelivr) загружается из кэша', warns)
    off = pg.evaluate("""async () => {
      const r = {};
      for (const u of ['/app/world.json', '/app/cities.json', '/app/s/index.json']) r[u] = await fetch(u).then(x => x.ok, () => false);
      r.api = await fetch('/api/me/').then(x => 'answered ' + x.status, () => 'network error');
      return r;
    }""")
    ok(all(off[u] for u in ['/app/world.json', '/app/cities.json', '/app/s/index.json']), 'без интернета карта, города и индекс улиц отдаются из кэша', off)
    ok(off['api'] == 'network error', 'без интернета /api/ честно недоступен, а не подменён копией', off)

    # ---- улицы: только открытые районы и не больше 30
    ctx.set_offline(False)
    pg.reload(wait_until='load'); pg.wait_for_selector('#top', state='visible')
    first = pg.evaluate("fetch('/app/s/0.json').then(r => r.ok)")
    ctx.set_offline(True)
    ok(pg.evaluate("fetch('/app/s/0.json').then(r => r.ok, () => false)"), 'открытый район улиц доступен без интернета')
    ok(not pg.evaluate("fetch('/app/s/100.json').then(r => r.ok, () => false)"), 'не открытый район без интернета недоступен')
    ctx.set_offline(False)
    pg.evaluate("Promise.all(Array.from({length: 45}, (_, i) => fetch('/app/s/' + (i + 1) + '.json').then(r => r.arrayBuffer())))")
    time.sleep(1.0)
    sh = pg.evaluate(JS_CACHES)['globe-shards-v1']
    ok(len(sh) <= 30, f'в кэше улиц не больше 30 районов (сейчас {len(sh)})', len(sh))
    ok('/app/s/0.json' not in sh and '/app/s/45.json' in sh, 'самые старые районы вытесняются, новые остаются')

    # ---- копии страницы нет: без интернета показывается «Нет интернета»
    pg.evaluate("caches.keys().then(async ks => { const n = ks.find(k => k.startsWith('globe-shell-')); await (await caches.open(n)).delete('/app/'); })")
    ctx.set_offline(True)
    pg.goto(BASE + '/app/', wait_until='load')
    ok('Нет интернета' in pg.locator('h1').inner_text(), 'без копии страницы и без интернета открывается страница «Нет интернета»')
    ctx.set_offline(False)
    pg.goto(BASE + '/app/', wait_until='load'); pg.wait_for_selector('#top', state='attached')
    time.sleep(0.8)
    again = pg.evaluate(JS_CACHES)
    ok('/app/' in next((v for k, v in again.items() if k.startswith('globe-shell-')), []), 'после возвращения связи копия страницы снова в кэше')

    # ---- функции из api/ не перехватываются воркером
    h = pg.evaluate("fetch('/api/health/').then(r => r.json())")
    ok(h.get('ok') and h.get('db'), 'запросы к /api/ идут на сервер', h)
    ok(not any(e for e in errors), 'в консоли нет ошибок', errors)
    ctx.close()

    # ---- кнопка «Установить»: Android и компьютер
    ctx2 = stub_cdn(b.new_context(**mobile))
    pg2 = watch(ctx2.new_page())
    pg2.goto(BASE + '/app/', wait_until='load'); pg2.wait_for_selector('#gate', state='visible', timeout=8000)
    ok(not visible(pg2, '#gateinstall'), 'пока браузер не предложил установку, кнопки нет')
    pg2.evaluate("""() => { const e = new Event('beforeinstallprompt', {cancelable: true}); e.prompt = async () => { window.__prompted = true; }; e.userChoice = Promise.resolve({outcome: 'accepted'}); window.dispatchEvent(e); window.__defaultPrevented = e.defaultPrevented; }""")
    ok(pg2.evaluate('window.__defaultPrevented'), 'встроенную плашку браузера отключили, чтобы показать свою кнопку')
    ok(visible(pg2, '#gateinstall'), 'когда браузер готов к установке, на экране входа появилась кнопка')
    pg2.click('#gateinstall')
    pg2.wait_for_function('window.__prompted === true')
    ok(not visible(pg2, '#gateinstall'), 'после нажатия кнопка убирается')
    pg2.evaluate("window.dispatchEvent(new Event('appinstalled'))")
    pg2.wait_for_selector('#toast', state='visible')
    ok('среди приложений' in pg2.locator('#toast span').inner_text(), 'после установки показано «Готово»')
    pg2.fill('#nick', 'Гость'); pg2.fill('#pass', 'secret-pass-2'); pg2.click('#go')
    pg2.wait_for_function("document.querySelector('#go').textContent.includes('Создать')"); pg2.click('#go')
    pg2.wait_for_selector('#gate', state='hidden', timeout=8000)
    ok(not visible(pg2, '#install'), 'кнопка в шапке тоже скрыта после установки')
    ok(not errors[1:] if len(errors) > 1 else True, 'и без ошибок', errors)
    ctx2.close()

    # ---- iPhone: кнопка есть всегда, ведёт к шагам; в установленном виде скрыта
    ios = stub_cdn(b.new_context(**p.devices['iPhone 13']))
    pg3 = watch(ios.new_page())
    pg3.goto(BASE + '/app/', wait_until='load'); pg3.wait_for_selector('#gate', state='visible', timeout=8000)
    ok(visible(pg3, '#gateinstall'), 'на iPhone кнопка «Установить как приложение» видна сразу')
    pg3.click('#gateinstall')
    ok(visible(pg3, '#inst') and pg3.locator('#inst li').count() == 3, 'на iPhone открывается окно с тремя шагами')
    pg3.screenshot(path='/tmp/e2e-ios-steps.png')
    pg3.click('#instclose')
    ok(not visible(pg3, '#inst'), 'окно закрывается кнопкой «Понятно»')
    pg3.click('#gateinstall'); pg3.keyboard.press('Escape')
    ok(not visible(pg3, '#inst'), 'и клавишей Escape')
    ios.close()
    ios2 = stub_cdn(b.new_context(**p.devices['iPhone 13']))
    ios2.add_init_script("Object.defineProperty(navigator, 'standalone', {get: () => true})")
    pg4 = watch(ios2.new_page())
    pg4.goto(BASE + '/app/', wait_until='load'); pg4.wait_for_selector('#gate', state='visible', timeout=8000)
    ok(not visible(pg4, '#gateinstall'), 'в установленном приложении iPhone кнопки установки нет')
    ios2.close()

    ok(len(hits) == 4 and all(n >= 1 for n in hits.values()), 'во внешнюю сеть уходили запросы только на 4 известных файла jsdelivr, и все они подменены', hits)
    b.close()

failed = [n for c, n in checks if not c]
print(f'проверок: {len(checks)}, прошло: {len(checks) - len(failed)}')
if errors: print('ошибки страницы:', *errors, sep='\n  ')
sys.exit(1 if failed or errors else 0)
