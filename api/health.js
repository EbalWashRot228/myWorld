// GET /api/health — жива ли база; для проверки после выкладки. Данных людей не показывает.
import { route, json } from './_lib/http.js';
import { sql } from './_lib/db.js';

export default route(['GET'], async () => {
  await sql('select id from users limit 1');
  return json({ ok: true, db: true, region: process.env.VERCEL_REGION || 'local' });
});
