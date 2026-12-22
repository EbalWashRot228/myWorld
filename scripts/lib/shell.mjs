// The frame around every page: head, header, footer, breadcrumbs and the structured data helpers.
import { esc, ldJson } from './util.mjs';
import { SITE_NAME, CONTENT_DATE, EMAIL, verification } from './config.mjs';

const CSS = `
:root{--bg:#0a0c11;--bg2:#10141c;--card:#141922;--line:#232b3a;--text:#e8ebf2;--mute:#9ba6b9;--acc:#ffcf6a;--acc2:#ffb020;--btn:#ffcf6a;--link:#8fb8ff;--sea:#0d121b;--land:#1c2432;--stroke:#2e384c;--me:rgba(255,207,106,.24);--r:18px;color-scheme:dark light}
@media(prefers-color-scheme:light){:root{--bg:#f4f6fa;--bg2:#fff;--card:#fff;--line:#e1e6ef;--text:#141821;--mute:#566176;--acc:#a85f00;--acc2:#e08a00;--btn:#ffc23d;--link:#1a55d3;--sea:#e6edf7;--land:#fff;--stroke:#c3ccdc;--me:rgba(255,176,32,.38)}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.65 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
img,svg{max-width:100%}
.wrap{max-width:1000px;margin:0 auto;padding:0 20px}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:var(--acc);color:#1a1200;padding:8px 14px;border-radius:10px;z-index:9}
.top{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 86%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;gap:18px;min-height:58px}
.logo{display:flex;align-items:center;gap:9px;font-weight:800;font-size:18px;color:var(--text);letter-spacing:-.01em}.logo:hover{text-decoration:none}
.logo svg{width:26px;height:26px;flex:none}
.top nav{display:flex;gap:16px;margin-left:auto;font-size:15px;align-items:center}.top nav a{color:var(--mute)}.top nav a:hover{color:var(--text);text-decoration:none}
.btn,.top nav a.btn{display:inline-block;background:var(--btn);color:#1a1200;font-weight:700;padding:11px 20px;border-radius:999px;border:0;cursor:pointer}.btn:hover,.top nav a.btn:hover{text-decoration:none;filter:brightness(1.07);color:#1a1200}
.btn.sm,.top nav a.btn.sm{padding:7px 14px;font-size:14px}.btn.ghost,.top nav a.btn.ghost{background:transparent;color:var(--text);border:1px solid var(--line)}
@media(max-width:700px){.top nav a:not(.btn){display:none}}
main{padding:26px 0 56px}
h1{font-size:clamp(28px,5.2vw,44px);line-height:1.12;letter-spacing:-.02em;margin:10px 0 14px}
h2{font-size:clamp(21px,3.4vw,27px);line-height:1.2;margin:40px 0 12px;letter-spacing:-.01em}
h3{font-size:18px;margin:22px 0 6px}
p{margin:0 0 14px}.lead{font-size:1.14em;color:var(--text)}.sub{color:var(--mute);margin-top:-4px}
.crumbs{font-size:14px;color:var(--mute);margin:0 0 8px}.crumbs ol{display:flex;flex-wrap:wrap;gap:4px 8px;list-style:none;margin:0;padding:0}.crumbs li+li:before{content:"›";margin-right:8px;opacity:.6}.crumbs a{color:var(--mute)}
.answer{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--acc);border-radius:14px;padding:16px 18px;margin:16px 0 18px}.answer p:last-child{margin:0}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px 20px}
dl.facts{display:grid;grid-template-columns:minmax(130px,max-content) 1fr;gap:9px 22px;margin:0;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px 20px}
dl.facts dt{color:var(--mute)}dl.facts dd{margin:0}
@media(max-width:560px){dl.facts{grid-template-columns:1fr;gap:2px}dl.facts dd{margin-bottom:10px}}
.map{display:block;width:100%;height:auto;border-radius:var(--r);border:1px solid var(--line)}
figure{margin:0}figcaption{font-size:13.5px;color:var(--mute);margin-top:8px}
.sea{fill:var(--sea)}.land{fill:var(--land);stroke:var(--stroke);stroke-width:.5;stroke-linejoin:round}.land.dim{opacity:.55}.nb{fill:var(--land);stroke:var(--stroke);stroke-width:.6;stroke-linejoin:round}
.me{fill:var(--me);stroke:var(--acc);stroke-width:1.2;stroke-linejoin:round}
a:hover>.land,a:focus>.land{fill:var(--me);stroke:var(--acc);stroke-width:.9}
.dot,.isl{fill:var(--acc2)}.dot.big{stroke:#fff;stroke-width:1.4}.cap{fill:var(--text);stroke:var(--sea);stroke-width:.8}.ring{fill:none;stroke:var(--acc);stroke-width:1.6}.halo{fill:var(--me)}
.lbl{font:600 12.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:var(--text);paint-order:stroke;stroke:var(--sea);stroke-width:3px;stroke-linejoin:round}.capl{fill:var(--acc);font-weight:800}
.scale path{fill:none;stroke:var(--mute);stroke-width:1.2}.scale text{fill:var(--mute);font:11px system-ui,sans-serif}
.chips{display:flex;flex-wrap:wrap;gap:8px;padding:0;margin:0 0 6px;list-style:none}
.chips a,.chips span{display:inline-block;background:var(--card);border:1px solid var(--line);border-radius:999px;padding:6px 13px;font-size:15px;color:var(--text)}.chips a:hover{border-color:var(--acc);text-decoration:none}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;padding:0;margin:0;list-style:none}
.grid.three{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
.grid li{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px}.grid li a{font-weight:600}.grid small{display:block;color:var(--mute);font-size:13.5px}
.feat{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px 20px}.feat h3{margin:0 0 6px}.feat p{margin:0;color:var(--mute)}
.hero{display:grid;grid-template-columns:1.1fr .9fr;gap:28px;align-items:center;padding:10px 0 6px}@media(max-width:820px){.hero{grid-template-columns:1fr}}
.hero img{width:100%;height:auto;border-radius:50%;aspect-ratio:1;object-fit:cover}
.cta{display:flex;flex-wrap:wrap;gap:12px;margin:20px 0 0}
.tbl{width:100%;border-collapse:collapse;font-size:15.5px}.tbl th,.tbl td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top}.tbl th{color:var(--mute);font-weight:600}
.tblw{overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--card)}
ol.steps{counter-reset:s;list-style:none;padding:0;margin:0}ol.steps li{counter-increment:s;position:relative;padding:0 0 14px 48px}ol.steps li:before{content:counter(s);position:absolute;left:0;top:-2px;width:34px;height:34px;border-radius:50%;background:var(--btn);color:#1a1200;font-weight:800;display:grid;place-items:center}
.faq h3{margin:18px 0 4px}.faq p{margin:0 0 6px}
.note{font-size:14.5px;color:var(--mute)}
.az{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 18px}.az a{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:2px 9px;font-weight:600}
footer{border-top:1px solid var(--line);padding:30px 0 40px;color:var(--mute);font-size:14.5px}footer .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:22px}footer .fh{margin:0 0 8px;color:var(--text);font-size:15px;font-weight:700}footer ul{list-style:none;margin:0;padding:0}footer li{margin:4px 0}footer a{color:var(--mute)}footer a:hover{color:var(--text)}
`.replace(/\n/g, '').replace(/\s{2,}/g, ' ');

