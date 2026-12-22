// Ник, пароль, сессии и лимиты попыток.
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { sql } from './db.js';
import { HttpError } from './http.js';

/* ---------- ник ---------- */
export function cleanNick(raw) {
  if (typeof raw !== 'string') return null;
  const nick = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const len = [...nick].length;
  if (len < 2 || len > 20) return null;
  if (/[\p{C}<>&"'`\\/]/u.test(nick) || !/[\p{L}\p{N}]/u.test(nick)) return null;
  return nick;
}
export const nickKey = nick => nick.toLowerCase().replace(/ё/g, 'е');

export function cleanPassword(raw, nick) {
  if (typeof raw !== 'string' || raw.length < 6 || raw.length > 100) return null;
  const pass = raw.normalize('NFKC');
  if (nick && pass.toLowerCase() === nick.toLowerCase()) return null;
  return pass;
}

/* ---------- пароль: scrypt с солью (формат OWASP: N=2^17, r=8, p=1) ---------- */
const LOG_N = 17, R = 8, P = 1, LEN = 32;
const derive = (pass, salt, logN, r, p) => new Promise((resolve, reject) => {
  scrypt(pass, salt, LEN, { N: 2 ** logN, r, p, maxmem: 2 ** logN * r * 128 * 2 }, (err, key) => (err ? reject(err) : resolve(key)));
});
export async function hashPassword(pass) {
  const salt = randomBytes(16);
  const key = await derive(pass, salt, LOG_N, R, P);
  return ['scrypt', LOG_N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}
export async function verifyPassword(pass, stored) {
  const [kind, logN, r, p, salt, hash] = String(stored).split('$');
  if (kind !== 'scrypt' || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = await derive(pass, Buffer.from(salt, 'base64url'), +logN, +r, +p);
  return got.length === want.length && timingSafeEqual(got, want);
}

/* ---------- сессии: в cookie случайный ключ, в базе только его sha256 ---------- */
const COOKIE = 'gsid', DAYS = 60, MAX_SESSIONS = 10, DAY = 86400000;
const sha = s => createHash('sha256').update(s).digest('hex');
const iso = ms => new Date(ms).toISOString();
const isHttps = request => (request.headers.get('x-forwarded-proto') || new URL(request.url).protocol.replace(':', '')) === 'https';

export const cookieOf = (token, request, maxAge = DAYS * 86400) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(request) ? '; Secure' : ''}`;
export const clearCookie = request => cookieOf('', request, 0);

function tokenOf(request) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return '';
}

export async function startSession(userId, request) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  await sql('insert into sessions (user_id, token_hash, created_at, expires_at) values ($1, $2, $3, $4)', [userId, sha(token), iso(now), iso(now + DAYS * DAY)]);
  // у одного человека не больше десяти входов: самые старые закрываются
  await sql(`delete from sessions where user_id = $1 and id not in (select id from sessions where user_id = $1 order by id desc limit ${MAX_SESSIONS})`, [userId]);
  return cookieOf(token, request);
}

export async function endSession(request) {
  const token = tokenOf(request);
  if (token) await sql('delete from sessions where token_hash = $1', [sha(token)]);
}

// кто сейчас вошёл: { id, nick, places (текст JSON), rev } или null; light — без мест, для частых запросов
export async function currentUser(request, { touch = false, light = false } = {}) {
  const token = tokenOf(request);
  if (!token || token.length > 100) return null;
  const now = Date.now();
  const { rows } = await sql(
    `select s.id as sid, u.id as uid, u.nick as nick, ${light ? "''" : 'u.places'} as places, u.rev as rev from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > $2`,
    [sha(token), iso(now)]);
  const row = rows[0];
  if (!row) return null;
  if (touch) {
    // раз в день продлеваем вход и отмечаем, когда человек был в последний раз
    await sql('update sessions set expires_at = $2 where id = $1 and expires_at < $3', [row.sid, iso(now + DAYS * DAY), iso(now + (DAYS - 1) * DAY)]);
    await sql('update users set last_seen = $2 where id = $1 and last_seen < $3', [row.uid, iso(now), iso(now - DAY)]);
  }
  return { id: row.uid, sid: row.sid, nick: row.nick, places: row.places, rev: +row.rev };
}

/* ---------- лимиты попыток: счётчики в базе, у каждого своё окно в секундах ---------- */
export async function hit(key, seconds) {
  const now = Date.now();
  const { rows } = await sql(
    'insert into rate_limits (key, hits, reset_at) values ($1, 1, $2) on conflict (key) do update set hits = case when rate_limits.reset_at <= $3 then 1 else rate_limits.hits + 1 end, reset_at = case when rate_limits.reset_at <= $3 then $2 else rate_limits.reset_at end returning hits',
    [key, iso(now + seconds * 1000), iso(now)]);
  return +rows[0].hits;
}
// сколько ударов сейчас насчитано по каждому из ключей
export async function counts(keys) {
  const marks = keys.map((_, i) => '$' + (i + 2)).join(', ');
  const { rows } = await sql(`select key, hits from rate_limits where reset_at > $1 and key in (${marks})`, [iso(Date.now()), ...keys]);
  return Object.fromEntries(rows.map(r => [r.key, +r.hits]));
}
export const forget = keys => sql(`delete from rate_limits where key in (${keys.map((_, i) => '$' + (i + 1)).join(', ')})`, keys);
export const tooMany = () => new HttpError(429, 'too_many');

// время от времени убираем просроченное
export async function sweep() {
  if (Math.random() > 0.03) return;
  const now = iso(Date.now());
  await sql('delete from sessions where expires_at < $1', [now]);
  await sql('delete from rate_limits where reset_at < $1', [now]);
}
