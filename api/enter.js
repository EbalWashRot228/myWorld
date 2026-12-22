// POST /api/enter { nick, password } — вход; с register: true — новый аккаунт (занятый ник → 409, даже если пароль подошёл бы).
// create: true — прежний запрос «войти или создать», его ещё шлют страницы, открытые до обновления
import { route, json, readJson, clientIp, HttpError } from './_lib/http.js';
import { sql } from './_lib/db.js';
import { cleanNick, nickKey, cleanPassword, hashPassword, verifyPassword, startSession, hit, counts, forget, tooMany, sweep } from './_lib/auth.js';
import { parsePlaces } from './_lib/places.js';

export default route(['POST'], async request => {
  const body = await readJson(request, 4000);
  const nick = cleanNick(body.nick);
  if (!nick) throw new HttpError(400, 'bad_nick');
  const pass = cleanPassword(body.password, nick);
  if (!pass) throw new HttpError(400, 'bad_password');

  const key = nickKey(nick), ip = clientIp(request);
  const failIp = `fail:${key}:${ip}`, failNick = `fail:${key}`;
  if ((await hit('ip:' + ip, 600)) > 60) throw tooMany();
  const spent = await counts([failIp, failNick]);
  if ((spent[failIp] || 0) >= 8 || (spent[failNick] || 0) >= 40) throw tooMany();
  await sweep();

  const found = (await sql('select id, nick, pass_hash, places, rev from users where nick_key = $1', [key])).rows[0];

  if (found) {
    if (body.register === true) throw new HttpError(409, 'taken');
    if (!(await verifyPassword(pass, found.pass_hash))) {
      await hit(failIp, 900);
      await hit(failNick, 3600);
      throw new HttpError(401, 'wrong');
    }
    if (spent[failIp] || spent[failNick]) await forget([failIp, failNick]);
    const cookie = await startSession(found.id, request);
    return json({ ok: true, created: false, user: { nick: found.nick }, places: parsePlaces(found.places), rev: +found.rev }, 200, [cookie]);
  }

  if (body.create !== true && body.register !== true) throw new HttpError(404, 'no_user');
  if ((await hit('new:' + ip, 3600)) > 5) throw tooMany();
  const now = new Date().toISOString();
  let id;
  try {
    const made = await sql(
      'insert into users (nick, nick_key, pass_hash, places, rev, n_cities, n_countries, created_at, updated_at, last_seen) values ($1, $2, $3, $4, 0, 0, 0, $5, $5, $5) returning id',
      [nick, key, await hashPassword(pass), '[]', now]);
    id = made.rows[0].id;
  } catch (err) {
    if (err && err.code === '23505') throw new HttpError(409, 'taken');   // ник заняли за эти секунды
    throw err;
  }
  const cookie = await startSession(id, request);
  return json({ ok: true, created: true, user: { nick }, places: [], rev: 0 }, 200, [cookie]);
});
