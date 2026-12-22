// Собирает service worker и считает версии: dist/app/sw.js = конфиг + scripts/sw/sw.js.
// Версии нужны, чтобы после выкладки браузер сам обновил воркер и стёр старые копии.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const sha = parts => { const h = createHash('sha256'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 10); };

export default function buildServiceWorker(ctx) {
  const { root, dist } = ctx;
  const source = readFileSync(join(root, 'scripts/sw/sw.js'), 'utf8');
  const precache = ['/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png'];
  const warm = ['/app/world.json', '/app/cities.json', '/app/s/index.json'];
  // сторонние скрипты берём прямо из страницы глобуса, чтобы список не расходился с ней
  const appHtml = readFileSync(join(root, 'app/index.html'), 'utf8');
  const libs = [...new Set([...appHtml.matchAll(/https:\/\/cdn\.jsdelivr\.net\/[^"'`\s)]+/g)].map(m => m[0]))];
  for (const f of [...precache, ...warm, '/offline/']) {
    const p = f.endsWith('/') ? join(dist, f, 'index.html') : join(dist, f);
    if (!existsSync(p)) throw new Error('service worker: нет файла ' + f);
  }
  const version = sha([source, ...precache.map(f => readFileSync(join(dist, f))), readFileSync(join(dist, 'offline/index.html')), readFileSync(join(dist, 'app/index.html'))]);
  const data = sha(warm.map(f => readFileSync(join(dist, f))));
  const config = { version, data, precache, warm, libs };
  writeFileSync(join(dist, 'app/sw.js'), `self.SW_CONFIG = ${JSON.stringify(config)};\n${source}`);
  return config;
}
