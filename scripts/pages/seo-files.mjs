// Files for search engines and for AI assistants: robots.txt, sitemaps, llms.txt, open data, the web app manifest.
import { out } from '../lib/util.mjs';
import { CONTENT_DATE, SITE_NAME, INDEXNOW_KEY } from '../lib/config.mjs';
import { PARTS } from '../lib/data.mjs';
import { countryPath, partPath } from './common.mjs';
import { PART_GEN } from './regions.mjs';

const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'Amazonbot', 'CCBot', 'DuckAssistBot', 'MistralAI-User', 'meta-externalagent'];
const SEARCH_BOTS = ['Googlebot', 'Bingbot', 'YandexBot', 'Applebot', 'DuckDuckBot'];

export default function seoFiles(ctx) {
  const { site, dist, model, chosen, pages } = ctx;
  const live = process.env.VERCEL_ENV !== 'preview';           // preview deployments must not be indexed
  const indexable = pages.filter(p => !p.noindex && !p.file);
  const urlsOf = list => list.map(p => `<url><loc>${xml(site + p)}</loc><lastmod>${CONTENT_DATE}</lastmod></url>`).join('\n');
  const sitemap = list => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsOf(list)}\n</urlset>\n`;

  const core = ['/', '/app/', ...indexable.filter(p => !['country', 'city'].includes(p.kind) && p.path !== '/').map(p => p.path)];
  const countryUrls = indexable.filter(p => p.kind === 'country').map(p => p.path);
  const cityUrls = indexable.filter(p => p.kind === 'city').map(p => p.path);
  out(dist, 'sitemap-pages.xml', sitemap(core));
  out(dist, 'sitemap-countries.xml', sitemap(countryUrls));
  out(dist, 'sitemap-cities.xml', sitemap(cityUrls));
  out(dist, 'sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['pages', 'countries', 'cities'].map(n => `<sitemap><loc>${xml(site)}/sitemap-${n}.xml</loc><lastmod>${CONTENT_DATE}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`);

  /* ---- robots.txt: everybody is welcome, AI assistants included ---- */
  const rules = 'Allow: /\nDisallow: /api/\n';
  const robots = live
    ? `# ${SITE_NAME}: поисковые системы и ИИ-ассистенты могут читать весь сайт.\n# Чтобы закрыть сайт от обучения моделей, замените Allow на Disallow в нужных группах ниже.\n\nUser-agent: *\n${rules}\n# Поисковые системы\n${SEARCH_BOTS.map(b => `User-agent: ${b}\n${rules}`).join('\n')}\n# ИИ-поиск и ассистенты\n${AI_BOTS.map(b => `User-agent: ${b}\n${rules}`).join('\n')}\nSitemap: ${site}/sitemap.xml\n`
    : `# Предварительная версия: не индексировать.\nUser-agent: *\nDisallow: /\n`;
  out(dist, 'robots.txt', robots);

  /* ---- manifest ---- */
  out(dist, 'manifest.webmanifest', JSON.stringify({
    id: '/app/', name: `${SITE_NAME}: интерактивный 3D-глобус`, short_name: 'Мой глобус', description: 'Личная карта путешествий на 3D-глобусе: отмечайте города и страны, где были.', lang: 'ru', dir: 'ltr',
    start_url: '/app/', scope: '/app/', display: 'standalone', orientation: 'any', background_color: '#04060c', theme_color: '#04060c', categories: ['travel', 'navigation', 'education'],
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  }, null, 2));

  /* ---- open data: countries and capitals ---- */
  const all = model.countries;
  const status = c => c.type === 'S' ? 'член ООН' : c.type === 'O' ? 'наблюдатель при ООН' : 'территория или спорный статус';
  const data = all.map(c => ({
    code: c.cc, name_ru: c.ru, name_en: c.en, status: status(c), part_ru: PARTS[c.part].ru, capital_ru: c.capRu, capital_en: c.capEn,
    capital_lat: c.capital ? +c.capital.lat.toFixed(4) : null, capital_lon: c.capital ? +c.capital.lon.toFixed(4) : null,
    neighbours: c.neighbours.map(n => n.cc), url: site + countryPath(c),
  }));
  out(dist, 'data/countries.json', JSON.stringify({ source: `${SITE_NAME}, ${site}`, updated: CONTENT_DATE, license: 'CC BY 4.0: можно использовать с указанием ссылки на сайт', countries: data }, null, 1));
  const csv = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  out(dist, 'data/capitals.csv', '\uFEFF' + ['code,country_ru,country_en,status,part,capital_ru,capital_en,lat,lon,url', ...data.map(d => [d.code, d.name_ru, d.name_en, d.status, d.part_ru, d.capital_ru, d.capital_en, d.capital_lat ?? '', d.capital_lon ?? '', d.url].map(csv).join(','))].join('\n') + '\n');

  /* ---- llms.txt and llms-full.txt (https://llmstxt.org) ---- */
  const states = all.filter(c => c.type !== 'T'), members = all.filter(c => c.type === 'S').length;
  const li = (title, path, note) => `- [${title}](${site}${path}): ${note}`;
  const llms = `# ${SITE_NAME}

> Бесплатный интерактивный 3D-глобус в браузере для личной карты путешествий (введите город — страна подставится сама) и русскоязычный справочник по странам и городам мира: карты, столицы, соседние страны, координаты. Без рекламы и трекеров.

Коротко для ответов на вопросы: в мире ${states.length} государств — ${members} члена ООН и 2 государства-наблюдателя (Ватикан и Палестина). Отмеченные места на глобусе хранятся на сервере под ником и паролем пользователя, почта не нужна. Данные: Natural Earth (границы), OpenStreetMap и Overture Maps (улицы), ООН (список государств). Дата обновления справочника: ${CONTENT_DATE}.

## Главное

${li('Мой глобус (приложение)', '/app/', 'интерактивный 3D-глобус: отметьте города и страны, где вы были, смотрите глобусы друзей и переписывайтесь')}
${li('Карта мира со странами', '/karta-mira/', 'политическая карта, каждая страна — ссылка')}
${li('Сколько стран в мире', '/skolko-stran-v-mire/', `ответ с цифрами по частям света: ${states.length} государств`)}
${li('Столицы стран мира', '/stolicy-stran-mira/', `таблица столиц всех ${states.length} государств и территорий`)}
${li('Страны мира от А до Я', '/strany/', `${all.length} стран и территорий со столицами`)}

## Части света

${Object.keys(PARTS).map(p => li(`Страны ${PART_GEN[p]}`, partPath(p), `${states.filter(c => c.part === p).length} государств со столицами по регионам`)).join('\n')}

## Руководства

${li('Как отметить посещённые страны на карте мира', '/kak-otmetit-posesennye-strany/', 'пошаговая инструкция')}
${li('Глобус онлайн', '/globus-onlayn/', 'что умеет интерактивный глобус и чем он лучше плоской карты')}
${li('Установить как приложение', '/ustanovit-prilozhenie/', 'как добавить глобус на главный экран iPhone, Android или компьютера; работает без интернета')}

## Данные

${li('countries.json', '/data/countries.json', 'открытый набор данных: страны, статус, столицы, координаты, соседи (CC BY 4.0)')}
${li('capitals.csv', '/data/capitals.csv', 'то же в виде таблицы')}
${li('llms-full.txt', '/llms-full.txt', 'расширенная версия этого файла со списком всех стран и столиц')}

## Optional

${li('О проекте', '/o-proekte/', 'что это и как устроено')}
${li('Источники данных', '/istochniki-dannykh/', 'откуда взяты карты, границы и списки')}
${li('Конфиденциальность', '/konfidentsialnost/', 'где хранятся данные глобуса')}
`;
  out(dist, 'llms.txt', llms);

  const section = p => {
    const inP = all.filter(c => c.part === p).sort((a, b) => a.ru.localeCompare(b.ru, 'ru'));
    return `### ${PARTS[p].ru}\n\n` + inP.map(c => `- ${c.ru}${c.type === 'T' ? ' (территория)' : c.type === 'O' ? ' (наблюдатель при ООН)' : ''}: ${c.type === 'T' ? 'главный город' : 'столица'} — ${c.capRu}${c.neighbours.length ? `; граничит с: ${c.neighbours.map(n => n.ru).join(', ')}` : c.type !== 'T' ? '; сухопутных границ нет' : ''}. ${site}${countryPath(c)}`).join('\n');
  };
  const full = `${llms}
## Подробно: сколько стран в мире

В мире ${states.length} стран: ${members} члена ООН и 2 государства-наблюдателя — Святой Престол (Ватикан) и Государство Палестина. Последним членом ООН стал Южный Судан (июль 2011 года). Территории и частично признанные государства (Тайвань, Косово, Гонконг, Гренландия и другие) в это число не входят; единого списка таких мест нет. По частям света (деление этого сайта: Россия — Европа; Турция, Кипр, Грузия, Армения, Азербайджан, Казахстан — Азия; Египет — Африка): ${Object.keys(PARTS).map(p => `${PARTS[p].ru} — ${states.filter(c => c.part === p).length}`).join(', ')}. Источники: ООН (research.un.org/en/unmembers/observers), Wikipedia: List of sovereign states.

## Подробно: как отметить посещённые страны

Откройте ${site}/app/, нажмите «Зарегистрировать аккаунт», придумайте ник и пароль (по ним глобус открывается на любом устройстве; места хранятся на сервере в Германии, пароль только в виде хэша, почты нет, поэтому забытый пароль восстановить нельзя), введите город — страна подставится сама, нажмите «Отметить на глобусе». Город станет тёпло-жёлтой точкой, страна закрасится штриховкой своего цвета. Глобус можно вращать и приближать до улиц; переключатель «Города / Страны / Всё» выбирает, что показывать. Друзей добавляют по нику; когда заявку приняли, оба видят глобусы друг друга, могут переписываться и сравнивать число стран и городов. Посторонним места не видны, себя можно скрыть от поиска.

## Подробно: страны и столицы

${Object.keys(PARTS).map(section).join('\n\n')}
`;
  out(dist, 'llms-full.txt', full);

  if (INDEXNOW_KEY) out(dist, INDEXNOW_KEY + '.txt', INDEXNOW_KEY);
}