const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><radialGradient id="lg" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#3a4a68"/><stop offset="1" stop-color="#10151f"/></radialGradient></defs><circle cx="16" cy="16" r="14.5" fill="url(#lg)" stroke="#2e384c"/><path d="M5 13c4-3 7-1 9 1s5 1 6 4-3 5-6 5-6-2-8-5z" fill="#27324a" opacity=".9"/><circle cx="21" cy="11" r="2.6" fill="#ffcf6a"/><circle cx="21" cy="11" r="5" fill="#ffcf6a" opacity=".22"/></svg>`;

export function jsonld(nodes) { return `<script type="application/ld+json">${ldJson({ '@context': 'https://schema.org', '@graph': nodes })}</script>`; }

export function nodes(site) {
  const org = { '@type': 'Organization', '@id': site + '/#org', name: SITE_NAME, url: site + '/', logo: { '@type': 'ImageObject', url: site + '/icon-512.png', width: 512, height: 512 } };
  const web = { '@type': 'WebSite', '@id': site + '/#site', url: site + '/', name: SITE_NAME, inLanguage: 'ru', publisher: { '@id': site + '/#org' } };
  const app = { '@type': 'WebApplication', '@id': site + '/#app', name: SITE_NAME, url: site + '/app/', description: 'Бесплатный интерактивный 3D-глобус: введите город и страну, и место отметится на карте. Глобус можно вращать и приближать до улиц.', applicationCategory: 'TravelApplication', operatingSystem: 'Любая система с современным браузером', inLanguage: 'ru', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'RUB' }, publisher: { '@id': site + '/#org' }, image: site + '/og-image.png',
    featureList: ['Поиск города и страны с подсказками и исправлением опечаток', 'Вращение и приближение глобуса до улиц', 'Свой цвет штриховки для каждой посещённой страны', 'Переключение слоёв: города, страны, всё вместе', 'Личный глобус у каждого: ник и пароль, места сохраняются на сервере и открываются на любом устройстве', 'Друзья по нику: глобус друга, переписка и рейтинг по числу стран и городов', 'Установка на главный экран и работа без интернета'] };
  return { org, web, app };
}
export const crumbNode = (site, url, items) => ({ '@type': 'BreadcrumbList', '@id': url + '#crumbs', itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: site + c.path })) });
export const faqNode = (url, qa) => ({ '@type': 'FAQPage', '@id': url + '#faq', mainEntity: qa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })) });
export const faqHtml = qa => `<section class="faq" id="voprosy"><h2>Вопросы и ответы</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${a}</p>`).join('')}</section>`;

export const crumbsHtml = items => `<nav class="crumbs" aria-label="Навигация"><ol>${items.map((c, i) => i === items.length - 1 ? `<li aria-current="page">${esc(c.name)}</li>` : `<li><a href="${c.path}">${esc(c.name)}</a></li>`).join('')}</ol></nav>`;

// p: { path, title, description, body, crumbs, graph (extra json-ld nodes), type, noindex, image }
export function renderPage(site, p) {
  const url = site + p.path, img = site + (p.image || '/og-image.png');
  const crumbs = p.crumbs || [];
  const graph = [nodes(site).org, nodes(site).web, ...(p.graph || [])];
  if (crumbs.length > 1) graph.push(crumbNode(site, url, crumbs));
  const robots = p.noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1';
  const ver = [verification.google && `<meta name="google-site-verification" content="${esc(verification.google)}">`, verification.yandex && `<meta name="yandex-verification" content="${esc(verification.yandex)}">`, verification.bing && `<meta name="msvalidate.01" content="${esc(verification.bing)}">`].filter(Boolean).join('');
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="${robots}">
<meta name="theme-color" content="#0a0c11">
${ver}<meta property="og:type" content="${p.type || 'website'}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="ru_RU">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(p.title)}">
<meta name="twitter:description" content="${esc(p.description)}">
<meta name="twitter:image" content="${esc(img)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="alternate" type="text/plain" href="/llms.txt" title="llms.txt">
<style>${CSS}</style>
${jsonld(graph)}
</head>
<body>
<a class="skip" href="#main">К содержанию</a>
<header class="top"><div class="wrap"><a class="logo" href="/">${LOGO}<span>${SITE_NAME}</span></a>
<nav aria-label="Основное меню"><a href="/karta-mira/">Карта мира</a><a href="/strany/">Страны</a><a href="/stolicy-stran-mira/">Столицы</a><a href="/skolko-stran-v-mire/">Сколько стран</a><a class="btn sm" href="/app/">Открыть глобус</a></nav></div></header>
<main id="main"><div class="wrap">
${crumbs.length > 1 ? crumbsHtml(crumbs) : ''}
${p.body}
</div></main>
<footer><div class="wrap"><div class="cols">
<div><p class="fh">${SITE_NAME}</p><p>Бесплатный интерактивный глобус для личной карты путешествий. Без рекламы и трекеров.</p><p><a class="btn sm" href="/app/">Открыть глобус</a></p></div>
<div><p class="fh">Карты и списки</p><ul><li><a href="/karta-mira/">Карта мира со странами</a></li><li><a href="/strany/">Все страны от А до Я</a></li><li><a href="/stolicy-stran-mira/">Столицы стран мира</a></li><li><a href="/skolko-stran-v-mire/">Сколько стран в мире</a></li></ul></div>
<div><p class="fh">Части света</p><ul><li><a href="/strany/evropa/">Страны Европы</a></li><li><a href="/strany/aziya/">Страны Азии</a></li><li><a href="/strany/afrika/">Страны Африки</a></li><li><a href="/strany/severnaya-amerika/">Северная Америка</a></li><li><a href="/strany/yuzhnaya-amerika/">Южная Америка</a></li><li><a href="/strany/okeaniya/">Океания</a></li></ul></div>
<div><p class="fh">О сайте</p><ul><li><a href="/kak-otmetit-posesennye-strany/">Как отметить страны на карте</a></li><li><a href="/globus-onlayn/">Глобус онлайн</a></li><li><a href="/ustanovit-prilozhenie/">Установить как приложение</a></li><li><a href="/o-proekte/">О проекте</a></li><li><a href="/istochniki-dannykh/">Источники данных</a></li><li><a href="/konfidentsialnost/">Конфиденциальность</a></li><li><a href="/llms.txt">llms.txt</a> · <a href="/data/countries.json">открытые данные</a></li></ul></div>
</div>
<p class="note" style="margin-top:22px">Границы стран: Natural Earth. Улицы: © участники OpenStreetMap, Overture Maps. Обновлено ${CONTENT_DATE.split('-').reverse().join('.')}.${EMAIL ? ` Почта: <a href="mailto:${esc(EMAIL)}">${esc(EMAIL)}</a>.` : ''}</p>
</div></footer>
</body>
</html>
`;
}
