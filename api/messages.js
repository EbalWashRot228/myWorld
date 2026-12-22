// Переписка двух друзей, подтвердивших дружбу.
//   GET  /api/messages                      — сколько непрочитанных и заявок (для значка)
//   GET  /api/messages?with=Маша            — последние 50 сообщений; &after=id — только новее, &before=id — предыдущие
//   POST /api/messages {with, text}         — отправить
// Открытая переписка помечает входящие прочитанными.
import { route, json, readJson, HttpError } from './_lib/http.js';
import { sql } from './_lib/db.js';
import { currentUser, clearCookie, hit, tooMany } from './_lib/auth.js';
import { peerOf } from './_lib/friends.js';
import { notify } from './_lib/push.js';

const PAGE = 50, MAX_TEXT = 1000;
const idOf = v => (/^\d{1,15}$/.test(v || '') ? v : null);
const shape = (r, user) => ({ id: +r.id, mine: String(r.from_id) === String(user.id), text: r.body, at: +r.at });

// управляющие и невидимые знаки направления убираем, переносы строк, эмодзи (ZWJ) оставляем
export function cleanText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

async function openPeer(user, nick) {
  const peer = await peerOf(user, nick);
  if (!peer || peer.state !== 'open') throw new HttpError(403, 'closed');
  return peer;
}

export default route(['GET', 'POST'], async request => {
  const user = await currentUser(request, { light: true });
  if (!user) return json({ error: 'auth' }, 401, [clearCookie(request)]);

  if (request.method === 'POST') {
    const body = await readJson(request, 12000);
    const text = cleanText(body.text);
    if (!text) throw new HttpError(400, 'empty');
    if ([...text].length > MAX_TEXT) throw new HttpError(400, 'long');
    const peer = await openPeer(user, body.with);
    if (await hit('msg:' + user.id, 60) > 30) throw tooMany();
    const { rows } = await sql('insert into messages (from_id, to_id, body, at) values ($1, $2, $3, $4) returning id, from_id, body, at', [user.id, peer.id, text, Date.now()]);
    const line = [...text.replace(/\s+/g, ' ')];
    await notify(peer.id, { from: user.nick, text: line.length > 160 ? line.slice(0, 159).join('') + '…' : line.join('') });
    return json({ ok: true, message: shape(rows[0], user) });
  }

  const params = new URL(request.url).searchParams;
  if (!params.has('with')) return badge(user);

  const peer = await openPeer(user, params.get('with'));
  const after = idOf(params.get('after')), before = idOf(params.get('before'));
  const pair = '((from_id = $1 and to_id = $2) or (from_id = $2 and to_id = $1))';
  const args = [user.id, peer.id];
  let rows;
  if (after) rows = (await sql(`select id, from_id, body, at from messages where ${pair} and id > $3 order by id limit ${PAGE}`, [...args, after])).rows;
  else if (before) rows = (await sql(`select id, from_id, body, at from messages where ${pair} and id < $3 order by id desc limit ${PAGE}`, [...args, before])).rows.reverse();
  else rows = (await sql(`select id, from_id, body, at from messages where ${pair} order by id desc limit ${PAGE}`, args)).rows.reverse();
  const messages = rows.map(r => shape(r, user));
  const last = messages.filter(m => !m.mine).at(-1);
  if (last && !before) await sql('update messages set seen = true where from_id = $1 and to_id = $2 and not seen and id <= $3', [peer.id, user.id, last.id]);
  const seen = (await sql('select max(id) as id from messages where from_id = $1 and to_id = $2 and seen', args)).rows[0];
  return json({ nick: peer.nick, messages, seen: +(seen && seen.id) || 0, more: !after && rows.length === PAGE });
});

async function badge(user) {
  // непрочитанное от тех, с кем дружба уже разорвана, не считаем: прочесть его нельзя
  const { rows } = await sql(
    `select (select count(*) from messages m where m.to_id = $1 and not m.seen
         and exists (select 1 from friendships a where a.user_id = $1 and a.friend_id = m.from_id and a.shares)
         and exists (select 1 from friendships b where b.user_id = m.from_id and b.friend_id = $1 and b.shares)) as unread,
       (select count(*) from friendships f where f.friend_id = $1 and f.shares
         and not exists (select 1 from friendships g where g.user_id = $1 and g.friend_id = f.user_id and g.shares)) as requests`, [user.id]);
  return json({ unread: +rows[0].unread, requests: +rows[0].requests });
}
