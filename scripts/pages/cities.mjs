// One page for every selected city: /goroda/<slug>/
import { esc, coord, kmText, km } from '../lib/util.mjs';
import { cityMap } from '../lib/maps.mjs';
import { CONTENT_DATE } from '../lib/config.mjs';
import { faqHtml, faqNode } from '../lib/shell.mjs';
import { PARTS } from '../lib/data.mjs';
import { a, andList, fit, kind, regionLoc, regionName, placeLabel, nearest, countryPath, partPath } from './common.mjs';

export function cityPages(ctx) {
  const { model, site, chosen } = ctx;
  const pages = [];
  const feats = model.world.features.filter(f => f.id !== '010');
  const byName = new Map();
  for (const c of chosen.keys()) { if (!byName.has(c.ru)) byName.set(c.ru, []); byName.get(c.ru).push(c); }
  const cityLink = (x, text) => chosen.has(x) ? a(`/goroda/${x.slug}/`, text || x.ru) : esc(text || x.ru);
  let idx = 0;
  for (const [c] of chosen) {
    const co = model.byCode.get(c.cc), k = kind(co), part = PARTS[co.part], cap = co.capital, isCap = cap === c;
    const path = `/goroda/${c.slug}/`, url = site + path;
    const homonyms = byName.get(c.ru).filter(x => x !== c);
    const label = homonyms.length ? `${c.ru} (${co.ru})` : c.ru;
    const same = c.ru === co.ru;                                  // «Тунис» the city inside «Тунис» the country: say «город» so the two pages are not twins
    const head = same ? 'Город ' + c.ru : label;
    const near = nearest(model, c, 12, 700);
    const d4 = near.length ? near[Math.min(3, near.length - 1)].d : 150;
    const radius = Math.max(40, Math.min(400, Math.round(d4 * 1.25 / 10) * 10));
    const onMap = near.filter(x => x.d <= radius * 0.95).slice(0, 8).map(x => x.c);
    const dCap = !isCap && cap ? km(c.lat, c.lon, cap.lat, cap.lon) : 0;
    const capWord = co.type === 'T' ? 'главный город' : 'столица';
    const where = `${k.cityIn} ${co.ru}`;

    /* ---- the short answer ---- */
    const s = [isCap ? `<b>${esc(c.ru)}</b> — ${capWord} ${esc(k.gen)} ${a(countryPath(co), co.ru)}.` : `<b>${esc(c.ru)}</b> — город ${k.cityIn} ${a(countryPath(co), co.ru)}.`];
    s.push(`Он находится ${regionLoc(co)}, координаты: ${esc(coord(c.lat, c.lon))}`);
    if (!isCap && cap) s.push(`До ${co.type === 'T' ? 'главного города' : 'столицы'} (${cityLink(cap)}) — около ${kmText(dCap)} по прямой.`);
    else if (near.length) s.push(`Ближайшие города: ${andList(near.slice(0, 3).map(x => `${cityLink(x.c)} (около ${kmText(x.d)})`))}.`);
    const answer = `<div class="answer"><p>${s.join(' ')}</p></div>`;

    /* ---- map ---- */
    const svg = cityMap(model.world, {
      feats: feats.map(f => ({ f, here: f.cc === c.cc })), lat: c.lat, lon: c.lon, radiusKm: radius, near: onMap, name: c.ru,
      label: `${label} на карте`, desc: `Окрестности города ${c.ru} в радиусе около ${radius} км: страна ${co.ru} выделена цветом, рядом показаны ближайшие города.`, uid: 'm' + idx++,
    });
    const fig = `<figure>${svg}<figcaption>Окрестности города ${esc(c.ru)}: радиус карты — около ${radius} км. Большая точка — ${esc(c.ru)}, маленькие — ближайшие города, цветом выделена ${co.type === 'S' ? 'страна' : 'территория'} ${esc(co.ru)}.</figcaption></figure>`;

    /* ---- facts ---- */
    const rows = [['Страна', a(countryPath(co), co.ru)], ['Часть света', a(partPath(co.part), part.ru)]];
    if (regionName(co) !== part.ru) rows.push(['Регион', esc(regionName(co))]);
    rows.push(['Статус', isCap ? `${capWord} ${esc(k.gen)} ${esc(co.ru)}` : 'город']);
    rows.push(['Координаты', esc(coord(c.lat, c.lon))]);
    if (!isCap && cap) rows.push([`До ${co.type === 'T' ? 'главного города' : 'столицы'}`, `около ${esc(kmText(dCap))} по прямой (${cityLink(cap)})`]);
    if (near[0]) rows.push(['Ближайший город', `${cityLink(near[0].c)}, около ${esc(kmText(near[0].d))}`]);
    const facts = `<h2>Коротко о городе</h2><dl class="facts">${rows.map(([t, v]) => `<dt>${t}</dt><dd>${v}</dd>`).join('')}</dl>`;
    const noteParts = [];
    if (isCap && co.note) noteParts.push(esc(co.note));
    if (homonyms.length) noteParts.push(`Одноимённые города есть и в других странах: ${andList(homonyms.map(x => `${cityLink(x, x.ru + ' (' + model.byCode.get(x.cc).ru + ')')}`))}. Здесь речь о городе ${where}.`);
    const note = noteParts.length ? `<h2>Что важно знать</h2><p>${noteParts.join('</p><p>')}</p>` : '';

    /* ---- neighbours ---- */
    const list = near.slice(0, 8);
    const nearBlock = list.length ? `<h2>Ближайшие города</h2><ul class="grid">${list.map(x => `<li>${cityLink(x.c)}<small>около ${esc(kmText(x.d))}${x.c.cc !== c.cc ? ' · ' + esc(model.byCode.get(x.c.cc).ru) : ''}</small></li>`).join('')}</ul>` : '';
    const others = co.cityList.filter(x => x !== c).slice(0, 10);
    const otherBlock = others.length ? `<h2>Другие города: ${esc(co.ru)}</h2><ul class="chips">${others.map(x => `<li>${cityLink(x)}</li>`).join('')}</ul>` : '';

    const cta = `<h2>Отметьте ${esc(c.ru)} на своём глобусе</h2><div class="card"><p>В <a href="/app/">интерактивном глобусе</a> введите «${esc(c.ru)}» — страна ${esc(co.ru)} подставится сама, а на 3D-карте появится тёпло-жёлтая точка. Глобус можно вращать и приближать до улиц.</p><p class="cta" style="margin-bottom:0"><a class="btn" href="/app/">Открыть глобус</a><a class="btn ghost" href="/kak-otmetit-posesennye-strany/">Как это работает</a></p></div>`;

    /* ---- questions ---- */
    const qa = [];
    qa.push([`В какой стране находится город ${label}?`, `${esc(c.ru)} находится ${where} (${esc(placeLabel(co, part))}).${homonyms.length ? ' Не путайте с одноимёнными городами в других странах.' : ''}`]);
    qa.push([`Какие координаты у города ${label}?`, `Широта и долгота города ${esc(c.ru)}: ${esc(coord(c.lat, c.lon))}`]);
    if (list.length) qa.push([`Какие города находятся рядом с городом ${label}?`, `Ближайшие города из нашего списка: ${andList(list.slice(0, 5).map(x => `${esc(x.c.ru)} — около ${esc(kmText(x.d))}`))}.`]);
    if (isCap) qa.push([`Является ли ${c.ru} столицей?`, `Да, ${esc(c.ru)} — ${capWord} ${esc(k.gen)} ${esc(co.ru)}.${co.note ? ' ' + esc(co.note) : ''}`]);
    else if (cap) qa.push([`Как далеко город ${label} от столицы?`, `До ${co.type === 'T' ? 'главного города' : 'столицы'} (${esc(cap.ru)}) от города ${esc(c.ru)} около ${esc(kmText(dCap))} по прямой.`]);
    qa.push([`Как отметить город ${label} на глобусе?`, `Откройте «Мой глобус», войдите под своим ником и введите «${esc(c.ru)}» в строку поиска: страна подберётся сама, а город отметится точкой на 3D-карте.`]);

    /* ---- title, description, data ---- */
    const title = fit([`${head} на карте: в какой стране, координаты, соседние города`, `${head} на карте: страна, координаты, соседние города`, `${head} на карте: где находится, координаты`, `${head} на карте`], 62);
    let desc = `Где находится ${same ? 'город ' + c.ru : label}: ${isCap ? capWord : 'город'} ${where} (${part.ru}). Координаты: ${coord(c.lat, c.lon)}`;
    if (!isCap && cap && (desc + ` До столицы ${cap.ru} около ${kmText(dCap)}.`).length <= 150) desc += ` До ${co.type === 'T' ? 'главного города' : 'столицы'} ${cap.ru} около ${kmText(dCap)}.`;
    for (const extra of [' Карта окрестностей и ближайшие города.', ' Карта и ближайшие города.']) if ((desc + extra).length <= 156) { desc += extra; break; }

    const city = { '@type': 'City', '@id': url + '#place', name: c.ru, alternateName: [...new Set([c.en, ...c.aliases])].filter(Boolean).slice(0, 6), url, geo: { '@type': 'GeoCoordinates', latitude: +c.lat.toFixed(4), longitude: +c.lon.toFixed(4) }, containedInPlace: { '@id': site + countryPath(co) + '#place' } };
    const graph = [
      { '@type': 'WebPage', '@id': url + '#page', url, name: title, description: desc, inLanguage: 'ru', isPartOf: { '@id': site + '/#site' }, about: { '@id': url + '#place' }, dateModified: CONTENT_DATE, breadcrumb: { '@id': url + '#crumbs' } },
      city, faqNode(url, qa),
    ];
    const body = `<h1>${esc(head)} на карте</h1><p class="sub">${esc(co.ru)} · ${esc(part.ru)}</p>${answer}${fig}${facts}${note}${nearBlock}${cta}${faqHtml(qa)}${otherBlock}<p class="note" style="margin-top:18px">Все города страны — на странице ${a(countryPath(co), co.ru)}. Другие карты: ${a('/karta-mira/', 'карта мира со странами')}, ${a('/stolicy-stran-mira/', 'столицы стран мира')}.</p>`;
    pages.push({ path, title, description: desc, body, graph, crumbs: [{ name: 'Главная', path: '/' }, { name: 'Страны', path: '/strany/' }, { name: co.ru, path: countryPath(co) }, { name: label, path }], kind: 'city', city: c, co });
  }
  return pages;
}
