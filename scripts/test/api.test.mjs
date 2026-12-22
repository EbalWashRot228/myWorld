// Проверка сервера целиком на макете базы: node scripts/test/api.test.mjs
import { startMock } from './mock-neon.mjs';
import { performance } from 'node:perf_hooks';

const mock = await startMock({ log: false });
process.env.DATABASE_URL = 'postgres://test:test@db.example.test/globus';
process.env.GLOBUS_SQL_URL = mock.url;

const mods = {};
for (const n of ['enter', 'me', 'places', 'logout', 'health', 'friends', 'messages', 'push']) mods[n] = (await import(`../../api/${n}.js`)).default;

let failed = 0, passed = 0;
const ok = (cond, name, extra) => { if (cond) passed++; else { failed++; console.log('✗', name, extra === undefined ? '' : JSON.stringify(extra)); } };

const ORIGIN = 'https://globe.test';
async function call(name, method, body, { cookie, ip = '10.0.0.1', headers = {}, raw = false } = {}) {
  const h = { 'x-forwarded-for': ip, 'x-forwarded-proto': 'https', host: 'globe.test' };
  if (method !== 'GET') { h.origin = ORIGIN; h['x-globe'] = '1'; h['content-type'] = 'application/json'; }
  if (cookie) h.cookie = cookie;
  for (const [k, v] of Object.entries(headers)) { if (v === null) delete h[k]; else h[k] = v; }
  const req = new Request(ORIGIN + '/api/' + name, { method, headers: h, body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)) });
  const res = await mods[name.split('?')[0]].fetch(req);
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { /* пусто */ }
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const cookieOut = set.map(s => s.split(';')[0]).find(s => s.startsWith('gsid=') && s !== 'gsid=') || null;
  return { status: res.status, data, set, cookie: cookieOut, headers: res.headers };
}

// ---------- здоровье ----------
let r = await call('health', 'GET');
ok(r.status === 200 && r.data.ok && r.data.db, 'health ок', r);
ok(r.headers.get('cache-control') === 'no-store', 'ответы без кэша');
r = await call('health', 'POST', {});
ok(r.status === 405, 'health: только GET', r.status);

// ---------- вход и создание ----------
r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123' });
ok(r.status === 404 && r.data.error === 'no_user', 'неизвестный ник без create → 404', r);
r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123', create: true });
ok(r.status === 200 && r.data.created === true && r.data.user.nick === 'Маша' && Array.isArray(r.data.places) && r.data.rev === 0, 'создание аккаунта', r);
ok(r.set.some(s => /HttpOnly/.test(s) && /SameSite=Lax/.test(s) && /Secure/.test(s) && /Max-Age=5184000/.test(s)), 'cookie: HttpOnly, SameSite, Secure, 60 дней', r.set);
const masha = r.cookie;
ok(!!masha, 'cookie выдана');
const row = mock.db.prepare("select pass_hash, places from users where nick_key = 'маша'").get();
ok(row && /^scrypt\$17\$8\$1\$/.test(row.pass_hash) && !row.pass_hash.includes('secret123'), 'пароль хранится только как scrypt-хэш', row && row.pass_hash.slice(0, 20));
const tok = masha.slice(5);
ok(!JSON.stringify(mock.db.prepare('select * from sessions').all()).includes(tok), 'в базе нет самого ключа сессии, только его хэш');

r = await call('me', 'GET', undefined, { cookie: masha });
ok(r.status === 200 && r.data.user.nick === 'Маша' && r.data.places.length === 0 && r.data.rev === 0, 'me после входа', r);
r = await call('me', 'GET');
ok(r.status === 401 && r.data.error === 'auth', 'me без cookie → 401', r);
r = await call('me', 'GET', undefined, { cookie: 'gsid=' + 'x'.repeat(43) });
ok(r.status === 401, 'me с чужим ключом → 401');

// отдельная регистрация
r = await call('enter', 'POST', { nick: 'маша', password: 'secret123', register: true });
ok(r.status === 409 && r.data.error === 'taken' && !r.cookie, 'регистрация на занятый ник → «занят», даже с верным паролем', r);
r = await call('enter', 'POST', { nick: 'Новенький', password: 'secret123', register: true }, { ip: '10.9.9.1' });
ok(r.status === 200 && r.data.created && r.cookie, 'регистрация создаёт аккаунт и сразу впускает', r);
r = await call('enter', 'POST', { nick: 'Новенький', password: 'secret123', register: false }, { ip: '10.9.9.1' });
ok(r.status === 200 && !r.data.created, 'потом вход с первого раза', r);
mock.db.prepare("delete from users where nick_key = 'новенький'").run();

// ник без учёта регистра, ё/е и пробелов; неправильный пароль
r = await call('enter', 'POST', { nick: '  МАША ', password: 'wrongpass' });
ok(r.status === 401 && r.data.error === 'wrong', 'другой регистр = тот же ник; чужой пароль → 401', r);
r = await call('enter', 'POST', { nick: 'маша', password: 'secret123' });
ok(r.status === 200 && r.data.created === false && r.data.user.nick === 'Маша' && r.cookie && r.cookie !== masha, 'вход под тем же ником в другом регистре', r);
const masha2 = r.cookie;
r = await call('enter', 'POST', { nick: 'МАША', password: 'secret456', create: true });
ok(r.status === 401, 'create:true на занятый ник не создаёт второй и не обходит пароль', r.status);
ok(mock.db.prepare('select count(*) c from users').get().c === 1, 'второго пользователя нет');

