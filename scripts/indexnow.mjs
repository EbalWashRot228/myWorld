// Tells Bing, Yandex and other IndexNow search engines about every page of the site (run after a deploy):
//   INDEXNOW_KEY=yourkey SITE_URL=https://example.com node scripts/indexnow.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const dist = join(fileURLToPath(new URL('..', import.meta.url)), 'dist');
const key = process.env.INDEXNOW_KEY, site = (process.env.SITE_URL || '').replace(/\/+$/, '');
if (!key || !site) { console.error('Нужны INDEXNOW_KEY и SITE_URL'); process.exit(1); }
const urls = [];
for (const f of ['sitemap-pages.xml', 'sitemap-countries.xml', 'sitemap-cities.xml']) urls.push(...[...readFileSync(join(dist, f), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]));
const host = new URL(site).host;
for (let i = 0; i < urls.length; i += 9000) {
  const res = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host, key, keyLocation: `${site}/${key}.txt`, urlList: urls.slice(i, i + 9000) }) });
  console.log('IndexNow:', res.status, res.statusText, urls.slice(i, i + 9000).length, 'адресов');
}
