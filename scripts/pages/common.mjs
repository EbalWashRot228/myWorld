// Small helpers shared by the page generators: urls, grammar-safe phrases, titles.
import { esc, plural, kmText, km } from '../lib/util.mjs';
import { PARTS, REGIONS, slugify } from '../lib/data.mjs';
import { CONTENT_DATE } from '../lib/config.mjs';
import { faqNode } from '../lib/shell.mjs';

export const TINY_EXTRA = new Set(['MV', 'KI', 'MH', 'FM', 'TV', 'NR', 'PW', 'TO', 'WS', 'SC', 'KM', 'CV', 'ST', 'BS', 'PF', 'MU']);
export const isTiny = co => co.areaKm2 < 3000 || TINY_EXTRA.has(co.cc);
export const LANDLOCKED = new Set('AF AD AM AT AZ BY BT BO BW BF BI CF TD CZ SZ ET HU KZ XK KG LA LS LI LU MW ML MD MN NP NE MK PY RW SM RS SK SS CH TJ TM UG UZ VA ZM ZW'.split(' '));
export const CASPIAN = new Set(['KZ', 'AZ', 'TM']);
export const BORDER_NOTES = {
  FR: 'Границы с Бразилией и Суринамом проходят по Французской Гвиане — заморскому региону Франции в Южной Америке.',
  RU: 'Границы с Польшей и Литвой проходят по Калининградской области, которая отделена от остальной России.',
  ES: 'Сухопутная граница с Марокко есть у испанских городов Сеута и Мелилья на африканском берегу.',
};

export const countryPath = c => `/strany/${c.slug}/`;
export const partPath = p => `/strany/${PARTS[p].slug}/`;
export const a = (href, text, extra = '') => `<a href="${href}"${extra}>${esc(text)}</a>`;
// "A, B и C"
export const andList = arr => arr.length < 2 ? arr.join('') : arr.slice(0, -1).join(', ') + ' и ' + arr[arr.length - 1];
export const fit = (opts, max) => opts.find(o => o.length <= max) || opts[opts.length - 1];
export const groupBy = (arr, f) => { const m = new Map(); for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
export const byRu = (x, y) => x.ru.localeCompare(y.ru, 'ru');

// the words that change with the kind of place; the name itself always stays in the nominative case
export function kind(co) {
  if (co.type === 'S') return { gen: 'страны', loc: 'в стране', noun: 'государство', cityIn: 'в стране' };
  if (co.type === 'O') return { gen: 'государства', loc: 'в государстве', noun: 'государство-наблюдатель ООН', cityIn: 'в государстве' };
  return { gen: 'территории', loc: 'на территории', noun: 'территория', cityIn: 'на территории' };
}
export function regionLoc(co) {
  if (co.region === 'anz') return 'в Океании';
  return 'в ' + REGIONS[co.region][1];
}
// «Южная Америка» is both a part of the world and a region: say it once
export const placeLabel = (co, part) => regionName(co) === part.ru ? part.ru : `${part.ru}, ${regionName(co)}`;
// the first few names, then «и другие» (never «и Х и др.»)
export const fewNames = (names, max = 4) => names.length <= max ? andList(names) : names.slice(0, max).join(', ') + ' и другие';
// neighbours worth naming in a snippet: the ones across the border on the same land (not across the sea via an overseas region)
export const OVERSEAS = { FR: ['BR', 'SR'], ES: ['MA'] };
export const mainNeighbours = (co, nb) => nb.filter(o => !(OVERSEAS[co.cc] || []).includes(o.cc));
export const regionName = co => co.region === 'anz' ? 'Австралия и Новая Зеландия' : REGIONS[co.region][0];
export const statusText = co => co.type === 'S' ? 'член ООН' : co.type === 'O' ? 'государство-наблюдатель при ООН' : 'территория или государство с оспариваемым статусом, не член ООН';
export const neighboursPhrase = n => `с ${n} ${plural(n, 'страной', 'странами', 'странами')}`;
export const cityWord = n => plural(n, 'город', 'города', 'городов');

// the capital sentence, with the few countries that need more than "Столица — X"
export function capitalSentence(co, capHtml) {
  if (co.cc === 'NR') return 'Официальной столицы у страны нет: правительственные учреждения находятся в округе Ярен.';
  if (co.type === 'T') return `Главный город — ${capHtml}.`;
  return `Столица — ${capHtml}.`;
}
// the cities nearest to a point, from the places the globe knows by name
export function nearest(model, c, k, maxKm = 1000) {
  const out = [];
  for (const x of model.curated) {
    if (x === c || x.bad || !x.twin || x.resort) continue;
    if (Math.abs(x.lat - c.lat) > maxKm / 100) continue;
    const d = km(c.lat, c.lon, x.lat, x.lon);
    if (d < 1.5 || d > maxKm) continue;   // same place under another name
    out.push({ c: x, d });
  }
  return out.sort((p, q) => p.d - q.d).slice(0, k);
}
// a plain content page with its WebPage data (and the questions, when there are any)
export const mkPage = (site, path, title, description, body, crumbs, qa, extra = []) => {
  const url = site + path;
  const graph = [{ '@type': 'WebPage', '@id': url + '#page', url, name: title, description, inLanguage: 'ru', isPartOf: { '@id': site + '/#site' }, dateModified: CONTENT_DATE, breadcrumb: { '@id': url + '#crumbs' } }, ...extra];
  if (qa && qa.length) graph.push(faqNode(url, qa));
  return { path, title, description, body, graph, crumbs };
};
export const dateRu = d => d.split('-').reverse().join('.');
export { esc, plural, kmText, slugify, PARTS };
