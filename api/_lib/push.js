// Уведомления Web Push без пакетов: шифрование для устройства (RFC 8291, aes128gcm) и подпись сервера VAPID (RFC 8292).
// Текст видит только само устройство: Apple, Google и Mozilla передают его зашифрованным.
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';
import { sql } from './db.js';

const b64 = buf => Buffer.from(buf).toString('base64url');
const un64 = s => Buffer.from(s, 'base64url');
const SITE = 'https://' + (process.env.VERCEL_PROJECT_PRODUCTION_URL || 'moy-globus.vercel.app');

// Адрес присылает браузер, а стучится по нему наш сервер, поэтому годятся только настоящие службы уведомлений
const HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
export function goodEndpoint(raw) {
  if (typeof raw !== 'string' || raw.length > 1000) return false;
  const test = process.env.GLOBUS_PUSH_TEST;                 // только для проверок у себя на компьютере
  if (test && raw.startsWith(test)) return true;
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.test(u.hostname); } catch { return false; }
}
export const goodKeys = (p256dh, auth) => typeof p256dh === 'string' && typeof auth === 'string' && /^[\w-]{80,100}=*$/.test(p256dh) && /^[\w-]{20,30}=*$/.test(auth)
  && un64(p256dh).length === 65 && un64(p256dh)[0] === 4 && un64(auth).length === 16;

/* ---------- ключ сервера: создаётся сам при первом обращении и лежит в базе ---------- */
let cached = null;
export async function vapid() {
  if (cached) return cached;
  const read = async () => (await sql("select value from app_keys where name = 'vapid'")).rows[0];
  let row = await read();
  if (!row) {
    const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    await sql("insert into app_keys (name, value) values ('vapid', $1) on conflict do nothing", [JSON.stringify(jwk)]);
    row = await read();                                      // если два запроса успели одновременно, у обоих будет один ключ
  }
  const jwk = JSON.parse(row.value);
  return cached = { key: createPrivateKey({ key: jwk, format: 'jwk' }), pub: b64(Buffer.concat([Buffer.from([4]), un64(jwk.x), un64(jwk.y)])) };
}
function signature(endpoint, v) {
  const head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SITE }));
  const sig = sign('sha256', Buffer.from(head + '.' + body), { key: v.key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64(sig)}, k=${v.pub}`;
}

// salt и secret задаются только в проверке по примеру из RFC
export function encrypt(text, p256dh, auth, { salt = randomBytes(16), secret = null } = {}) {
  const me = createECDH('prime256v1');
  if (secret) me.setPrivateKey(secret); else me.generateKeys();
  const mine = me.getPublicKey(), theirs = un64(p256dh);
  const ikm = Buffer.from(hkdfSync('sha256', me.computeSecret(theirs), un64(auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = createCipheriv('aes-128-gcm', key, nonce);
  const data = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, data]);
}

// Разослать на все устройства человека. Ошибки не мешают самому сообщению: оно уже сохранено.
export async function notify(userId, payload) {
  try {
    const { rows } = await sql(
      'select p.id as id, p.endpoint as endpoint, p.p256dh as p256dh, p.auth as auth from push_subs p join sessions s on s.id = p.session_id where p.user_id = $1 and s.expires_at > $2',
      [userId, new Date().toISOString()]);
    if (!rows.length) return;
    const v = await vapid();
    const unread = +(await sql('select count(*) as n from messages where to_id = $1 and not seen', [userId])).rows[0].n;
    const text = JSON.stringify({ ...payload, unread });
    await Promise.all(rows.map(async r => {
      try {
        const res = await fetch(r.endpoint, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000), body: encrypt(text, r.p256dh, r.auth),
          headers: { Authorization: signature(r.endpoint, v), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
        });
        if (res.status === 404 || res.status === 410) await sql('delete from push_subs where id = $1', [r.id]);   // приложение удалили или уведомления выключили
        else if (!res.ok) console.error('push:', new URL(r.endpoint).hostname, res.status, (await res.text()).slice(0, 200));
      } catch (err) { console.error('push:', err && err.name); }
    }));
  } catch (err) { console.error('push:', err && err.name, err && err.code); }
}
