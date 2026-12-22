// Запросы к базе Neon (Postgres) по HTTP: обычный fetch, без пакетов. Так же устроен и их драйвер @neondatabase/serverless.
// Строка подключения лежит только в секретной переменной DATABASE_URL на Vercel.
export class DbError extends Error {
  constructor(message, code) { super(message); this.name = 'DbError'; this.code = code || ''; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// sql('select * from users where id = $1', [5]) -> { rows: [{...}], rowCount }
export async function sql(text, params = []) {
  const conn = process.env.DATABASE_URL;
  if (!conn) throw new DbError('DATABASE_URL не задан', 'NO_DB');
  // GLOBUS_SQL_URL нужен только для проверки на макете базы на своём компьютере
  const endpoint = process.env.GLOBUS_SQL_URL || `https://${new URL(conn).hostname}/sql`;
  const body = JSON.stringify({ query: text, params: params.map(v => (v === null || v === undefined ? null : String(v))) });
  const readOnly = /^\s*select\b/i.test(text);   // чтение можно безопасно повторить, запись нет
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': conn, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true' },
        body,
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      if (readOnly && attempt === 0) { await sleep(300); continue; }
      throw new DbError('нет связи с базой (' + (err && err.name) + ')', 'NETWORK');
    }
    const raw = await res.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { /* не JSON */ }
    if (!res.ok) {
      if (readOnly && attempt === 0 && res.status >= 500) { await sleep(300); continue; }
      throw new DbError((data && data.message) || 'ответ базы ' + res.status, (data && data.code) || 'HTTP' + res.status);
    }
    if (!data) throw new DbError('непонятный ответ базы', 'BAD_RESPONSE');
    const names = (data.fields || []).map(f => f.name);
    const rows = (data.rows || []).map(r => (Array.isArray(r) ? Object.fromEntries(names.map((n, i) => [n, r[i]])) : r));
    return { rows, rowCount: typeof data.rowCount === 'number' ? data.rowCount : rows.length };
  }
}
