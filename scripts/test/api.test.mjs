// Проверка сервера целиком на макете базы: node scripts/test/api.test.mjs
import { startMock } from './mock-neon.mjs';
import { performance } from 'node:perf_hooks';

const mock = await startMock({ log: false });
process.env.DATABASE_URL = 'postgres://test:test@db.example.test/globus';
process.env.GLOBUS_SQL_URL = mock.url;

const mods = {};
for (const n of ['enter', 'me', 'places', 'logout', 'health']) mods[n] = (await import(`../../api/${n}.js`)).default;

let failed = 0, passed = 0;
const ok = (cond, name, extra) => { if (cond) passed++; else { failed++; console.log('✗', name, extra === undefined ? '' : JSON.stringify(extra)); } };

const ORIGIN = 'https://globe.test';
async function call(name, method, body, { cookie, ip = '10.0.0.1', headers = {}, raw = false } = {}) {
  const h = { 'x-forwarded-for': ip, 'x-forwarded-proto': 'https', host: 'globe.test' };
  if (method !== 'GET') { h.origin = ORIGIN; h['x-globe'] = '1'; h['content-type'] = 'application/json'; }
  if (cookie) h.cookie = cookie;
  for (const [k, v] of Object.entries(headers)) { if (v === null) delete h[k]; else h[k] = v; }
  const req = new Request(ORIGIN + '/api/' + name, { method, headers: h, body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)) });
  const res = await mods[name].fetch(req);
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
