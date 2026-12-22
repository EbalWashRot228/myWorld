// Puts the globe app, its data and the pictures into dist/ and gives the app page the same search-engine head as every other page.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc, ldJson } from './util.mjs';
import { SITE_NAME, verification } from './config.mjs';
import { nodes, crumbNode } from './shell.mjs';

export const APP_TITLE = 'Мой глобус — 3D-глобус: отметить города и страны';
export const APP_DESCRIPTION = 'Откройте 3D-глобус и отметьте, где вы были: введите город — страна подставится сама. Вращайте Землю и приближайте до улиц. Бесплатно, без рекламы.';

export function patchApp(html, site) {
  const url = site + '/app/', img = site + '/og-image.png';
  const n = nodes(site);
  const graph = [n.org, n.web, n.app,
    { '@type': 'WebPage', '@id': url + '#page', url, name: APP_TITLE, description: APP_DESCRIPTION, inLanguage: 'ru', isPartOf: { '@id': site + '/#site' }, about: { '@id': site + '/#app' } },
    crumbNode(site, url, [{ name: 'Главная', path: '/' }, { name: 'Мой глобус', path: '/app/' }])];
  const ver = [verification.google && `<meta name="google-site-verification" content="${esc(verification.google)}">`, verification.yandex && `<meta name="yandex-verification" content="${esc(verification.yandex)}">`, verification.bing && `<meta name="msvalidate.01" content="${esc(verification.bing)}">`].filter(Boolean).join('\n');
  const head = `<title>${esc(APP_TITLE)}</title>
<meta name="description" content="${esc(APP_DESCRIPTION)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta name="theme-color" content="#04060c">
${ver}
<meta property="og:type" content="website"><meta property="og:site_name" content="${SITE_NAME}"><meta property="og:locale" content="ru_RU">
<meta property="og:title" content="${esc(APP_TITLE)}"><meta property="og:description" content="${esc(APP_DESCRIPTION)}">
<meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(APP_TITLE)}"><meta name="twitter:description" content="${esc(APP_DESCRIPTION)}"><meta name="twitter:image" content="${esc(img)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Мой глобус"><meta name="apple-mobile-web-app-status-bar-style" content="black">
<script>
(function () {
  // «Установить»: браузер присылает событие один раз, поэтому сохраняем его для кнопки внутри глобуса
  window.__bip = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); window.__bip = e; window.dispatchEvent(new Event('pwa')); });
  window.addEventListener('appinstalled', function () { window.__bip = null; window.dispatchEvent(new Event('pwa')); });
  if (!('serviceWorker' in navigator) || window.top !== window) return;
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).then(function () { return navigator.serviceWorker.ready; }).then(function (reg) {
      var c = navigator.connection;
      if (reg.active && !(c && c.saveData)) reg.active.postMessage({ type: 'warm-app' });
    }).catch(function () {});
  });
})();
</script>
<script type="application/ld+json">${ldJson({ '@context': 'https://schema.org', '@graph': graph })}</script>`;
  const noscript = `<noscript><div style="position:fixed;inset:0;overflow:auto;background:#04060c;color:#f5f5f7;padding:28px;font:16px/1.6 system-ui,sans-serif;z-index:99"><h1 style="margin:0 0 12px">${SITE_NAME}: интерактивный 3D-глобус</h1><p>Глобус работает на JavaScript, а в вашем браузере он выключен. Включите его или посмотрите справочник: <a style="color:#8fb8ff" href="/karta-mira/">карта мира со странами</a>, <a style="color:#8fb8ff" href="/strany/">все страны</a>, <a style="color:#8fb8ff" href="/stolicy-stran-mira/">столицы стран мира</a>, <a style="color:#8fb8ff" href="/skolko-stran-v-mire/">сколько стран в мире</a>, <a style="color:#8fb8ff" href="/">главная страница</a>.</p></div></noscript>`;
  let out = html.replace(/<meta name="claude:search"[^>]*>\s*/i, '').replace(/<title>[^<]*<\/title>/i, head);
  if (!/<title>/.test(out)) throw new Error('app page: no <title> to replace');
  const body = out.match(/<body[^>]*>/);
  if (!body) throw new Error('app page: no <body>');
  out = out.replace(body[0], body[0] + '\n' + noscript);
  return out;
}

export default function assemble(ctx) {
  const { root, dist, site } = ctx;
  const app = join(root, 'app'), pub = join(root, 'public');
  if (existsSync(pub)) cpSync(pub, dist, { recursive: true });
  mkdirSync(join(dist, 'app'), { recursive: true });
  for (const f of ['world.json', 'cities.json']) cpSync(join(app, f), join(dist, 'app', f));
  const s = join(app, 's');
  if (existsSync(s)) cpSync(s, join(dist, 'app', 's'), { recursive: true });
  const html = readFileSync(join(app, 'index.html'), 'utf8');
  writeFileSync(join(dist, 'app', 'index.html'), patchApp(html, site));
}
