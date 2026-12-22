// Друзья и рейтинг. Видно только число городов и стран, сами места не отдаются никому, кроме хозяина.
//   GET    /api/friends          — я и мои друзья с числом городов и стран
//   GET    /api/friends?q=ма     — поиск по началу ника (от 2 знаков, до 8 человек)
//   POST   /api/friends {nick}   — добавить друга по нику
//   DELETE /api/friends {nick}   — убрать из друзей
//   PUT    /api/friends {visible} — показывать ли меня в поиске и в рейтингах друзей
import { route, json, readJson, HttpError } from './_lib/http.js';
import { sql } from './_lib/db.js';
import { currentUser, clearCookie, cleanNick, nickKey, hit, tooMany } from './_lib/auth.js';

const MAX_FRIENDS = 200, MAX_FOUND = 8;
const likeEscape = s => s.replace(/[\\%_]/g, '\\$&');

export default route(['GET', 'POST', 'DELETE', 'PUT'], async request => {
  const user = await currentUser(request);
  if (!user) return json({ error: 'auth' }, 401, [clearCookie(request)]);

  if (request.method === 'GET') {
    const q = new URL(request.url).searchParams.get('q');
    return q === null ? list(user) : find(user, q);
  }

  const body = await readJson(request, 2000);
  if (request.method === 'PUT') {
    if (typeof body.visible !== 'boolean') throw new HttpError(400, 'bad_visible');
    await sql('update users set discoverable = $2 where id = $1', [user.id, body.visible ? '1' : '0']);
    return json({ ok: true, visible: body.visible });
  }

  const nick = cleanNick(body.nick);
  if (!nick) throw new HttpError(400, 'bad_nick');
  const key = nickKey(nick);

  if (request.method === 'POST') {
    if (await hit('fadd:' + user.id, 3600) > 100) throw tooMany();
    const target = (await sql('select id from users where nick_key = $1 and discoverable', [key])).rows[0];
    if (!target) throw new HttpError(404, 'no_friend');          // нет такого ника или человек скрыл себя: ответ один и тот же
    if (String(target.id) === String(user.id)) throw new HttpError(400, 'self');
    const have = +(await sql('select count(*) as n from friendships where user_id = $1', [user.id])).rows[0].n;
    if (have >= MAX_FRIENDS) throw new HttpError(409, 'limit');
    await sql('insert into friendships (user_id, friend_id, created_at) values ($1, $2, $3) on conflict do nothing', [user.id, target.id, new Date().toISOString()]);
    return json({ ok: true });
  }

  // DELETE
  await sql('delete from friendships where user_id = $1 and friend_id in (select id from users where nick_key = $2)', [user.id, key]);
  return json({ ok: true });
});

async function list(user) {
  const me = (await sql('select n_cities, n_countries, cast(discoverable as integer) as visible from users where id = $1', [user.id])).rows[0];
  const { rows } = await sql(
    `select u.nick as nick, u.n_cities as cities, u.n_countries as countries, cast(u.discoverable as integer) as visible
     from friendships f join users u on u.id = f.friend_id where f.user_id = $1 order by f.created_at, u.id`, [user.id]);
  return json({
    me: { nick: user.nick, cities: +me.n_cities, countries: +me.n_countries, visible: Number(me.visible) === 1 },
    // у скрывшего себя числа не отдаём
    friends: rows.map(r => (Number(r.visible) === 1 ? { nick: r.nick, cities: +r.cities, countries: +r.countries } : { nick: r.nick, hidden: true })),
  });
}

async function find(user, raw) {
  const nick = cleanNick(raw.slice(0, 40));
  if (!nick) return json({ found: [] });
  if (await hit('find:' + user.id, 600) > 120) throw tooMany();
  const key = nickKey(nick);
  const { rows } = await sql(
    `select u.nick as nick, case when f.friend_id is null then 0 else 1 end as friend
     from users u left join friendships f on f.friend_id = u.id and f.user_id = $1
     where u.nick_key like $2 escape '\\' and u.id <> $1 and u.discoverable
     order by case when u.nick_key = $3 then 0 else 1 end, u.nick_key limit ${MAX_FOUND}`,
    [user.id, likeEscape(key) + '%', key]);
  return json({ found: rows.map(r => ({ nick: r.nick, friend: Number(r.friend) === 1 })) });
}
