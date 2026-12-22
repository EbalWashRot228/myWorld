import { loadWorld } from '../lib/topo.mjs';
import { loadCountries, loadCurated, loadWorldCities, unE } from '../lib/data.mjs';
import { readFileSync } from 'node:fs';
const num = JSON.parse(readFileSync('data/num2cc.json', 'utf8'));
const numToCc = Object.fromEntries(Object.entries(num).map(([cc, n]) => [n, cc]));
const world = loadWorld('app/world.json', numToCc);
const countries = loadCountries('data/countries.tsv');
const curated = loadCurated('data/curated.tsv');
const towns = loadWorldCities('app/cities.json');
const byCc = new Map(); world.features.forEach((f, n) => { if (f.cc) { if (!byCc.has(f.cc)) byCc.set(f.cc, []); byCc.get(f.cc).push(n); } });
const ru = new Intl.DisplayNames(['ru'], { type: 'region' });
console.log('--- names that differ from Intl (for a human look):');
console.log(countries.filter(c => { const n = ru.of(c.cc).replace(/\s*\(САР\)/, ''); return n !== c.ru; }).map(c => `${c.cc} ${c.ru} | ${ru.of(c.cc)}`).join('\n'));
console.log('--- no polygon:', countries.filter(c => !byCc.has(c.cc)).map(c => c.cc).join(' '));
console.log('--- polygons without a row in the table:', [...byCc.keys()].filter(cc => !countries.some(c => c.cc === cc)).join(' '));
console.log('--- capitals not found among cities (curated by name, then world list by name):');
const miss = [];
for (const c of countries) {
  const k = unE(c.capRu);
  const hit = curated.find(x => x.cc === c.cc && (unE(x.ru) === k || x.aliases.some(a => unE(a) === k)))
    || towns.find(x => x.cc === c.cc && unE(x.name) === k);
  if (!hit) miss.push(`${c.cc} ${c.capRu}`);
}
console.log(miss.join(', '));
const name = n => { const f = world.features[n]; return f.cc || f.name; };
for (const cc of ['DE', 'FR', 'RU', 'ES', 'CN', 'IN', 'VN', 'MV', 'LS', 'CL', 'KR', 'GB', 'US', 'TR', 'NL']) {
  const ns = new Set();
  for (const n of byCc.get(cc) || []) for (const { n: m } of world.features[n].next) { const x = name(m); if (x !== cc) ns.add(x); }
  console.log(cc, [...ns].join(' '));
}