// проверка ввода
for (const [body, code] of [[{ nick: 'a', password: 'secret123' }, 'bad_nick'], [{ nick: 'Ok', password: '123' }, 'bad_password'], [{ nick: 'Ok', password: 'ok' }, 'bad_password'], [{ nick: '<b>x</b>', password: 'secret123' }, 'bad_nick'], [{ nick: 'x'.repeat(21), password: 'secret123' }, 'bad_nick'], [{ nick: '😀😀', password: 'secret123' }, 'bad_nick'], [{ nick: 'Ok', password: 'ok' }, 'bad_password'], [{ nick: 'Anna', password: 'anna' }, 'bad_password'], [{ nick: 123, password: 'secret123' }, 'bad_nick'], [{}, 'bad_nick']]) {
  r = await call('enter', 'POST', body);
  ok(r.status === 400 && r.data.error === code, 'ввод ' + JSON.stringify(body).slice(0, 40) + ' → ' + code, r);
}
r = await call('enter', 'POST', { nick: 'Anna', password: 'Anna' });
ok(r.status === 400, 'пароль не равен нику (без учёта регистра)');

// ---------- защита запросов ----------
r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123' }, { headers: { 'x-globe': null } });
ok(r.status === 403 && r.data.error === 'header', 'нет X-Globe → 403', r);
r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123' }, { headers: { origin: 'https://evil.example' } });
ok(r.status === 403 && r.data.error === 'origin', 'чужой Origin → 403', r);
r = await call('enter', 'POST', 'nick=a', { raw: true, headers: { 'content-type': 'text/plain' } });
ok(r.status === 415, 'не JSON → 415', r.status);
r = await call('enter', 'POST', '{bad', { raw: true });
ok(r.status === 400 && r.data.error === 'bad_json', 'битый JSON → 400', r);
r = await call('enter', 'POST', '[]', { raw: true });
ok(r.status === 400, 'JSON-массив вместо объекта → 400');
r = await call('enter', 'POST', 'x'.repeat(5000), { raw: true });
ok(r.status === 413, 'слишком большое тело → 413', r.status);
r = await call('enter', 'GET');
ok(r.status === 405 && /POST/.test(r.headers.get('allow') || ''), 'enter: GET не принимается');

// ---------- места ----------
const A = { id: 'k1abc', city: 'Париж', country: 'Франция', cc: 'FR', lat: 48.8566, lon: 2.3522, at: 1700000000000 };
const B = { id: 'k2def', city: 'Лион', country: 'Франция', cc: 'FR', lat: 45.764, lon: 4.8357, at: 1700000100000 };
const C = { id: 'k3ghi', city: 'Токио', country: 'Япония', cc: 'JP', lat: 35.6762, lon: 139.6503, at: 1700000200000 };
r = await call('places', 'PUT', { places: [A], rev: 0 });
ok(r.status === 401, 'PUT без входа → 401');
r = await call('places', 'PUT', { places: [A], rev: 0 }, { cookie: masha });
ok(r.status === 200 && r.data.rev === 1, 'PUT rev 0 → rev 1', r);
r = await call('places', 'PUT', { places: [A, B], rev: 1 }, { cookie: masha2 });
ok(r.status === 200 && r.data.rev === 2, 'второе устройство дописывает → rev 2', r);
r = await call('places', 'PUT', { places: [A, C], rev: 1 }, { cookie: masha });
ok(r.status === 409 && r.data.error === 'conflict' && r.data.rev === 2 && r.data.places.length === 2 && r.data.places[1].id === 'k2def', 'устаревшая версия → 409 и текущее состояние', r);
r = await call('me', 'GET', undefined, { cookie: masha });
ok(r.data.places.length === 2 && r.data.rev === 2 && r.data.places[0].city === 'Париж', 'me отдаёт сохранённое');
const u = mock.db.prepare("select n_cities, n_countries from users where nick_key = 'маша'").get();
ok(u.n_cities === 2 && u.n_countries === 1, 'счётчики городов и стран пересчитаны на сервере', u);
r = await call('places', 'PUT', { places: [A, B, C], rev: 2 }, { cookie: masha });
ok(r.status === 200 && r.data.rev === 3, 'добавили третий');
ok(mock.db.prepare("select n_cities c, n_countries k from users where nick_key = 'маша'").get().k === 2, 'две страны');
// проверка мест
const bad = [
  [{ places: 'x', rev: 3 }, 'не массив'], [{ places: [{ city: 'X', lat: 91, lon: 0, id: 'a' }], rev: 3 }, 'широта'], [{ places: [{ city: 'X', lat: 1, lon: 181, id: 'a' }], rev: 3 }, 'долгота'],
  [{ places: [{ city: '', lat: 1, lon: 1, id: 'a' }], rev: 3 }, 'пустой город'], [{ places: [{ city: 'X', lat: '1', lon: 1, id: 'a' }], rev: 3 }, 'строка вместо числа'],
  [{ places: [{ city: 'X', lat: 1, lon: 1 }], rev: 3 }, 'нет id'], [{ places: [null], rev: 3 }, 'null'], [{ places: Array.from({ length: 2001 }, (_, i) => ({ id: 'i' + i, city: 'X', lat: 1, lon: 1 })), rev: 3 }, '2001 место'],
];
for (const [body, name] of bad) { r = await call('places', 'PUT', body, { cookie: masha }); ok(r.status === 400 && r.data.error === 'bad_places', 'неверные места: ' + name, r); }
r = await call('places', 'PUT', { places: [{ id: 'z1', city: '<script>alert(1)</script>Рим', country: 'Италия', cc: 'it', lat: 41.9, lon: 12.5, at: 5, extra: 'drop' }], rev: 3 }, { cookie: masha });
ok(r.status === 200, 'место с тегами в названии принимается', r);
r = await call('me', 'GET', undefined, { cookie: masha });
ok(r.data.places[0].city === 'scriptalert(1)/scriptРим' && r.data.places[0].cc === 'IT' && !('extra' in r.data.places[0]), 'теги вычищены, код страны в верхнем регистре, лишние поля убраны', r.data.places[0]);
r = await call('places', 'PUT', { places: [A, B, C], rev: 4 }, { cookie: masha });
ok(r.status === 200, 'вернули три места');
r = await call('places', 'PUT', { places: [A], rev: 'x' }, { cookie: masha });
ok(r.status === 409, 'rev не число → считается устаревшим', r.status);

