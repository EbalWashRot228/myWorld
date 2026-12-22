// Друзья: заявки, список, рейтинг и глобус друга. Места видны только другу, которого человек подтвердил сам.
//   GET    /api/friends             — я, друзья с числом городов и стран, входящие заявки
//   GET    /api/friends?q=ма        — поиск по началу ника (от 2 знаков, до 8 человек)
//   GET    /api/friends?globe=Маша  — места друга, если дружбу подтвердили оба
//   POST   /api/friends {nick}      — отправить заявку или принять встречную
//   DELETE /api/friends {nick}      — убрать из друзей или отклонить заявку (связь рвётся с обеих сторон)
//   PUT    /api/friends {visible}   — показывать ли меня в поиске, а друзьям — мои числа и глобус
import { route, json, readJson, HttpError } from './_lib/http.js';
import { sql } from './_lib/db.js';
import { currentUser, clearCookie, cleanNick, nickKey, hit, tooMany } from './_lib/auth.js';
import { peerOf, stateOf } from './_lib/friends.js';
import { parsePlaces } from './_lib/places.js';

const MAX_FRIENDS = 200, MAX_FOUND = 8;
const likeEscape = s => s.replace(/[\\%_]/g, '\\$&');

export default route(['GET', 'POST', 'DELETE', 'PUT'], async request => {
  const user = await currentUser(request, { light: true });
  if (!user) return json({ error: 'auth' }, 401, [clearCookie(request)]);

  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    if (params.has('globe')) return globe(user, params.get('globe'));
    return params.has('q') ? find(user, params.get('q')) : list(user);
  }

  const body = await readJson(request, 2000);
  if (request.method === 'PUT') {
    if (typeof body.visible !== 'boolean') throw new HttpError(400, 'bad_visible');
    await sql('update users set discoverable = $2 where id = $1', [user.id, body.visible ? '1' : '0']);
    return json({ ok: true, visible: body.visible });
  }

  if (request.method === 'POST') {
    const peer = await peerOf(user, body.nick);
    if (await hit('fadd:' + user.id, 3600) > 100) throw tooMany();
    // нет такого ника или человек скрыл себя: ответ один и тот же. Тому, кто сам прислал заявку, ответить можно всегда
    if (!peer || (!peer.visible && peer.state === 'none')) throw new HttpError(404, 'no_friend');
    if (String(peer.id) === String(user.id)) throw new HttpError(400, 'self');
    const have = +(await sql('select count(*) as n from friendships where user_id = $1 and friend_id <> $2', [user.id, peer.id])).rows[0].n;
    if (have >= MAX_FRIENDS) throw new HttpError(409, 'limit');
    await sql(
      'insert into friendships (user_id, friend_id, created_at, shares) values ($1, $2, $3, true) on conflict (user_id, friend_id) do update set shares = true',
      [user.id, peer.id, new Date().toISOString()]);
    return json({ ok: true, state: (await peerOf(user, peer.nick)).state });
  }

  // DELETE
  const nick = cleanNick(body.nick);
  if (!nick) throw new HttpError(400, 'bad_nick');
  await sql(
    `delete from friendships where (user_id = $1 and friend_id in (select id from users where nick_key = $2))
       or (friend_id = $1 and user_id in (select id from users where nick_key = $2))`, [user.id, nickKey(nick)]);
  return json({ ok: true });
});

async function list(user) {
  const me = (await sql('select n_cities, n_countries, cast(discoverable as integer) as visible from users where id = $1', [user.id])).rows[0];
  const { rows } = await sql(
    `select u.id as id, u.nick as nick, u.n_cities as cities, u.n_countries as countries, cast(u.discoverable as integer) as visible,
       coalesce(cast(a.shares as integer), -1) as mine, coalesce(cast(b.shares as integer), -1) as theirs
     from users u
       left join friendships a on a.user_id = $1 and a.friend_id = u.id
       left join friendships b on b.user_id = u.id and b.friend_id = $1
     where u.id in (select friend_id from friendships where user_id = $1 union select user_id from friendships where friend_id = $1 and shares)
     order by coalesce(a.created_at, b.created_at), u.id limit 500`, [user.id]);
  const unread = Object.fromEntries((await sql('select from_id, count(*) as n from messages where to_id = $1 and not seen group by from_id', [user.id])).rows.map(r => [r.from_id, +r.n]));
  const friends = [], requests = [];
  for (const r of rows) {
    const state = stateOf(+r.mine, +r.theirs);
    if (state === 'incoming') requests.push(r.nick);
    if (+r.mine < 0) continue;
    const f = { nick: r.nick, state, unread: state === 'open' ? unread[r.id] || 0 : 0 };
    // у скрывшего себя числа не отдаём
    if (+r.visible === 1) { f.cities = +r.cities; f.countries = +r.countries; } else f.hidden = true;
    friends.push(f);
  }
  return json({ me: { nick: user.nick, cities: +me.n_cities, countries: +me.n_countries, visible: +me.visible === 1 }, friends, requests });
}

async function globe(user, raw) {
  const peer = await peerOf(user, raw);
  if (!peer || peer.state !== 'open') throw new HttpError(403, 'closed');   // не говорим, есть ли такой ник
  if (!peer.visible) throw new HttpError(403, 'hidden');
  const row = (await sql('select places from users where id = $1', [peer.id])).rows[0];
  if (!row) throw new HttpError(403, 'closed');
  return json({ nick: peer.nick, places: parsePlaces(row.places) });
}

async function find(user, raw) {
  const nick = cleanNick(raw.slice(0, 40));
  if (!nick) return json({ found: [] });
  if (await hit('find:' + user.id, 600) > 120) throw tooMany();
  const key = nickKey(nick);
  const { rows } = await sql(
    `select u.nick as nick, coalesce(cast(a.shares as integer), -1) as mine, coalesce(cast(b.shares as integer), -1) as theirs
     from users u
       left join friendships a on a.user_id = $1 and a.friend_id = u.id
       left join friendships b on b.user_id = u.id and b.friend_id = $1
     where u.nick_key like $2 escape '\\' and u.id <> $1 and u.discoverable
     order by case when u.nick_key = $3 then 0 else 1 end, u.nick_key limit ${MAX_FOUND}`,
    [user.id, likeEscape(key) + '%', key]);
  return json({ found: rows.map(r => ({ nick: r.nick, friend: +r.mine === 1, state: stateOf(+r.mine, +r.theirs) })) });
}
