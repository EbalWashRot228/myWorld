// POST /api/logout — закрыть этот вход
import { route, json } from './_lib/http.js';
import { endSession, clearCookie } from './_lib/auth.js';

export default route(['POST'], async request => {
  await endSession(request);
  return json({ ok: true }, 200, [clearCookie(request)]);
});