// ---------- ограничения попыток ----------
let last;
for (let i = 0; i < 9; i++) last = await call('enter', 'POST', { nick: 'Маша', password: 'nope' + i + 'zzz' }, { ip: '10.9.9.9' });
ok(last.status === 429, 'после 8 неудач с одного адреса → 429', last.status);
r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123' }, { ip: '10.9.9.9' });
ok(r.status === 429, 'пока блокировка, даже верный пароль не пускает', r.status);
r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123' }, { ip: '10.8.8.8' });
ok(r.status === 200, 'с другого адреса верный пароль пускает (чужие неудачи не блокируют владельца)', r.status);
// много новых аккаунтов с одного адреса
let made = 0, limited = 0;
for (let i = 0; i < 8; i++) { r = await call('enter', 'POST', { nick: 'Гость' + i, password: 'password' + i, create: true }, { ip: '10.7.7.7' }); if (r.status === 200) made++; if (r.status === 429) limited++; }
ok(made === 5 && limited === 3, 'не больше 5 новых аккаунтов в час с адреса', { made, limited });
// успешный вход сбрасывает счётчики
for (let i = 0; i < 3; i++) await call('enter', 'POST', { nick: 'Гость1', password: 'bad' + i + 'xxxxx' }, { ip: '10.6.6.6' });
r = await call('enter', 'POST', { nick: 'Гость1', password: 'password1' }, { ip: '10.6.6.6' });
ok(r.status === 200 && mock.db.prepare("select count(*) c from rate_limits where key like 'fail:гость1%'").get().c === 0, 'верный пароль обнуляет неудачи', r.status);

