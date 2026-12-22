// Сайт целиком у себя на компьютере: готовая папка dist, функции из api/ и макет базы в одном процессе.
// node scripts/test/dev-server.mjs [порт]
import { createServer } from 'node:http';
import { existsSync, statSync, readFileSync, createReadStream } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startMock } from './mock-neon.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dist = join(root, 'dist');
const port = +(process.argv[2] || process.env.PORT || 4180);
const mock = await startMock({});
process.env.DATABASE_URL = 'postgres://test:test@db.example.test/globus';
process.env.GLOBUS_SQL_URL = mock.url;

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json' };
const handlers = new Map();
async function handler(name) {
  if (!handlers.has(name)) handlers.set(name, import(pathToFileURL(join(root, 'api', name + '.js')).href).then(m => m.default).catch(() => null));
  return handlers.get(name);
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  if (url.pathname.startsWith('/api/')) {
    // как на Vercel при trailingSlash: true: адрес без слэша сначала перенаправляется (308) на адрес со слэшем
    if (!url.pathname.endsWith('/') && !url.pathname.includes('.')) { res.writeHead(308, { Location: url.pathname + '/' + url.search }).end(); return; }
    const h = await handler(url.pathname.slice(5).replace(/\/$/, ''));
    if (!h || url.pathname.includes('_lib')) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found'); return; }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
    const r = await h.fetch(new Request(url, { method: req.method, headers: req.headers, body }));
    const headers = {};
    for (const [k, v] of r.headers) if (k !== 'set-cookie') headers[k] = v;
    headers['set-cookie'] = r.headers.getSetCookie();
    res.writeHead(r.status, headers).end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  const p = decodeURIComponent(url.pathname);
  let file = normalize(join(dist, p));
  if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!p.endsWith('/')) { res.writeHead(308, { Location: p + '/' }).end(); return; }
    file = join(file, 'index.html');
  }
  if (!existsSync(file)) { res.writeHead(404, { 'Content-Type': types['.html'] }).end(existsSync(join(dist, '404.html')) ? readFileSync(join(dist, '404.html')) : 'not found'); return; }
  res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(res);
}).listen(port, () => console.log('http://localhost:' + port));
