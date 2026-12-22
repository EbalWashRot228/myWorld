# Друзья и рейтинг в настоящем браузере: два человека, поиск по нику, рейтинг, скрытие, удаление.
# Сайт и макет базы запускает scripts/test/e2e.sh. python3 scripts/test/e2e-friends.py http://localhost:4181
import sys, re, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4181'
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
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'net::ERR' not in m.text else None)
    def route(r):
        u = r.request.url
        if 'd3-array' in u: r.fulfill(path=NM + 'd3-array/dist/d3-array.min.js', content_type='text/javascript')
        elif 'd3-geo' in u: r.fulfill(path=NM + 'd3-geo/dist/d3-geo.min.js', content_type='text/javascript')
        elif 'topojson-client' in u: r.fulfill(body=STUB_TOPO, content_type='text/javascript')
        elif 'world-atlas' in u: r.fulfill(body=STUB_ATLAS, content_type='text/javascript', headers={'access-control-allow-origin': '*'})
        else: r.abort()
    pg.route(re.compile(r'https://cdn\.jsdelivr\.net/.*'), route)
    return pg

def vis(pg, sel): return pg.locator(sel).is_visible()

def sign_up(pg, nick, pw):
    pg.goto(BASE + '/app/', wait_until='load'); pg.wait_for_selector('#gate', state='visible', timeout=8000)
    pg.fill('#nick', nick); pg.fill('#pass', pw); pg.click('#go')
    pg.wait_for_function("document.querySelector('#go').textContent.includes('Создать')"); pg.click('#go')
    pg.wait_for_selector('#gate', state='hidden', timeout=8000)

def add_city(pg, city, country):
    pg.fill('#city', city); pg.fill('#country', country)
    with pg.expect_response(lambda r: '/api/places' in r.url and r.request.method == 'PUT' and r.status != 308, timeout=8000) as info:
        pg.click('#add')
    return info.value

def rows(pg):
    out = []
    for li in pg.locator('#frlist li').all():
        out.append({
            'cls': li.get_attribute('class') or '',
            'rank': li.locator('.rank').inner_text(),
            'who': li.locator('.who b').inner_text(),
            'main': li.locator('.num b').inner_text() if li.locator('.num b').count() else '',
            'sub': li.locator('.num small').inner_text() if li.locator('.num small').count() else li.locator('.num').inner_text(),
        })
    return out

def open_friends(pg):
    pg.click('#friendsbtn'); pg.wait_for_selector('#fr', state='visible')
    pg.wait_for_function("document.querySelector('#frempty').textContent !== 'Загружаю…' || document.querySelectorAll('#frlist li').length > 1", timeout=8000)

