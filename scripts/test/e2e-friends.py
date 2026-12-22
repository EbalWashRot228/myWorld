# Друзья в настоящем браузере: два человека, заявка, глобус друга, переписка, рейтинг, скрытие, удаление.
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
    pg.click('#gateswitch button'); pg.fill('#nick', nick); pg.fill('#pass', pw); pg.fill('#again', pw); pg.click('#go')
    pg.wait_for_selector('#gate', state='hidden', timeout=8000)

def add_city(pg, city, country):
    if pg.locator('#openform').is_visible(): pg.click('#openform')
    pg.fill('#city', city); pg.fill('#country', country)
    with pg.expect_response(lambda r: '/api/places' in r.url and r.request.method == 'PUT' and r.status != 308, timeout=8000) as info:
        pg.click('#add')
    return info.value

def txt(pg, sel): return pg.locator(sel).inner_text().replace('\n', ' ')
def tab(pg):
    pg.click('#friendstab'); pg.wait_for_selector('#fr', state='visible')
    pg.wait_for_function("document.querySelector('#frnobody').textContent !== 'Загружаю…' || document.querySelectorAll('#frpeople li').length")
def wait(pg, js, t=9000): pg.wait_for_function(js, timeout=t)

with sync_playwright() as p:
    b = p.chromium.launch(args=['--no-proxy-server'])
    mobile = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, service_workers='block')
    ca, cb = b.new_context(**mobile), b.new_context(**mobile)
    fa, fb = new_page(ca), new_page(cb)
    sign_up(fa, 'Фрида', 'secret-frida')
    for c in [('Лиссабон', 'Португалия'), ('Порту', 'Португалия'), ('Фару', 'Португалия')]: add_city(fa, *c)
    sign_up(fb, 'Фома', 'secret-foma')
    for c in [('Париж', 'Франция'), ('Мадрид', 'Испания')]: add_city(fb, *c)

    ok(vis(fa, '#friendstab') and txt(fa, '#layers').startswith('Города Страны Всё Друзья'), 'внизу есть вкладка «Друзья»', txt(fa, '#layers'))
    box = fa.locator('#layers').bounding_box()
    ok(box['x'] >= 8 and box['x'] + box['width'] <= 382, 'переключатель помещается в экран', box)
    pg0 = new_page(b.new_context(**mobile)); pg0.goto(BASE + '/app/', wait_until='load'); pg0.wait_for_selector('#gate', state='visible')
    ok(not vis(pg0, '#friendstab'), 'без входа вкладки нет'); pg0.close()

    tab(fa)
    ok('Друзей пока нет' in txt(fa, '#frnobody'), 'пустой список с подсказкой')
    fa.click('#frtabfind'); fa.fill('#frq', 'ф'); time.sleep(.5)
    ok(fa.locator('#frres li').count() == 0, 'по одной букве не ищем')
    fa.fill('#frq', 'нетакого'); wait(fa, "document.querySelector('#frhint').textContent.includes('Никого не нашли')")
    fa.fill('#frq', 'фо'); fa.wait_for_selector('#frres li')
    ok(fa.locator('#frres li').count() == 1 and 'Фома' in txt(fa, '#frres'), 'Фома найден')
    fa.click('#frres .add'); wait(fa, "document.querySelector('#frres button').textContent === 'Заявка отправлена'")
    ok('Заявка отправлена: Фома' in txt(fa, '#frnote'), 'сообщение о заявке', txt(fa, '#frnote'))
    fa.click('#frtablist'); wait(fa, "document.querySelectorAll('#frpeople li').length === 1")
    ok('Ждём' in txt(fa, '#frpeople') and fa.locator('#frpeople .open').is_disabled(), 'до согласия глобус закрыт', txt(fa, '#frpeople'))
    fa.click('#frclose')

    # Фома видит значок и принимает
    fb.reload(); fb.wait_for_selector('#friendstab', state='visible'); wait(fb, "!document.querySelector('#friendstab .badge').hidden")
    ok(txt(fb, '#friendstab .badge') == '1', 'у Фомы значок с заявкой')
    tab(fb); ok('Фрида' in txt(fb, '#frpeople') and 'Хочет дружить' in txt(fb, '#frpeople'), 'заявка в списке')
    fb.screenshot(path='/tmp/f-request.png')
    fb.click('#frpeople .say2'); wait(fb, "document.querySelector('#frpeople').textContent.includes('Открыть глобус')")
    ok('3 города · 1 страна' in txt(fb, '#frpeople'), 'после согласия видны числа', txt(fb, '#frpeople'))
    wait(fb, "document.querySelector('#friendstab .badge').hidden"); ok(True, 'значок погас')

    # глобус друга
    tab(fa); wait(fa, "document.querySelector('#frpeople').textContent.includes('Открыть глобус')")
    fa.screenshot(path='/tmp/f-list.png')
    fa.click('#frpeople .open'); fa.wait_for_selector('#visit', state='visible'); time.sleep(1.2)
    ok(txt(fa, '#visitname') == 'Фома' and '2 города · 2 страны' in txt(fa, '#visitstats'), 'открылся глобус Фомы', txt(fa, '#visit'))
    names = [x.inner_text() for x in fa.locator('#list .name').all()]
    ok(sorted(names) == ['Мадрид', 'Париж'] and txt(fa, '#listname') == 'Места: Фома', 'в списке места Фомы', names)
    ok(fa.locator('#list .del').count() == 0 and not vis(fa, '#form') and not vis(fa, '#openform'), 'чужое нельзя удалить и добавить')
    fa.screenshot(path='/tmp/f-globe.png')
    fa.click('#list .go'); time.sleep(1.5); ok(fa.locator('#list li.sel').count() == 1, 'место друга открывается на глобусе')
    fa.click('#visitback'); fa.wait_for_selector('#openform', state='visible')
    ok(fa.locator('#list li').count() == 3 and txt(fa, '#listname') == 'Мои места' and not vis(fa, '#visit'), 'вернулся мой глобус')
    fa.reload(); fa.wait_for_selector('#friendstab', state='visible'); wait(fa, "document.querySelectorAll('#list li').length === 3")
    ok(True, 'после просмотра мои три места на сервере целы')

    # переписка
    tab(fa); fa.wait_for_selector('#frpeople .say2'); fa.click('#frpeople .say2'); fa.wait_for_selector('#chat', state='visible')
    wait(fa, "document.querySelector('#chatlog').textContent.includes('Сообщений пока нет')")
    ok(fa.locator('#chatsend').is_disabled(), 'пустое не отправить')
    fa.fill('#chattext', 'Привет! Как Париж? <img src=x onerror=alert(1)>'); fa.click('#chatsend'); fa.wait_for_selector('#chatlog .m.me')
    ok('<img src=x' in txt(fa, '#chatlog .m.me') and fa.locator('#chatlog img').count() == 0, 'текст показан как текст')
    ok(txt(fa, '#chatseen') == 'Отправлено' and fa.input_value('#chattext') == '', 'отправлено, поле очищено')
    fb.click('#frclose'); fb.evaluate('checkBadge()'); wait(fb, "!document.querySelector('#friendstab .badge').hidden"); ok(True, 'у Фомы значок непрочитанного')
    tab(fb); fb.wait_for_selector('#frpeople .badge'); fb.click('#frpeople .say2'); fb.wait_for_selector('#chatlog .m')
    ok('Как Париж' in txt(fb, '#chatlog'), 'Фома прочитал')
    fb.fill('#chattext', 'Отлично, приезжай'); fb.click('#chatsend')
    wait(fa, "document.querySelector('#chatlog').textContent.includes('приезжай')"); ok(True, 'ответ пришёл Фриде сам, без обновления')
    ok(fa.locator('#chatlog .m').count() == 2, 'без повторов')
    fa.fill('#chattext', 'Ура'); fa.click('#chatsend'); wait(fa, "document.querySelector('#chatseen').textContent === 'Прочитано'", 14000); ok(True, 'видно «Прочитано»')
    fa.screenshot(path='/tmp/f-chat.png')
    fa.click('#chatglobe'); fa.wait_for_selector('#visit', state='visible'); ok(not vis(fa, '#chat'), 'из чата открывается глобус')
    fa.click('#visitchat'); fa.wait_for_selector('#chatlog .m'); ok(fa.locator('#chatlog .m').count() == 3, 'из глобуса открывается чат, история на месте')
    fa.click('#chatback'); fa.click('#visitback'); fb.click('#chatback')

    # рейтинг
    tab(fa); fa.click('#frtabtop'); wait(fa, "document.querySelectorAll('#frlist li').length === 2")
    ok([x.inner_text() for x in fa.locator('#frlist .who b').all()] == ['Фома', 'Фрида'], 'по странам первый Фома')
    fa.click('#frby button[data-by=cities]')
    ok([x.inner_text() for x in fa.locator('#frlist .who b').all()] == ['Фрида', 'Фома'], 'по городам первая Фрида')
    fa.screenshot(path='/tmp/f-top.png'); fa.keyboard.press('Escape'); ok(not vis(fa, '#fr'), 'Escape закрывает')

    # скрыться и расстаться
    fb.click('#frtabfind')
    with fb.expect_response(lambda r: r.request.method == 'PUT' and r.status == 200): fb.uncheck('#frvis')
    tab(fa); wait(fa, "document.querySelector('#frpeople').textContent.includes('Глобус скрыт')"); ok(fa.locator('#frpeople .open').is_disabled(), 'скрытый глобус не открыть')
    fb.check('#frvis'); time.sleep(.4); fb.click('#frtablist')
    fa.click('#frpeople .out'); ok(txt(fa, '#frpeople .out') == 'Убрать?', 'удаление просит подтвердить')
    fa.click('#frpeople .out'); wait(fa, "document.querySelectorAll('#frpeople li').length === 0"); ok(vis(fa, '#frnobody'), 'друг убран')
    fb.click('#frclose'); tab(fb); wait(fb, "document.querySelectorAll('#frpeople li').length === 0"); ok(True, 'и у Фомы тоже')
    fa.click('#frclose'); fa.click('#who'); fa.click('#acctout'); fa.wait_for_selector('#gate', state='visible')
    ok(not vis(fa, '#friendstab') and not vis(fa, '#fr') and not vis(fa, '#chat'), 'после выхода друзей не видно')
    ca.close(); cb.close(); b.close()

failed = [n for c, n in checks if not c]
print(f'проверок: {len(checks)}, прошло: {len(checks) - len(failed)}')
if errors: print('ошибки страницы:', *errors, sep='\n  ')
sys.exit(1 if failed or errors else 0)
