// Мелочи для всех обработчиков: ответы JSON, чтение тела, проверка запроса, адрес клиента.
import { DbError } from './db.js';

export class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export function json(data, status = 200, cookies = [], extra = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
    ...extra,
  });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(data === null ? null : JSON.stringify(data), { status, headers });
}

// Подделку запроса с чужого сайта останавливают три вещи: cookie с SameSite=Lax, проверка Origin
// и обязательный заголовок X-Globe (его чужой сайт не может поставить без разрешения от нас).
function guard(request) {
  const origin = request.headers.get('origin');
  if (origin) {
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || new URL(request.url).host;
    let same = false;
    try { same = new URL(origin).host === host; } catch { /* битый Origin */ }
    if (!same) throw new HttpError(403, 'origin');
  }
  if (request.headers.get('x-globe') !== '1') throw new HttpError(403, 'header');
}

export async function readJson(request, max = 600000) {
  if (!(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) throw new HttpError(415, 'content_type');
  if ((+request.headers.get('content-length') || 0) > max) throw new HttpError(413, 'too_big');
  const text = await request.text();
  if (text.length > max) throw new HttpError(413, 'too_big');
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw 0;
    return data;
  } catch { throw new HttpError(400, 'bad_json'); }
}

export function clientIp(request) {
  const h = request.headers;
  return (h.get('x-vercel-forwarded-for') || h.get('x-forwarded-for') || h.get('x-real-ip') || 'unknown').split(',')[0].trim().slice(0, 64);
}

// route(['POST'], async request => Response) -> { fetch } в формате функций Vercel
export function route(methods, handler) {
  return {
    async fetch(request) {
      try {
        if (!methods.includes(request.method)) throw new HttpError(405, 'method');
        if (request.method !== 'GET' && request.method !== 'HEAD') guard(request);
        return await handler(request);
      } catch (err) {
        if (err instanceof HttpError) return json({ error: err.code }, err.status, [], err.status === 405 ? { Allow: methods.join(', ') } : {});
        console.error('api error:', err && err.name, err && err.code, err && err.message);
        return json({ error: err instanceof DbError ? 'db' : 'server' }, err instanceof DbError ? 503 : 500);
      }
    },
  };
}
