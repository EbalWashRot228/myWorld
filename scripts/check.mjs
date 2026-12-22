// Checks the built site in dist/: titles, descriptions, canonical links, headings, structured data, internal links, sitemaps.
// Run after the build: node scripts/check.mjs   (exit code 1 when something is wrong)
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { siteUrl } from './lib/config.mjs';

const dist = join(fileURLToPath(new URL('..', import.meta.url)), 'dist');
const site = siteUrl();
const errors = [], warns = [];
const NOINDEX = new Set(['/404.html', '/offline/']);   // pages that are meant to stay out of search results and the sitemap
const err = (page, msg) => errors.push(`${page}: ${msg}`), warn = (page, msg) => warns.push(`${page}: ${msg}`);

const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? (n === 's' && d.endsWith('app') ? 0 : walk(p)) : files.push(p); } })(dist);
const rel = f => '/' + relative(dist, f).split(sep).join('/');
const htmlFiles = files.filter(f => f.endsWith('.html'));
const urlOf = f => { const r = rel(f); return r === '/404.html' ? null : r.replace(/index\.html$/, ''); };
const exists = p => {
  const clean = decodeURIComponent(p.split('#')[0].split('?')[0]);
  if (clean.endsWith('/')) return existsSync(join(dist, clean, 'index.html'));
  return existsSync(join(dist, clean)) && statSync(join(dist, clean)).isFile();
};
const unesc = s => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const INLINE = 'a|b|strong|em|i|span|code|small|abbr|time|sup|sub|mark|u|s|wbr';
const text = html => unesc(html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(new RegExp(`</?(?:${INLINE})(?:\\s[^>]*)?>`, 'g'), '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const titles = new Map(), descs = new Map(), idsByPage = new Map(), anchors = [];
let linkCount = 0, jsonld = 0, big = 0;
for (const f of htmlFiles) {
  const url = urlOf(f) || '/404.html', html = readFileSync(f, 'utf8'), isApp = url === '/app/';
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1];
  if (!title) { err(url, 'нет <title>'); continue; }
  const t = unesc(title);
  if (!isApp && t.length > 60) warn(url, `длинный title (${t.length}): ${t}`);
  if (t.length < 15) err(url, 'слишком короткий title');
  if (url !== '/404.html') { if (titles.has(t)) err(url, `повтор title с ${titles.get(t)}: ${t}`); titles.set(t, url); }
  const d = unesc((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
  if (!d) err(url, 'нет description'); else {
    if (d.length < 60 || d.length > 170) warn(url, `description ${d.length} символов`);
    if (url !== '/404.html') { if (descs.has(d)) err(url, `повтор description с ${descs.get(d)}`); descs.set(d, url); }
  }
  for (const bad of ['..', ' и др.', ' и др,', ',,', '  ', ' ,', ' .', 'undefined', 'NaN']) if ((d + ' ' + t).includes(bad)) err(url, `подозрительный текст в title/description «${bad}»: ${d}`);
  { const w = (d + ' ' + t).toLowerCase().match(/[а-яё]{4,}(?:, | )[а-яё]{4,}/g) || []; for (const pair of w) { const [x, y] = pair.split(/, | /); if (x === y) err(url, `слово повторяется подряд: ${pair}`); } }
  const canon = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
  if (url !== '/404.html' && canon !== site + url) err(url, `canonical ${canon} вместо ${site + url}`);
  if (!/<html lang="ru"/.test(html)) err(url, 'нет lang="ru"');
  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  if (!isApp && h1 !== 1) err(url, `H1 найдено ${h1}`);
  if (!isApp) { const lv = [...html.matchAll(/<h([1-6])[\s>]/g)].map(m => +m[1]); for (let i = 1; i < lv.length; i++) if (lv[i] > lv[i - 1] + 1) { err(url, `пропуск уровня заголовков: h${lv[i - 1]} → h${lv[i]}`); break; } }
  const robots = (html.match(/<meta name="robots" content="([^"]*)"/) || [])[1] || '';
  if (!NOINDEX.has(url) && /noindex/.test(robots)) err(url, 'страница закрыта от индекса');
  if (NOINDEX.has(url) && !/noindex/.test(robots)) err(url, 'служебная страница должна быть закрыта от индекса');
  if (html.length > 260000) { big++; warn(url, `тяжёлая страница: ${(html.length / 1024) | 0} КБ`); }
  const vis = text(html);
  for (const bad of ['undefined', 'NaN', '[object', '${', 'null км', ' ,', ' .', '..', '( ', ' )']) if (vis.includes(bad) && !(bad === '..' && /\.\.\./.test(vis) && !/[^.]\.\.[^.]/.test(vis))) err(url, `подозрительный текст «${bad}»: …${vis.slice(Math.max(0, vis.indexOf(bad) - 30), vis.indexOf(bad) + 30)}…`);
  // ids
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) err(url, `повтор id: ${[...new Set(dup)].join(', ')}`);
  idsByPage.set(url, new Set(ids));
  // images
  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\salt="[^"]+"/.test(m[0])) err(url, 'картинка без alt');
  // links
  for (const m of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
    let h = unesc(m[1]);
    if (!h || h.startsWith('#') && !h.slice(1)) continue;
    if (h.startsWith('http://') || h.startsWith('https://')) { if (h.startsWith(site + '/')) h = h.slice(site.length); else continue; }
    if (h.startsWith('mailto:') || h.startsWith('data:') || h.startsWith('//')) continue;
    if (h.startsWith('#')) { anchors.push([url, url, h.slice(1)]); continue; }
    if (!h.startsWith('/')) { err(url, `относительная ссылка ${h}`); continue; }
    linkCount++;
    const path = h.split('#')[0].split('?')[0];
    if (!exists(path)) err(url, `битая ссылка ${h}`);
    else if (!path.endsWith('/') && !/\.[a-z0-9]+$/i.test(path)) err(url, `ссылка без слэша ${h}`);
    if (h.includes('#') && path.endsWith('/')) anchors.push([url, path, h.split('#')[1]]);
  }
  // structured data
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  if (!blocks.length) err(url, 'нет JSON-LD');
  for (const b of blocks) {
    let j; try { j = JSON.parse(b); } catch (e) { err(url, 'JSON-LD не разбирается: ' + e.message); continue; }
    jsonld++;
    const nodes = j['@graph'] || [j];
    const types = nodes.map(n => [].concat(n['@type']).join('/'));
    for (const n of nodes) {
      if (n['@type'] === 'FAQPage') for (const q of n.mainEntity) { if (!vis.includes(q.name)) err(url, `вопрос из разметки FAQ не виден на странице: ${q.name}`); if (!q.acceptedAnswer.text) err(url, 'пустой ответ в FAQ'); else { const ans = text(q.acceptedAnswer.text).slice(0, 80); if (!vis.includes(ans)) err(url, `ответ из разметки FAQ не совпадает с текстом на странице: ${ans}`); } }
      if (n['@type'] === 'BreadcrumbList' && n.itemListElement.some(i => !i.item.startsWith(site))) err(url, 'в хлебных крошках чужой адрес');
    }
    if (url !== '/404.html' && !types.includes('WebSite')) err(url, 'в JSON-LD нет WebSite');
  }
}
for (const [from, page, id] of anchors) { const set = idsByPage.get(page); if (set && !set.has(id)) err(from, `нет якоря #${id} на ${page}`); }

// sitemaps and robots
const sm = f => existsSync(join(dist, f)) ? [...readFileSync(join(dist, f), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]) : [];
const mapUrls = [...sm('sitemap-pages.xml'), ...sm('sitemap-countries.xml'), ...sm('sitemap-cities.xml')];
for (const u of mapUrls) { if (!u.startsWith(site + '/')) err('sitemap', `чужой адрес ${u}`); else if (!exists(u.slice(site.length))) err('sitemap', `страницы нет: ${u}`); }
const inMap = new Set(mapUrls.map(u => u.slice(site.length)));
for (const f of htmlFiles) { const u = urlOf(f); if (u && !NOINDEX.has(u) && !inMap.has(u)) err(u, 'страницы нет в sitemap'); if (u && NOINDEX.has(u) && inMap.has(u)) err(u, 'служебная страница попала в sitemap'); }
if (new Set(mapUrls).size !== mapUrls.length) err('sitemap', 'повторяющиеся адреса');
const robots = existsSync(join(dist, 'robots.txt')) ? readFileSync(join(dist, 'robots.txt'), 'utf8') : '';
if (!/Sitemap: /.test(robots) && process.env.VERCEL_ENV !== 'preview') err('robots.txt', 'нет строки Sitemap');
if (!/GPTBot/.test(robots) && process.env.VERCEL_ENV !== 'preview') err('robots.txt', 'нет правил для ИИ-ботов');
for (const f of ['llms.txt', 'llms-full.txt']) {
  const t = existsSync(join(dist, f)) ? readFileSync(join(dist, f), 'utf8') : '';
  if (!t) { err(f, 'нет файла'); continue; }
  for (const m of t.matchAll(/\]\((https?:\/\/[^)]+)\)/g)) if (m[1].startsWith(site + '/') && !exists(m[1].slice(site.length))) err(f, `битая ссылка ${m[1]}`);
}
for (const f of ['manifest.webmanifest', 'favicon.svg', 'og-image.png', 'hero.webp', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'data/countries.json', 'data/capitals.csv', 'app/world.json', 'app/cities.json', 'app/index.html', '404.html']) if (!exists('/' + f)) err(f, 'нет файла в dist');
try { JSON.parse(readFileSync(join(dist, 'data/countries.json'), 'utf8')); JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8')); } catch (e) { err('json', e.message); }

// installable app: manifest, icons, service worker
{
  const png = f => { const b = readFileSync(join(dist, f)); return b.toString('latin1', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
  const man = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'));
  for (const k of ['id', 'name', 'short_name', 'start_url', 'scope', 'display', 'icons', 'theme_color', 'background_color']) if (!man[k]) err('manifest', `нет поля ${k}`);
  if (man.short_name && [...man.short_name].length > 12) warn('manifest', `short_name длиннее 12 знаков: ${man.short_name}`);
  if (!man.start_url.startsWith(man.scope)) err('manifest', 'start_url вне scope');
  if (!exists(man.start_url)) err('manifest', `нет страницы start_url ${man.start_url}`);
  const sizes = new Set();
  for (const i of man.icons || []) {
    if (!exists(i.src)) { err('manifest', `нет значка ${i.src}`); continue; }
    const dim = png(i.src.slice(1)), want = i.sizes.split('x').map(Number);
    if (!dim || dim[0] !== want[0] || dim[1] !== want[1]) err('manifest', `значок ${i.src}: размер ${dim} вместо ${i.sizes}`);
    sizes.add(`${i.sizes}/${i.purpose || 'any'}`);
  }
  for (const need of ['192x192/any', '512x512/any', '512x512/maskable']) if (!sizes.has(need)) err('manifest', `нет значка ${need}`);
  const touch = png('apple-touch-icon.png');
  if (!touch || touch[0] !== 180 || touch[1] !== 180) err('apple-touch-icon.png', `размер ${touch} вместо 180x180`);
  const sw = existsSync(join(dist, 'app/sw.js')) ? readFileSync(join(dist, 'app/sw.js'), 'utf8') : '';
  if (!sw) err('app/sw.js', 'нет файла');
  else {
    let cfg; try { cfg = JSON.parse(sw.split('\n', 1)[0].replace(/^self\.SW_CONFIG = /, '').replace(/;$/, '')); } catch { err('app/sw.js', 'не разобрался конфиг в первой строке'); }
    try { new vm.Script(sw, { filename: 'sw.js' }); } catch (e) { err('app/sw.js', 'синтаксис: ' + e.message); }
    if (cfg) {
      for (const f of [...cfg.precache, ...cfg.warm, '/offline/']) if (!exists(f)) err('app/sw.js', `в списке нет файла ${f}`);
      if (!cfg.libs.length || cfg.libs.some(u => !u.startsWith('https://cdn.jsdelivr.net/'))) err('app/sw.js', 'список сторонних скриптов пуст или неверен');
      if (!/^[0-9a-f]{10}$/.test(cfg.version) || !/^[0-9a-f]{10}$/.test(cfg.data)) err('app/sw.js', 'версии не посчитаны');
    }
  }
  const app = readFileSync(join(dist, 'app/index.html'), 'utf8');
  for (const [re, what] of [[/<link rel="manifest" href="\/manifest\.webmanifest">/, 'ссылка на manifest'], [/register\('\/app\/sw\.js'/, 'регистрация воркера'], [/rel="apple-touch-icon"/, 'apple-touch-icon'], [/name="apple-mobile-web-app-capable"/, 'apple-mobile-web-app-capable'], [/name="apple-mobile-web-app-status-bar-style" content="black"/, 'статус-бар iPhone'], [/name="theme-color"/, 'theme-color'], [/beforeinstallprompt/, 'кнопка «Установить»']]) if (!re.test(app)) err('/app/', `в странице нет: ${what}`);
  if (!/viewport-fit|width=device-width/.test(app)) err('/app/', 'нет viewport');
}

console.log(`страниц: ${htmlFiles.length}, внутренних ссылок проверено: ${linkCount}, блоков JSON-LD: ${jsonld}, в sitemap: ${mapUrls.length}, тяжёлых страниц: ${big}`);
const show = (name, list) => { if (list.length) { console.log(`\n${name} (${list.length}):`); list.slice(0, 25).forEach(l => console.log('  ' + l)); if (list.length > 25) console.log(`  … и ещё ${list.length - 25}`); } };
show('ОШИБКИ', errors); show('ПРЕДУПРЕЖДЕНИЯ', warns);
if (!errors.length) console.log('\nОшибок нет.');
process.exit(errors.length ? 1 : 0);