// ---------- сессии ----------
const cookies = [];
for (let i = 0; i < 12; i++) { r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123' }, { ip: '10.5.5.' + i }); cookies.push(r.cookie); }
ok(mock.db.prepare("select count(*) c from sessions where user_id = (select id from users where nick_key = 'маша')").get().c === 10, 'не больше 10 входов на человека');
r = await call('me', 'GET', undefined, { cookie: cookies[11] });
ok(r.status === 200, 'свежий вход жив');
r = await call('me', 'GET', undefined, { cookie: masha });
ok(r.status === 401, 'самый старый вход закрыт', r.status);
// просроченная сессия
mock.db.prepare("update sessions set expires_at = '2000-01-01T00:00:00.000Z' where id = (select max(id) from sessions)").run();
r = await call('me', 'GET', undefined, { cookie: cookies[11] });
ok(r.status === 401, 'просроченная сессия не работает');
// продление
mock.db.prepare("update sessions set expires_at = ? where id = (select min(id) from sessions)").run(new Date(Date.now() + 5 * 86400000).toISOString());
const { createHash } = await import('node:crypto');
const sid = mock.db.prepare('select id from sessions where token_hash = ?').get(createHash('sha256').update(cookies[5].slice(5)).digest('hex')).id;
mock.db.prepare('update sessions set expires_at = ? where id = ?').run(new Date(Date.now() + 5 * 86400000).toISOString(), sid);
r = await call('me', 'GET', undefined, { cookie: cookies[5] });
const ex = mock.db.prepare('select expires_at e from sessions where id = ?').get(sid).e;
ok(r.status === 200 && Date.parse(ex) - Date.now() > 58 * 86400000, 'вход продлевается при открытии', ex);
const ex2 = mock.db.prepare('select expires_at e from sessions where id = ?').get(sid).e;
r = await call('me', 'GET', undefined, { cookie: cookies[5] });
ok(mock.db.prepare('select expires_at e from sessions where id = ?').get(sid).e === ex2, 'повторное открытие в тот же день срок не двигает');

// ---------- выход ----------
r = await call('logout', 'POST', {}, { cookie: cookies[10] });
ok(r.status === 200 && r.set.some(s => /Max-Age=0/.test(s)), 'выход очищает cookie', r.set);
r = await call('me', 'GET', undefined, { cookie: cookies[10] });
ok(r.status === 401, 'после выхода ключ не работает');

// ---------- удаление аккаунта ----------
r = await call('me', 'DELETE', { password: 'wrong-password' }, { cookie: cookies[9] });
ok(r.status === 401, 'удалить с неверным паролем нельзя');
r = await call('me', 'DELETE', {}, { cookie: cookies[9] });
ok(r.status === 401, 'удалить без пароля нельзя');
r = await call('me', 'DELETE', { password: 'secret123' }, { cookie: cookies[9] });
ok(r.status === 200, 'удаление с верным паролем', r);
ok(mock.db.prepare("select count(*) c from users where nick_key = 'маша'").get().c === 0 && mock.db.prepare('select count(*) c from sessions where user_id not in (select id from users)').get().c === 0, 'аккаунт и его входы удалены');
r = await call('me', 'GET', undefined, { cookie: cookies[8] });
ok(r.status === 401, 'другие входы удалённого аккаунта тоже не работают');
r = await call('enter', 'POST', { nick: 'Маша', password: 'secret123', create: true }, { ip: '10.4.4.4' });
ok(r.status === 200 && r.data.created === true && r.data.places.length === 0, 'ник можно занять снова, глобус пустой', r);

// ---------- друзья ----------
{
  const mk = async (nick, ip) => (await call('enter', 'POST', { nick, password: 'secret-' + nick, create: true }, { ip })).cookie;
  const place = (id, city, cc) => ({ id, city, country: cc, cc, lat: 10, lon: 20, at: 1 });
  const save = async (cookie, list) => { const cur = await call('me', 'GET', undefined, { cookie }); return call('places', 'PUT', { places: list, rev: cur.data.rev }, { cookie }); };
  const anna = await mk('Анна', '10.5.0.1'), boris = await mk('Борис', '10.5.0.2'), vera = await mk('Вера', '10.5.0.3'), anton = await mk('Антон', '10.5.0.4');
  ok(anna && boris && vera && anton, 'друзья: четыре аккаунта созданы');
  await save(anna, [place('a1', 'Лиссабон', 'PT'), place('a2', 'Порту', 'PT'), place('a3', 'Рим', 'IT')]);
  await save(boris, [place('b1', 'Париж', 'FR'), place('b2', 'Лион', 'FR'), place('b3', 'Берлин', 'DE'), place('b4', 'Вена', 'AT'), place('b5', 'Грац', 'AT')]);

  r = await call('friends', 'GET');
  ok(r.status === 401 && r.data.error === 'auth', 'друзья без входа → 401', r);
  r = await call('friends?q=бо', 'GET');
  ok(r.status === 401, 'поиск без входа → 401', r.status);
  r = await call('friends', 'POST', { nick: 'Борис' }, { cookie: anna, headers: { 'x-globe': null } });
  ok(r.status === 403, 'добавить без заголовка X-Globe нельзя', r.status);
  r = await call('friends', 'POST', { nick: 'Борис' }, { cookie: anna, headers: { origin: 'https://evil.example' } });
  ok(r.status === 403, 'добавить с чужого сайта нельзя', r.status);
  r = await call('friends', 'PATCH', {}, { cookie: anna });
  ok(r.status === 405, 'друзья: только GET, POST, DELETE и PUT', r.status);

  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.status === 200 && r.data.me.nick === 'Анна' && r.data.me.cities === 3 && r.data.me.countries === 2 && r.data.me.visible === true && r.data.friends.length === 0, 'пустой список друзей и мои числа', r.data);
  ok(r.headers.get('cache-control') === 'no-store', 'список друзей не кэшируется');

  // поиск
  r = await call('friends?q=' + encodeURIComponent('бо'), 'GET', undefined, { cookie: anna });
  ok(r.status === 200 && r.data.found.length === 1 && r.data.found[0].nick === 'Борис' && r.data.found[0].friend === false, 'поиск «бо» находит Бориса', r.data);
  r = await call('friends?q=' + encodeURIComponent('БОР'), 'GET', undefined, { cookie: anna });
  ok(r.data.found.length === 1 && r.data.found[0].nick === 'Борис', 'поиск без учёта регистра', r.data);
  r = await call('friends?q=' + encodeURIComponent('б'), 'GET', undefined, { cookie: anna });
  ok(r.status === 200 && r.data.found.length === 0, 'поиск по одной букве ничего не отдаёт', r.data);
  r = await call('friends?q=' + encodeURIComponent('ан'), 'GET', undefined, { cookie: anna });
  ok(r.data.found.length === 1 && r.data.found[0].nick === 'Антон', 'себя в поиске нет (Анна ищет «ан» и видит только Антона)', r.data);
  for (const q of ['%%', 'б_', '_б', "' or 1=1 --", '\\']) {
    r = await call('friends?q=' + encodeURIComponent(q), 'GET', undefined, { cookie: anna });
    ok(r.status === 200 && r.data.found.length === 0, 'поиск «' + q + '» не работает как шаблон и не ломает запрос', r.data);
  }
  r = await call('friends?q=', 'GET', undefined, { cookie: anna });
  ok(r.status === 200 && r.data.found.length === 0, 'пустой поиск → пустой ответ');

  // добавить
  r = await call('friends', 'POST', { nick: 'борис' }, { cookie: anna });
  ok(r.status === 200 && r.data.ok, 'добавить друга по нику без учёта регистра', r);
  r = await call('friends', 'POST', { nick: 'Борис' }, { cookie: anna });
  ok(r.status === 200, 'повторное добавление не ошибка');
  ok(mock.db.prepare('select count(*) c from friendships').get().c === 1, 'повторно строка не появляется');
  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.data.friends.length === 1 && r.data.friends[0].nick === 'Борис' && r.data.friends[0].cities === 5 && r.data.friends[0].countries === 3, 'в списке Борис с его числами', r.data);
  ok(!JSON.stringify(r.data).includes('Париж') && !JSON.stringify(r.data).includes('places') && !JSON.stringify(r.data).includes('lat'), 'сами места друга в ответе не передаются');
  r = await call('friends?q=' + encodeURIComponent('бо'), 'GET', undefined, { cookie: anna });
  ok(r.data.found[0].friend === true, 'в поиске друг помечен');
  r = await call('friends', 'POST', { nick: 'Анна' }, { cookie: anna });
  ok(r.status === 400 && r.data.error === 'self', 'себя добавить нельзя', r);
  r = await call('friends', 'POST', { nick: 'Нетакого' }, { cookie: anna });
  ok(r.status === 404 && r.data.error === 'no_friend', 'неизвестный ник → 404', r);
  for (const nick of ['<b>x</b>', 'a', '', null, 5]) {
    r = await call('friends', 'POST', { nick }, { cookie: anna });
    ok(r.status === 400 && r.data.error === 'bad_nick', 'неверный ник ' + JSON.stringify(nick) + ' → 400', r);
  }
  r = await call('friends', 'POST', '[1]', { cookie: anna, raw: true });
  ok(r.status === 400, 'не объект в теле → 400');
  // чужие числа обновляются вместе с их местами
  await save(boris, [place('b1', 'Париж', 'FR'), place('b2', 'Лион', 'FR'), place('b3', 'Берлин', 'DE'), place('b4', 'Вена', 'AT'), place('b5', 'Грац', 'AT'), place('b6', 'Мадрид', 'ES')]);
  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.data.friends[0].cities === 6 && r.data.friends[0].countries === 4, 'числа друга обновились после его сохранения', r.data.friends);

  // скрыть себя
  r = await call('friends', 'PUT', { visible: 'no' }, { cookie: boris });
  ok(r.status === 400, 'visible должен быть true или false', r.status);
  r = await call('friends', 'PUT', { visible: false }, { cookie: boris });
  ok(r.status === 200 && r.data.visible === false, 'Борис скрывает себя', r);
  r = await call('friends', 'GET', undefined, { cookie: boris });
  ok(r.data.me.visible === false, 'Борис видит, что скрыт');
  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.data.friends.length === 1 && r.data.friends[0].nick === 'Борис' && r.data.friends[0].hidden === true && !('cities' in r.data.friends[0]) && !('countries' in r.data.friends[0]), 'у скрывшего себя друга числа не видны', r.data.friends);
  r = await call('friends?q=' + encodeURIComponent('бо'), 'GET', undefined, { cookie: vera });
  ok(r.data.found.length === 0, 'скрытого нет в поиске');
  r = await call('friends', 'POST', { nick: 'Борис' }, { cookie: vera });
  ok(r.status === 404 && r.data.error === 'no_friend', 'скрытого нельзя добавить (ответ такой же, как для неизвестного ника)', r);
  r = await call('friends', 'PUT', { visible: true }, { cookie: boris });
  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.data.friends[0].cities === 6 && !r.data.friends[0].hidden, 'после возврата числа снова видны');

  // дружба взаимная, убирают её тоже вместе
  r = await call('friends', 'POST', { nick: 'Анна' }, { cookie: boris });
  ok(r.status === 200, 'Борис добавляет Анну');
  r = await call('friends', 'DELETE', { nick: 'Борис' }, { cookie: anna });
  ok(r.status === 200, 'Анна убирает Бориса');
  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.data.friends.length === 0, 'у Анны Бориса больше нет');
  r = await call('friends', 'GET', undefined, { cookie: boris });
  ok(r.data.friends.length === 0 && r.data.requests.length === 0, 'у Бориса Анны тоже нет: дружба рвётся с обеих сторон', r.data);
  r = await call('friends', 'DELETE', { nick: 'Нетакого' }, { cookie: anna });
  ok(r.status === 200, 'убрать неизвестного не ошибка');
  r = await call('friends', 'DELETE', { nick: 'Вера' }, { cookie: anna });
  ok(r.status === 200 && mock.db.prepare('select count(*) c from friendships').get().c === 0, 'убрать не друга ничего не ломает');

  // порядок: друзья идут в том порядке, в каком добавлены
  await call('friends', 'POST', { nick: 'Вера' }, { cookie: anna });
  await call('friends', 'POST', { nick: 'Антон' }, { cookie: anna });
  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.data.friends.map(f => f.nick).join() === 'Вера,Антон', 'друзья в порядке добавления', r.data.friends);

  // предел числа друзей
  {
    const ins = mock.db.prepare("insert into users (nick, nick_key, pass_hash, created_at, updated_at, last_seen) values (?, ?, 'x', 'now', 'now', 'now')");
    const link = mock.db.prepare("insert or ignore into friendships (user_id, friend_id, created_at) values (?, ?, 'now')");
    const annaId = mock.db.prepare("select id from users where nick_key = 'анна'").get().id;
    for (let i = 0; i < 200; i++) { const id = Number(ins.run('Фейк' + i, 'фейк' + i).lastInsertRowid); link.run(annaId, id); }
    r = await call('friends', 'POST', { nick: 'Борис' }, { cookie: anna });
    ok(r.status === 409 && r.data.error === 'limit', 'больше 200 друзей нельзя', r);
    mock.db.prepare("delete from users where nick_key like 'фейк%'").run();
  }

  // лимит поиска: 120 запросов за 10 минут
  {
    let last = null;
    for (let i = 0; i < 121; i++) last = await call('friends?q=' + encodeURIComponent('ве'), 'GET', undefined, { cookie: vera });
    ok(last.status === 429 && last.data.error === 'too_many', '121-й поиск за 10 минут → 429', last.status);
    r = await call('friends', 'GET', undefined, { cookie: vera });
    ok(r.status === 200, 'список при этом открывается');
  }

  // удаление аккаунта стирает его связи с обеих сторон
  r = await call('me', 'DELETE', { password: 'secret-Борис' }, { cookie: boris });
  ok(r.status === 200, 'Борис удаляет аккаунт');
  ok(mock.db.prepare("select count(*) c from friendships f where f.user_id not in (select id from users) or f.friend_id not in (select id from users)").get().c === 0, 'связи удалённого аккаунта стёрты');
  r = await call('friends', 'GET', undefined, { cookie: anna });
  ok(r.status === 200 && r.data.friends.every(f => f.nick !== 'Борис'), 'у друзей удалённого он исчез', r.data.friends);
}

