// Макет базы Neon для проверок у себя на компьютере: тот же протокол POST /sql, внутри SQLite (node:sqlite).
// Запросы на настоящий Postgres не похожи только знаками $1 → ?1 и типами; сам SQL у нас переносимый.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA = `
create table users (
  id integer primary key autoincrement, nick text not null, nick_key text not null unique, pass_hash text not null,
  places text not null default '[]', rev integer not null default 0, n_cities integer not null default 0, n_countries integer not null default 0,
  discoverable integer not null default 1,
  created_at text not null, updated_at text not null, last_seen text not null);
create table sessions (
  id integer primary key autoincrement, user_id integer not null references users(id) on delete cascade,
  token_hash text not null unique, created_at text not null, expires_at text not null);
create index sessions_user on sessions(user_id);
create table rate_limits (key text primary key, hits integer not null, reset_at text not null);
create table friendships (
  user_id integer not null references users(id) on delete cascade, friend_id integer not null references users(id) on delete cascade,
  created_at text not null, shares integer not null default 0, primary key (user_id, friend_id));
create table messages (
  id integer primary key autoincrement, from_id integer not null references users(id) on delete cascade, to_id integer not null references users(id) on delete cascade,
  body text not null, at integer not null, seen integer not null default 0);
create table app_keys (name text primary key, value text not null);
create table push_subs (
  id integer primary key autoincrement, user_id integer not null references users(id) on delete cascade, session_id integer not null references sessions(id) on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null);
`;

export function startMock({ port = 0, log = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('pragma foreign_keys = on');
  db.exec(SCHEMA);
  const stats = { queries: 0, log: [], distinct: new Map() };
  const server = createServer((req, res) => {
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.method !== 'POST' || req.url !== '/sql') return send(404, { message: 'not found' });
    if (!req.headers['neon-connection-string']) return send(400, { message: 'no connection string' });
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      try {
        const { query, params = [] } = JSON.parse(raw);
        stats.queries++;
        stats.distinct.set(query.replace(/\s+/g, ' ').trim(), params);
        if (log) stats.log.push(query.replace(/\s+/g, ' ').slice(0, 120));
        for (const v of params) if (v !== null && typeof v !== 'string') return send(400, { message: 'параметры должны быть строками или null', code: 'MOCK' });
        const text = query.replace(/\$(\d+)/g, '?$1');
        const stmt = db.prepare(text);
        const cols = stmt.columns().map(c => ({ name: c.name }));
        let rows = [], rowCount = 0;
        if (cols.length) { rows = stmt.all(...params).map(r => Object.values(r).map(v => (v === null ? null : String(v)))); rowCount = rows.length; }
        else rowCount = Number(stmt.run(...params).changes);
        send(200, { command: text.trim().split(/\s+/)[0].toUpperCase(), rowCount, fields: cols, rows });
      } catch (err) {
        const unique = /UNIQUE constraint failed|PRIMARY KEY/.test(String(err.message));
        send(400, { message: String(err.message), code: unique ? '23505' : 'MOCK' });
      }
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}/sql`;
    resolve({ url, db, stats, close: () => new Promise(r => server.close(r)) });
  }));
}
