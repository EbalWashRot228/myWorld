// Дружба двух людей. У каждого своя строка в friendships; shares = «я открываю этому человеку свой глобус».
// Глобус и переписка доступны, только когда shares стоит у обоих.
import { sql } from './db.js';
import { cleanNick, nickKey } from './auth.js';
import { HttpError } from './http.js';

// mine / theirs: 1 — открыл, 0 — добавил раньше, когда глобусы ещё не показывались, -1 — не добавлял
export function stateOf(mine, theirs) {
  if (mine === 1 && theirs === 1) return 'open';
  if (theirs === 1) return 'incoming';
  if (mine === 1) return 'sent';
  return mine === 0 ? 'old' : 'none';
}

export async function peerOf(user, raw) {
  const nick = cleanNick(raw);
  if (!nick) throw new HttpError(400, 'bad_nick');
  const row = (await sql(
    `select u.id as id, u.nick as nick, cast(u.discoverable as integer) as visible,
       coalesce(cast(a.shares as integer), -1) as mine, coalesce(cast(b.shares as integer), -1) as theirs
     from users u
       left join friendships a on a.user_id = $1 and a.friend_id = u.id
       left join friendships b on b.user_id = u.id and b.friend_id = $1
     where u.nick_key = $2`, [user.id, nickKey(nick)])).rows[0];
  if (!row) return null;
  return { id: row.id, nick: row.nick, visible: +row.visible === 1, state: stateOf(+row.mine, +row.theirs) };
}