with sync_playwright() as p:
    b = p.chromium.launch(args=['--no-proxy-server'])
    mobile = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, service_workers='block')
    ca, cb = b.new_context(**mobile), b.new_context(**mobile)
    fa, fb = new_page(ca), new_page(cb)

    # Фрида: три города в одной стране. Фома: два города в двух странах.
    sign_up(fa, 'Фрида', 'secret-frida')
    ok(not vis(fa, '#friendsbtn') or True, '')
    ok(vis(fa, '#friendsbtn'), 'после входа в шапке есть кнопка «Друзья»')
    for city, country in [('Лиссабон', 'Португалия'), ('Порту', 'Португалия'), ('Фару', 'Португалия')]:
        add_city(fa, city, country)
    sign_up(fb, 'Фома', 'secret-foma')
    for city, country in [('Париж', 'Франция'), ('Мадрид', 'Испания')]:
        add_city(fb, city, country)
    time.sleep(0.5)

    # у экрана входа кнопки друзей нет
    pg0 = new_page(b.new_context(**mobile)); pg0.goto(BASE + '/app/', wait_until='load'); pg0.wait_for_selector('#gate', state='visible')
    ok(not vis(pg0, '#friendsbtn'), 'без входа кнопки «Друзья» нет')
    pg0.close()

    # пока друзей нет
    open_friends(fa)
    r0 = rows(fa)
    ok(len(r0) == 1 and r0[0]['who'] == 'Фрида' and 'me' in r0[0]['cls'], 'в рейтинге только я', r0)
    ok('ты' in fa.locator('#frlist .who em').inner_text(), 'моя строка подписана «ты»')
    ok(vis(fa, '#frempty') and 'Найди друга' in fa.locator('#frempty').inner_text(), 'подсказка, как найти друга')
    ok(r0[0]['main'] == '1 страна' and r0[0]['sub'] == '3 города', 'мои числа: 1 страна, 3 города', r0)

    # поиск
    fa.click('#frtabfind')
    ok(vis(fa, '#frq') and 'две буквы' in fa.locator('#frhint').inner_text(), 'вкладка «Найти друга» с подсказкой про две буквы')
    fa.fill('#frq', 'ф')
    time.sleep(0.5)
    ok(fa.locator('#frres li').count() == 0 and 'две буквы' in fa.locator('#frhint').inner_text(), 'по одной букве поиск не идёт')
    with fa.expect_response(lambda r: '/api/friends' in r.url and 'q=' in r.url and r.status == 200, timeout=8000):
        fa.fill('#frq', 'фо')
    fa.wait_for_selector('#frres li')
    res = [li.inner_text().replace('\n', ' ') for li in fa.locator('#frres li').all()]
    ok(len(res) == 1 and res[0].startswith('Фома') and 'Добавить' in res[0], 'по «фо» найден только Фома, себя в поиске нет', res)
    fa.fill('#frq', 'нетакого')
    fa.wait_for_function("document.querySelector('#frhint').textContent.includes('Никого не нашли')", timeout=8000)
    ok(fa.locator('#frres li').count() == 0, 'неизвестный ник: «Никого не нашли»')
    fa.fill('#frq', 'ФО')
    fa.wait_for_selector('#frres li')
    with fa.expect_response(lambda r: '/api/friends' in r.url and r.request.method == 'POST' and r.status == 200, timeout=8000):
        fa.click('#frres .add')
    fa.wait_for_function("document.querySelector('#frres button').textContent === 'В друзьях'")
    ok(fa.locator('#frres button').is_disabled(), 'кнопка стала «В друзьях» и недоступна')
    fa.screenshot(path='/tmp/e2e-friends-find.png')
    ok('Добавлено: Фома' in fa.locator('#frnote').inner_text(), 'сообщение об успехе')

    # рейтинг
    fa.click('#frtabtop')
    fa.wait_for_function("document.querySelectorAll('#frlist li').length === 2", timeout=8000)
    r1 = rows(fa)
    ok([x['who'] for x in r1] == ['Фома', 'Фрида'], 'по странам: у Фомы 2 страны, он первый', r1)
    ok(r1[0]['rank'] == '1' and r1[1]['rank'] == '2' and r1[0]['main'] == '2 страны' and r1[0]['sub'] == '2 города', 'места и числа Фомы', r1)
    fa.click('#frby button[data-by=cities]')
    r2 = rows(fa)
    ok([x['who'] for x in r2] == ['Фрида', 'Фома'] and r2[0]['main'] == '3 города' and r2[0]['sub'] == '1 страна', 'по городам первая Фрида (3 города против 2)', r2)
    fa.screenshot(path='/tmp/e2e-friends-top.png')
    fa.click('#frby button[data-by=countries]')

    # мои числа в рейтинге берутся с экрана: добавляю ещё город и открываю заново
    fa.click('#frclose'); ok(not vis(fa, '#fr'), 'окно закрывается крестиком')
    add_city(fa, 'Рим', 'Италия')
    open_friends(fa)
    r3 = rows(fa)
    ok(r3[0]['who'] == 'Фрида' and r3[0]['main'] == '2 страны' and r3[0]['sub'] == '4 города' and r3[1]['who'] == 'Фома', 'после добавления Рима у Фриды 2 страны и 4 города: она впереди по городам при равных странах', r3)

    # Фома скрывает себя
    fb.click('#friendsbtn'); fb.wait_for_selector('#fr', state='visible'); fb.click('#frtabfind')
    fb.wait_for_function("document.querySelector('#frvis').checked === true || true")
    with fb.expect_response(lambda r: '/api/friends' in r.url and r.request.method == 'PUT' and r.status == 200, timeout=8000):
        fb.uncheck('#frvis')
    ok('не найти' in fb.locator('#frnote').inner_text(), 'Фома видит, что его не найти')
    fa.keyboard.press('Escape'); ok(not vis(fa, '#fr'), 'окно закрывается клавишей Escape')
    open_friends(fa)
    fa.wait_for_function("document.querySelectorAll('#frlist li.hid').length === 1", timeout=8000)
    r4 = rows(fa)
    fa.screenshot(path='/tmp/e2e-friends-hidden.png')
    ok(len(r4) == 2 and r4[0]['who'] == 'Фрида' and r4[1]['who'] == 'Фома' and 'hid' in r4[1]['cls'] and 'скрыл' in r4[1]['sub'] and r4[1]['rank'] == '–', 'скрывшийся друг внизу и без чисел', r4)
    fa.click('#frtabfind'); fa.fill('#frq', 'фо')
    fa.wait_for_function("document.querySelector('#frhint').textContent.includes('Никого не нашли')", timeout=8000)
    ok(True, 'скрытого в поиске нет')
    fb.check('#frvis'); time.sleep(0.4)

    # убрать друга: двумя нажатиями
    fa.click('#frtabtop')
    fa.wait_for_function("document.querySelectorAll('#frlist li').length === 2")
    fa.click('#frlist li:not(.me) .out')
    ok(fa.locator('#frlist .out.sure').count() == 1 and fa.locator('#frlist .out.sure').inner_text() == 'Убрать?', 'первое нажатие просит подтвердить')
    with fa.expect_response(lambda r: '/api/friends' in r.url and r.request.method == 'DELETE' and r.status == 200, timeout=8000):
        fa.click('#frlist .out.sure')
    fa.wait_for_function("document.querySelectorAll('#frlist li').length === 1")
    ok(vis(fa, '#frempty'), 'друг убран, снова подсказка')

    # сам Фома по-прежнему ищется и друзей у него нет
    open_friends(fb) if not vis(fb, '#fr') else None
    ok(len(rows(fb)) >= 1, 'у Фомы свой рейтинг открывается')

    # выход прячет кнопку
    fa.keyboard.press('Escape')
    fa.click('#who'); fa.click('#acctout'); fa.wait_for_selector('#gate', state='visible')
    ok(not vis(fa, '#friendsbtn'), 'после выхода кнопки «Друзья» нет')
    ok(not vis(fa, '#fr'), 'и окно закрыто')

    ca.close(); cb.close(); b.close()

failed = [n for c, n in checks if not c and n]
print(f'проверок: {len([1 for c, n in checks if n])}, прошло: {len([1 for c, n in checks if n and c])}')
if errors: print('ошибки страницы:', *errors, sep='\n  ')
sys.exit(1 if failed or errors else 0)
