// GET /api/me — кто вошёл и его места; DELETE /api/me { password } — удалить глобус насовсем
import { route, json, readJson, HttpError } from './_lib/http.js';
import { sql } from './_lib/db.js';
import { currentUser, clearCookie, verifyPassword, hit, counts, forget, tooMany } from './_lib/auth.js';
import { parsePlaces } from './_lib/places.js';

export default route(['GET', 'DELETE'], async request => {
  const user = await currentUser(request, { touch: request.method === 'GET' });
  if (!user) return json({ error: 'auth' }, 401, [clearCookie(request)]);

  if (request.method === 'GET') return json({ user: { nick: user.nick }, places: parsePlaces(user.places), rev: user.rev });

  const body = await readJson(request, 2000);
  const pass = typeof body.password === 'string' ? body.password.normalize('NFKC') : '';
  const lock = 'del:' + user.id;
  if (((await counts([lock]))[lock] || 0) >= 5) throw tooMany();
  const row = (await sql('select pass_hash from users where id = $1', [user.id])).rows[0];
  if (!row || !pass || !(await verifyPassword(pass, row.pass_hash))) {
    await hit(lock, 3600);
    throw new HttpError(401, 'wrong');
  }
  await sql('delete from users where id = $1', [user.id]);   // входы и друзья удаляются вместе с ним
  await forget([lock]);
  return json({ ok: true }, 200, [clearCookie(request)]);
});
