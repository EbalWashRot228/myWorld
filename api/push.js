// Уведомления о сообщениях на это устройство.
//   GET    /api/push                              — открытый ключ сервера, с ним браузер оформляет подписку
//   POST   /api/push {endpoint, keys:{p256dh, auth}} — включить; подписка живёт, пока жив этот вход
//   DELETE /api/push {endpoint}                   — выключить
import { route, json, readJson, HttpError } from './_lib/http.js';
import { sql } from './_lib/db.js';
import { currentUser, clearCookie, hit, tooMany } from './_lib/auth.js';
import { goodEndpoint, goodKeys, vapid } from './_lib/push.js';

export default route(['GET', 'POST', 'DELETE'], async request => {
  const user = await currentUser(request, { light: true });
  if (!user) return json({ error: 'auth' }, 401, [clearCookie(request)]);
  if (request.method === 'GET') return json({ key: (await vapid()).pub });

  const body = await readJson(request, 4000);
  if (request.method === 'DELETE') {
    await sql('delete from push_subs where user_id = $1 and (endpoint = $2 or session_id = $3)', [user.id, String(body.endpoint || ''), user.sid]);
    return json({ ok: true });
  }
  const k = body.keys || {};
  if (!goodEndpoint(body.endpoint) || !goodKeys(k.p256dh, k.auth)) throw new HttpError(400, 'bad_subscription');
  if (await hit('push:' + user.id, 3600) > 60) throw tooMany();
  // один вход — одно устройство: если браузер сменил адрес, прежний больше не нужен
  await sql('delete from push_subs where session_id = $1 and endpoint <> $2', [user.sid, body.endpoint]);
  // одно устройство — один получатель: тот, кто вошёл на нём последним
  await sql(
    `insert into push_subs (user_id, session_id, endpoint, p256dh, auth) values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update set user_id = excluded.user_id, session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [user.id, user.sid, body.endpoint, k.p256dh, k.auth]);
  return json({ ok: true });
});
