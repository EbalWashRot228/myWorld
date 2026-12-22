// One page for every country in the table: /strany/<slug>/
import { esc, coord, kmText, km, plural } from '../lib/util.mjs';
import { centre, mainParts, countryMap } from '../lib/maps.mjs';
import { CONTENT_DATE } from '../lib/config.mjs';
import { faqHtml, faqNode } from '../lib/shell.mjs';
import { PARTS, REGIONS } from '../lib/data.mjs';
import { a, andList, fit, kind, regionLoc, regionName, placeLabel, fewNames, mainNeighbours, statusText, neighboursPhrase, capitalSentence, cityWord, isTiny, LANDLOCKED, CASPIAN, BORDER_NOTES, countryPath, partPath } from './common.mjs';

export function countryPages(ctx) {
  const { model, site, chosen } = ctx;
  const pages = [];
  model.countries.forEach((co, idx) => {
    const k = kind(co), part = PARTS[co.part], cap = co.capital, path = countryPath(co), url = site + path;
    const nb = co.neighbours, n = nb.length;
    const capLink = cap ? (chosen.has(cap) ? a(`/goroda/${cap.slug}/`, cap.ru) : esc(cap.ru)) : esc(co.capRu);
    const nbLinks = nb.map(o => a(countryPath(o), o.ru));
    const hasNote = !!co.note;

    /* ---- the short answer ---- */
    const lead = [`<b>${esc(co.ru)}</b> — ${co.type === 'S' ? 'государство' : co.type === 'O' ? 'государство-наблюдатель при ООН' : 'территория'} ${regionLoc(co)}.`];
    lead.push(capitalSentence(co, capLink));
    if (n) lead.push(`Граничит ${neighboursPhrase(n)}: ${andList(nbLinks)}.`);
    else if (co.type !== 'T') lead.push('Сухопутных границ нет: это островное государство.');
    const answer = `<div class="answer"><p>${lead.join(' ')}</p></div>`;

    /* ---- map ---- */
    const cities = co.cityList.slice(0, 7).map(c => ({ x: c.lon, y: c.lat, text: c.ru, cap: c === cap }));
    if (cap && !cities.some(c => c.cap)) cities.unshift({ x: cap.lon, y: cap.lat, text: cap.ru, cap: true });
    const others = model.world.features;
    const svg = countryMap(model.world, {
      feats: co.feats, others, cities, capital: cap ? { lon: cap.lon, lat: cap.lat } : null, tiny: isTiny(co),
      label: `${co.ru} на карте`, desc: `Карта: ${co.ru} и ${n ? 'соседние страны' : 'ближайшие земли'}. Звезда — ${co.type === 'T' ? 'главный город' : 'столица'}, точки — крупные города.`, uid: 'k' + idx,
    });
    const fig = `<figure>${svg}<figcaption>${esc(co.ru)} на карте: звезда — ${co.type === 'T' ? 'главный город' : 'столица'}, точки — крупные города.${n ? ' Соседние государства показаны серым.' : ''}</figcaption></figure>`;

    /* ---- facts ---- */
    const rows = [];
    rows.push(['Часть света', a(partPath(co.part), part.ru)]);
    if (regionName(co) !== part.ru) rows.push(['Регион', esc(regionName(co))]);
    rows.push(['Статус', esc(statusText(co))]);
    rows.push([co.type === 'T' ? 'Главный город' : 'Столица', co.cc === 'NR' ? 'официальной нет; правительство — в округе Ярен' : capLink]);
    if (co.also.length) rows.push(['Другие названия', esc(co.also.join(', '))]);
    rows.push(['Сухопутные границы', n ? andList(nbLinks) : co.type === 'T' ? 'нет' : 'нет, островное государство']);
    rows.push(['Выход к морю', LANDLOCKED.has(co.cc) ? (CASPIAN.has(co.cc) ? 'к океану нет; есть берег Каспийского моря' : 'нет, страна окружена сушей') : 'есть']);
    if (cap) rows.push([co.type === 'T' ? 'Координаты главного города' : 'Координаты столицы', esc(coord(cap.lat, cap.lon))]);
    const facts = `<h2>Коротко о ${co.type === 'S' ? 'стране' : co.type === 'O' ? 'государстве' : 'территории'}</h2><dl class="facts">${rows.map(([t, v]) => `<dt>${t}</dt><dd>${v}</dd>`).join('')}</dl>`;
    const note = hasNote ? `<h2>Что важно знать</h2><p>${esc(co.note)}</p>` : '';

    /* ---- neighbours ---- */
    let nbBlock = '';
    if (n) {
      nbBlock = `<h2>Соседние страны</h2><p>Общая сухопутная граница есть ${neighboursPhrase(n)}.${BORDER_NOTES[co.cc] ? ' ' + esc(BORDER_NOTES[co.cc]) : ''}</p><ul class="chips">${nb.map(o => `<li>${a(countryPath(o), o.ru)}</li>`).join('')}</ul>`;
    } else if (co.type !== 'T') {
      nbBlock = `<h2>Соседи по морю</h2><p>У ${esc(k.gen)} ${esc(co.ru)} нет сухопутных границ. Ближайшие государства можно найти на карте выше или на <a href="/karta-mira/">карте мира со странами</a>.</p>`;
    }

    /* ---- cities ---- */
    const list = co.cityList.slice(0, 12);
    if (cap && !list.includes(cap)) list.unshift(cap);
    let cityBlock = '';
    if (list.length) {
      const li = list.map(c => {
        const nm = chosen.has(c) ? a(`/goroda/${c.slug}/`, c.ru) : esc(c.ru);
        const sub = c === cap ? (co.type === 'T' ? 'главный город' : 'столица') : cap ? `${kmText(km(cap.lat, cap.lon, c.lat, c.lon))} от ${co.type === 'T' ? 'главного города' : 'столицы'}` : '';
        return `<li>${nm}<small>${sub}</small></li>`;
      }).join('');
      cityBlock = `<h2>Главные города</h2><p>На глобусе можно отметить любой из ${list.length} ${cityWord(list.length)} из списка и тысячи других.</p><ul class="grid">${li}</ul>`;
    }

    /* ---- call to action ---- */
    const cta = `<h2>Отметьте ${esc(co.ru)} на своём глобусе</h2><div class="card"><p>Откройте <a href="/app/">интерактивный глобус</a> и введите «${esc(co.ru)}» в строку поиска: ${co.type === 'S' ? 'страна' : 'место'} появится на 3D-карте с цветной штриховкой, а подсказки сами подберут города. Глобус можно вращать, приближать до улиц и вести на нём свою карту путешествий.</p><p class="cta" style="margin-bottom:0"><a class="btn" href="/app/">Открыть глобус</a><a class="btn ghost" href="/kak-otmetit-posesennye-strany/">Как это работает</a></p></div>`;

    /* ---- questions ---- */
    const qa = [];
    qa.push([`Где находится ${co.ru}?`, `${esc(co.ru)} находится ${regionLoc(co)} (часть света — ${esc(part.ru)}). ${n ? `Сухопутные границы: ${andList(nb.map(o => esc(o.ru)))}.` : co.type === 'T' ? '' : 'Это островное государство без сухопутных границ.'}${cap ? ` Координаты ${co.type === 'T' ? 'главного города' : 'столицы'}: ${esc(coord(cap.lat, cap.lon))}` : ''}`.replace(/\s+/g, ' ').trim()]);
    qa.push([co.type === 'T' ? `Какой главный город у территории ${co.ru}?` : `Какая столица у ${k.gen} ${co.ru}?`, `${capitalSentence(co, esc(cap ? cap.ru : co.capRu))}${hasNote ? ' ' + esc(co.note) : ''}`]);
    if (n) qa.push([`С какими странами граничит ${co.ru}?`, `Сухопутная граница есть ${neighboursPhrase(n)}: ${andList(nb.map(o => esc(o.ru)))}.${BORDER_NOTES[co.cc] ? ' ' + esc(BORDER_NOTES[co.cc]) : ''}`]);
    else qa.push([`Есть ли у ${k.gen} ${co.ru} сухопутные границы?`, `Нет: это остров или группа островов, поэтому сухопутных границ с другими странами нет.`]);
    qa.push([`К какой части света относится ${co.ru}?`, `${esc(co.ru)} относится к части света «${esc(part.ru)}»${regionName(co) === part.ru ? '' : `, регион — ${esc(regionName(co))}`}.${co.note && /Европ|Ази|Африк/.test(co.note) && ['RU', 'KZ', 'AM', 'AZ', 'CY', 'GE', 'TR', 'EG'].includes(co.cc) ? ' ' + esc(co.note) : ''}`]);
    qa.push([`Как отметить ${co.ru} на глобусе?`, `Откройте глобус «Мой глобус», войдите под ником (придумайте ник и пароль: по ним глобус открывается на любом устройстве) и введите «${esc(co.ru)}» в поиск. ${co.type === 'S' ? 'Страна' : 'Место'} подсветится штриховкой своего цвета.`]);

    /* ---- more ---- */
    const sameRegion = model.countries.filter(o => o.region === co.region && o !== co).slice(0, 14);
    const more = `<h2>Смотрите также</h2><ul class="chips">${sameRegion.map(o => `<li>${a(countryPath(o), o.ru)}</li>`).join('')}</ul><p class="note">Все страны части света «${esc(part.ru)}» — ${a(partPath(co.part), 'на отдельной странице')}. Общая карта: ${a('/karta-mira/', 'карта мира со странами')}, ${a('/stolicy-stran-mira/', 'столицы стран мира')}.</p>`;

    const body = `<h1>${esc(co.ru)} на карте мира</h1><p class="sub">${esc(part.ru)}${regionName(co) === part.ru ? '' : ' · ' + esc(regionName(co))}</p>${answer}${fig}${facts}${note}${nbBlock}${cityBlock}${cta}${faqHtml(qa)}${more}`;

    /* ---- title, description, data for search engines ---- */
    const tail = n ? 'столица, соседи, города' : 'столица и города';
    const title = fit([`${co.ru} на карте мира: ${tail}`, `${co.ru} на карте: ${tail}`, `${co.ru} на карте мира`], 60);
    let desc = `Где находится ${co.ru}: ${placeLabel(co, part)}. ${co.type === 'T' ? 'Главный город' : 'Столица'} — ${cap ? cap.ru : co.capRu}.`;
    if (n) { const names = mainNeighbours(co, nb).map(o => o.ru); const nbs = ' Соседи: ' + fewNames(names, 4) + '.'; if (names.length && (desc + nbs).length < 135) desc += nbs; }
    else if (co.type !== 'T') desc += ' Островное государство.';
    for (const extra of [' Карта страны, города и отметка на глобусе.', ' Карта и города.']) if ((desc + extra).length <= 155) { desc += extra; break; }

    const [clon, clat] = centre(mainParts(co.feats, cap ? [cap.lon, cap.lat] : null, isTiny(co)));
    const place = { '@type': co.type === 'T' ? 'AdministrativeArea' : 'Country', '@id': url + '#place', name: co.ru, alternateName: [co.en, ...co.also], url, geo: { '@type': 'GeoCoordinates', latitude: +clat.toFixed(3), longitude: +clon.toFixed(3) }, containedInPlace: { '@type': 'Continent', name: part.ru } };
    if (cap && chosen.has(cap)) place.containsPlace = { '@id': site + `/goroda/${cap.slug}/#place` };
    const graph = [
      { '@type': 'WebPage', '@id': url + '#page', url, name: title, description: desc, inLanguage: 'ru', isPartOf: { '@id': site + '/#site' }, about: { '@id': url + '#place' }, dateModified: CONTENT_DATE, breadcrumb: { '@id': url + '#crumbs' } },
      place, faqNode(url, qa),
    ];
    pages.push({ path, title, description: desc, body, graph, crumbs: [{ name: 'Главная', path: '/' }, { name: 'Страны', path: '/strany/' }, { name: part.ru, path: partPath(co.part) }, { name: co.ru, path }], kind: 'country', co });
  });
  return pages;
}