// ---------- глобус друга и переписка ----------
{
  const mk = async (nick, ip) => (await call('enter', 'POST', { nick, password: 'secret-' + nick, create: true }, { ip })).cookie;
  const q = (o) => '?' + new URLSearchParams(o);
  const get = (name, cookie) => call(name, 'GET', undefined, { cookie });
  const lena = await mk('Лена', '10.6.0.1'), oleg = await mk('Олег', '10.6.0.2'), eva = await mk('Ева', '10.6.0.3');
  await call('places', 'PUT', { places: [{ id: 'l1', city: 'Бургас', country: 'Болгария', cc: 'BG', lat: 42.5, lon: 27.4, at: 5 }], rev: 0 }, { cookie: lena });

  r = await get('friends' + q({ globe: 'Лена' }), oleg);
  ok(r.status === 403 && r.data.error === 'closed', 'глобус чужого человека закрыт', r);
  r = await get('friends' + q({ globe: 'Нетникого' }), oleg);
  ok(r.status === 403 && r.data.error === 'closed', 'для неизвестного ника ответ такой же', r);
  r = await call('friends', 'POST', { nick: 'Лена' }, { cookie: oleg });
  ok(r.data.state === 'sent', 'Олег отправил заявку', r.data);
  r = await get('friends' + q({ globe: 'Лена' }), oleg);
  ok(r.status === 403 && !JSON.stringify(r.data).includes('Бургас'), 'заявки мало: глобус ещё закрыт', r);
  r = await call('messages', 'POST', { with: 'Лена', text: 'привет' }, { cookie: oleg });
  ok(r.status === 403, 'и написать до подтверждения нельзя', r);
  r = await get('friends', lena);
  ok(r.data.requests.join() === 'Олег' && r.data.friends.length === 0, 'Лена видит заявку', r.data);
  r = await get('messages', lena);
  ok(r.data.requests === 1 && r.data.unread === 0, 'значок: одна заявка', r.data);

  r = await call('friends', 'POST', { nick: 'Олег' }, { cookie: lena });
  ok(r.data.state === 'open', 'Лена приняла', r.data);
  r = await get('friends' + q({ globe: 'лена' }), oleg);
  ok(r.status === 200 && r.data.nick === 'Лена' && r.data.places.length === 1 && r.data.places[0].city === 'Бургас', 'Олег видит глобус Лены', r.data);
  r = await get('friends' + q({ globe: 'Олег' }), lena);
  ok(r.status === 200 && r.data.places.length === 0, 'Лена видит глобус Олега');
  r = await get('friends' + q({ globe: 'Лена' }), eva);
  ok(r.status === 403, 'посторонняя Ева глобус не видит');
  r = await get('friends' + q({ globe: 'Лена' }));
  ok(r.status === 401, 'без входа глобус друга не открыть');
  r = await get('friends', lena);
  ok(r.data.requests.length === 0 && r.data.friends[0].state === 'open', 'заявка ушла из списка');

  // переписка
  r = await get('messages' + q({ with: 'Лена' }), oleg);
  ok(r.status === 200 && r.data.messages.length === 0, 'переписка пустая');
  r = await call('messages', 'POST', { with: 'Лена', text: '  Привет!\r\nКак Бургас? <b>👨‍👩‍👧</b> ' }, { cookie: oleg });
  ok(r.status === 200 && r.data.message.mine && r.data.message.text === 'Привет!\nКак Бургас? <b>👨‍👩‍👧</b>', 'сообщение отправлено, эмодзи и перенос целы', r.data);
  r = await get('messages', lena);
  ok(r.data.unread === 1, 'у Лены одно непрочитанное', r.data);
  r = await get('friends', lena);
  ok(r.data.friends[0].unread === 1, 'и оно видно у друга в списке');
  r = await get('messages' + q({ with: 'Лена' }), oleg);
  ok(r.data.seen === 0, 'Олег видит, что ещё не прочитано');
  r = await get('messages' + q({ with: 'Олег' }), lena);
  ok(r.data.messages.length === 1 && !r.data.messages[0].mine && Math.abs(r.data.messages[0].at - Date.now()) < 60000, 'Лена читает', r.data);
  const first = r.data.messages[0].id;
  r = await get('messages', lena);
  ok(r.data.unread === 0, 'прочитанное больше не считается');
  r = await get('messages' + q({ with: 'Лена', after: first }), oleg);
  ok(r.data.messages.length === 0 && r.data.seen === first, 'Олег видит «прочитано», старое не повторяется', r.data);
  await call('messages', 'POST', { with: 'Олег', text: 'Тепло' }, { cookie: lena });
  r = await get('messages' + q({ with: 'Лена', after: first }), oleg);
  ok(r.data.messages.length === 1 && r.data.messages[0].text === 'Тепло', 'приходит только новое');

  // чужим переписка не видна, неверное не принимается
  r = await get('messages' + q({ with: 'Лена' }), eva);
  ok(r.status === 403 && !JSON.stringify(r.data).includes('Тепло'), 'Ева чужую переписку не читает', r);
  await call('friends', 'POST', { nick: 'Лена' }, { cookie: eva }); await call('friends', 'POST', { nick: 'Ева' }, { cookie: lena });
  r = await get('messages' + q({ with: 'Лена' }), eva);
  ok(r.status === 200 && r.data.messages.length === 0, 'подруга Ева видит только свою переписку с Леной, пока пустую', r.data);
  r = await get('messages' + q({ with: 'Лена' }));
  ok(r.status === 401, 'без входа → 401');
  r = await call('messages', 'POST', { with: 'Лена', text: 'x' }, { cookie: oleg, headers: { origin: 'https://evil.example' } });
  ok(r.status === 403 && r.data.error === 'origin', 'отправить с чужого сайта нельзя', r);
  for (const [text, code] of [['', 'empty'], ['  \n ', 'empty'], [5, 'empty'], ['я'.repeat(1001), 'long']]) {
    r = await call('messages', 'POST', { with: 'Лена', text }, { cookie: oleg });
    ok(r.status === 400 && r.data.error === code, 'плохой текст → ' + code, r);
  }
  r = await get('messages' + q({ with: 'Лена', after: "1' or 1=1" }), oleg);
  ok(r.status === 200, 'мусор в after не ломает запрос', r.status);

  // страницы истории
  const ids = mock.db.prepare("select nick, id from users where nick in ('Лена','Олег')").all();
  const by = Object.fromEntries(ids.map(x => [x.nick, x.id]));
  const put = mock.db.prepare('insert into messages (from_id, to_id, body, at) values (?, ?, ?, 1)');
  for (let i = 0; i < 60; i++) put.run(by['Лена'], by['Олег'], 'm' + i);
  r = await get('messages' + q({ with: 'Лена' }), oleg);
  ok(r.data.messages.length === 50 && r.data.more && r.data.messages.at(-1).text === 'm59', 'последние 50', r.data.messages.length);
  r = await get('messages' + q({ with: 'Лена', before: r.data.messages[0].id }), oleg);
  ok(r.data.messages.length === 12 && !r.data.more && r.data.messages[0].id === first, 'и остальные 12 раньше', r.data.messages.length);

  // скрыться, расстаться, лимит, удаление
  await call('friends', 'PUT', { visible: false }, { cookie: lena });
  r = await get('friends' + q({ globe: 'Лена' }), oleg);
  ok(r.status === 403 && r.data.error === 'hidden', 'скрывшая себя Лена глобус закрыла', r);
  await call('friends', 'PUT', { visible: true }, { cookie: lena });
  let last; for (let i = 0; i < 31; i++) last = await call('messages', 'POST', { with: 'Лена', text: 'спам ' + i }, { cookie: oleg });
  ok(last.status === 429, 'больше 30 сообщений в минуту нельзя', last.status);
  await call('friends', 'DELETE', { nick: 'Олег' }, { cookie: lena });
  r = await get('friends' + q({ globe: 'Лена' }), oleg);
  ok(r.status === 403, 'после разрыва глобус закрыт');
  r = await get('messages' + q({ with: 'Лена' }), oleg);
  ok(r.status === 403, 'и переписка тоже');
  r = await get('messages', lena);
  ok(r.data.unread === 0, 'непрочитанное от бывшего друга не мигает', r.data);

  // добавленные до появления глобусов друзей: сами собой ничего не открывают
  mock.db.prepare("insert into friendships (user_id, friend_id, created_at) values (?, ?, 'now'), (?, ?, 'now')").run(by['Лена'], by['Олег'], by['Олег'], by['Лена']);
  r = await get('friends', oleg);
  ok(r.data.friends.find(f => f.nick === 'Лена').state === 'old' && r.data.requests.length === 0, 'старая связь: числа есть, глобус закрыт', r.data);
  r = await get('friends' + q({ globe: 'Лена' }), oleg);
  ok(r.status === 403, 'старая взаимная связь глобус не открывает');
  await call('friends', 'POST', { nick: 'Лена' }, { cookie: oleg });
  r = await call('friends', 'POST', { nick: 'Олег' }, { cookie: lena });
  ok(r.data.state === 'open', 'после согласия обоих открывает', r.data);

  await call('me', 'DELETE', { password: 'secret-Лена' }, { cookie: lena });
  ok(mock.db.prepare('select count(*) c from messages where from_id = ? or to_id = ?').get(by['Лена'], by['Лена']).c === 0, 'с аккаунтом стирается переписка');
}

