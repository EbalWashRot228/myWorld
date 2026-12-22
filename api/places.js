// PUT /api/places { places, rev } — сохранить весь список. Если с другого устройства уже сохранили новее, ответ 409 с их версией.
import { route, json, readJson, HttpError } from './_lib/http.js';
import { sql } from './_lib/db.js';
import { currentUser, clearCookie } from './_lib/auth.js';
import { cleanPlaces, tally, parsePlaces } from './_lib/places.js';

export default route(['PUT'], async request => {
  const user = await currentUser(request);
  if (!user) return json({ error: 'auth' }, 401, [clearCookie(request)]);

  const body = await readJson(request, 600000);
  const list = cleanPlaces(body.places);
  if (!list) throw new HttpError(400, 'bad_places');
  const text = JSON.stringify(list);
  if (text.length > 500000) throw new HttpError(413, 'too_big');
  const rev = Number.isInteger(body.rev) && body.rev >= 0 && body.rev < 2 ** 31 ? body.rev : -1;
  const n = tally(list);

  const done = await sql(
    'update users set places = $1, rev = rev + 1, n_cities = $2, n_countries = $3, updated_at = $4 where id = $5 and rev = $6 returning rev',
    [text, n.cities, n.countries, new Date().toISOString(), user.id, rev]);
  if (done.rows.length) return json({ ok: true, rev: +done.rows[0].rev });

  const now = (await sql('select places, rev from users where id = $1', [user.id])).rows[0];
  return json({ error: 'conflict', places: parsePlaces(now.places), rev: +now.rev }, 409);
});