// ---------- уведомления ----------
{
  const c = await import('node:crypto'), { createServer } = await import('node:http'), { encrypt, goodEndpoint } = await import('../../api/_lib/push.js');
  const u = s => Buffer.from(s, 'base64url');
  // пример из RFC 8291, приложение A
  const sample = encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { salt: u('DGv6ra1nlYgDCS1FRnbzlw'), secret: u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  ok(sample.toString('base64url') === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', 'шифрование совпадает с примером из стандарта', sample.toString('base64url'));

  for (const [e, want] of [['https://web.push.apple.com/abc', true], ['https://fcm.googleapis.com/fcm/send/x', true], ['https://updates.push.services.mozilla.com/wpush/v2/x', true], ['http://web.push.apple.com/a', false], ['https://evil.example/', false], ['https://push.apple.com.evil.example/', false], ['https://169.254.169.254/', false], ['https://fcm.googleapis.com:8443/', false], ['https://a@fcm.googleapis.com/', false], [5, false]]) ok(goodEndpoint(e) === want, 'адрес службы: ' + e);

  const got = []; let answer = 201;
  const srv = createServer((q, s) => { const b = []; q.on('data', x => b.push(x)); q.on('end', () => { got.push({ url: q.url, headers: q.headers, body: Buffer.concat(b) }); s.writeHead(answer).end(); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  process.env.GLOBUS_PUSH_TEST = base;
  const device = name => { const e = c.createECDH('prime256v1'); e.generateKeys(); const auth = c.randomBytes(16); return { e, auth, sub: { endpoint: base + name, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } } }; };
  const open = (d, b) => {   // как это делает браузер
    const salt = b.subarray(0, 16), pub = b.subarray(21, 86), data = b.subarray(86), h = (i, s, n, l) => Buffer.from(c.hkdfSync('sha256', i, s, n, l));
    const ikm = h(d.e.computeSecret(pub), d.auth, Buffer.concat([Buffer.from('WebPush: info\0'), d.e.getPublicKey(), pub]), 32);
    const x = c.createDecipheriv('aes-128-gcm', h(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), h(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    x.setAuthTag(data.subarray(-16)); const p = Buffer.concat([x.update(data.subarray(0, -16)), x.final()]); return JSON.parse(p.subarray(0, -1).toString());
  };
  const enter = (nick, ip) => call('enter', 'POST', { nick, password: 'secret-' + nick, create: true }, { ip }).then(x => x.cookie);
  const ira = await enter('Ира', '10.8.0.1'), yan = await enter('Ян Пуш', '10.8.0.2');
  await call('friends', 'POST', { nick: 'Ян Пуш' }, { cookie: ira }); await call('friends', 'POST', { nick: 'Ира' }, { cookie: yan });
  r = await call('push', 'GET'); ok(r.status === 401, 'ключ уведомлений без входа не нужен', r.status);
  r = await call('push', 'GET', undefined, { cookie: yan }); const key = r.data.key;
  ok(u(key).length === 65, 'ключ сервера создан', r.data);
  const phone = device('phone');
  r = await call('push', 'POST', { endpoint: 'https://evil.example/', keys: phone.sub.keys }, { cookie: yan }); ok(r.status === 400, 'чужой адрес не принимается', r);
  r = await call('push', 'POST', { ...phone.sub, keys: { p256dh: 'x', auth: 'y' } }, { cookie: yan }); ok(r.status === 400, 'плохие ключи не принимаются', r);
  r = await call('push', 'POST', phone.sub, { cookie: yan }); ok(r.status === 200, 'телефон Яна подписан', r);
  await call('push', 'POST', phone.sub, { cookie: yan }); ok(mock.db.prepare('select count(*) c from push_subs').get().c === 1, 'повторная подписка не двоится');
  await call('messages', 'POST', { with: 'Ян Пуш', text: 'Привет!\nТы где? 🙂' }, { cookie: ira });
  ok(got.length === 1 && got[0].url === '/phone', 'уведомление ушло на телефон Яна', got.length);
  const msg = open(phone, got[0].body);
  ok(msg.from === 'Ира' && msg.text === 'Привет! Ты где? 🙂' && msg.unread === 1, 'телефон расшифровал: от кого и что', msg);
  ok(!got[0].body.includes('Привет'), 'по дороге текст зашифрован');
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(got[0].headers.authorization), claims = JSON.parse(u(m[2]));
  const pub = c.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: u(key).subarray(1, 33).toString('base64url'), y: u(key).subarray(33).toString('base64url') } });
  ok(m[4] === key && c.verify('sha256', Buffer.from(m[1] + '.' + m[2]), { key: pub, dsaEncoding: 'ieee-p1363' }, u(m[3])) && claims.aud === base.slice(0, -1) && claims.exp * 1000 - Date.now() < 864e5 && claims.sub.startsWith('https://'), 'подпись сервера верна', claims);
  await call('messages', 'POST', { with: 'Ира', text: 'тут' }, { cookie: yan }); ok(got.length === 1, 'себе и тому, кто не включал, ничего не шлём');
  await call('messages', 'POST', { with: 'Ян Пуш', text: 'я'.repeat(1000) }, { cookie: ira });
  ok(got[1].body.length < 4096 && [...open(phone, got[1].body).text].length === 160, 'длинное сообщение укорочено');
  // на этом же телефоне вошёл другой человек
  await call('push', 'POST', phone.sub, { cookie: ira }); await call('messages', 'POST', { with: 'Ян Пуш', text: 'x' }, { cookie: ira });
  ok(got.length === 2, 'после смены аккаунта на телефоне прежнему владельцу сюда не приходит');
  await call('push', 'POST', phone.sub, { cookie: yan }); answer = 410; await call('messages', 'POST', { with: 'Ян Пуш', text: 'x' }, { cookie: ira });
  ok(got.length === 3 && mock.db.prepare('select count(*) c from push_subs').get().c === 0, 'мёртвая подписка стирается');
  answer = 500; await call('push', 'POST', phone.sub, { cookie: yan }); r = await call('messages', 'POST', { with: 'Ян Пуш', text: 'x' }, { cookie: ira });
  ok(r.status === 200, 'сбой службы уведомлений не мешает сообщению');
  await call('push', 'DELETE', { endpoint: phone.sub.endpoint }, { cookie: ira }); ok(mock.db.prepare('select count(*) c from push_subs').get().c === 1, 'чужую подписку не выключить');
  await call('logout', 'POST', {}, { cookie: yan }); ok(mock.db.prepare('select count(*) c from push_subs').get().c === 0, 'после выхода уведомления на это устройство не идут');
  srv.close(); delete process.env.GLOBUS_PUSH_TEST;
}

// ---------- ошибки базы ----------
const savedUrl = process.env.GLOBUS_SQL_URL;
process.env.GLOBUS_SQL_URL = 'http://127.0.0.1:1/sql';
r = await call('health', 'GET');
ok(r.status === 503 && r.data.error === 'db', 'база недоступна → 503, без подробностей', r);
r = await call('me', 'GET', undefined, { cookie: cookies[11] });
ok(r.status === 503, 'me при недоступной базе → 503 (а не 401: человека не выкидывает)', r.status);
process.env.GLOBUS_SQL_URL = savedUrl;

// ---------- скорость хэширования ----------
const t0 = performance.now();
await call('enter', 'POST', { nick: 'Тайминг', password: 'password-timing', create: true }, { ip: '10.3.3.3' });
const t1 = performance.now();
await call('enter', 'POST', { nick: 'Тайминг', password: 'password-timing' }, { ip: '10.3.3.4' });
console.log(`время: создание ${Math.round(t1 - t0)} мс, вход ${Math.round(performance.now() - t1)} мс`);

if (process.env.SHOW_SQL) for (const [q, p] of mock.stats.distinct) console.log('SQL>', q, '\n   params:', JSON.stringify(p).slice(0, 200));
console.log(`проверок пройдено: ${passed}, не прошло: ${failed}`);
await mock.close();
process.exit(failed ? 1 : 0);
