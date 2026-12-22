// renders a few maps into /tmp/gallery.html to look at them
import { readFileSync, writeFileSync } from 'node:fs';
import { loadWorld } from '../lib/topo.mjs';
import { indexWorld, countryMap, worldMap, cityMap } from '../lib/maps.mjs';
import { loadCountries, loadCurated } from '../lib/data.mjs';
const num = JSON.parse(readFileSync('data/num2cc.json', 'utf8'));
const world = loadWorld('app/world.json', Object.fromEntries(Object.entries(num).map(([cc, n]) => [n, cc])));
indexWorld(world);
const countries = loadCountries('data/countries.tsv'), curated = loadCurated('data/curated.tsv');
const want = process.argv.slice(2).length ? process.argv.slice(2) : ['VN', 'RU', 'US', 'FR', 'NO', 'ID', 'MV', 'VA', 'NZ', 'JP', 'KI', 'GR'];
const tiny = new Set(['MV', 'VA', 'KI', 'MC', 'SM', 'LI', 'SG', 'MT', 'AD', 'SC', 'KM', 'TV', 'NR', 'MH', 'FM', 'PW', 'TO', 'WS', 'AG', 'BB', 'DM', 'GD', 'KN', 'LC', 'VC', 'BH', 'CV', 'ST', 'MU', 'BM', 'AW', 'CW', 'GU', 'HK', 'MO', 'FO', 'PF']);
let html = '<meta charset=utf-8><style>body{background:#0b0d12;color:#e9ecf3;font:14px sans-serif;margin:10px}.g{display:grid;grid-template-columns:1fr 1fr;gap:14px}.sea{fill:#0e1420}.nb{fill:#1a2130;stroke:#2c3548;stroke-width:.6}.me{fill:rgba(255,207,106,.24);stroke:#ffcf6a;stroke-width:1.1}.land{fill:#1d2535;stroke:#2f3a50;stroke-width:.5}.dot{fill:#ffcf6a}.isl{fill:#ffcf6a;opacity:.85}.cap{fill:#fff}.ring{fill:none;stroke:#ffcf6a;stroke-width:1.5}.lbl{font:600 12.5px sans-serif;fill:#e9ecf3;paint-order:stroke;stroke:#0e1420;stroke-width:3px}.capl{font-weight:800;fill:#ffd98a}.halo{fill:rgba(255,207,106,.22)}.scale path{fill:none;stroke:#9aa4b5}.scale text{fill:#9aa4b5;font:11px sans-serif}svg{width:100%;height:auto}</style><div class=g>';
const t0 = Date.now();
for (const cc of want) {
  const c = countries.find(x => x.cc === cc);
  const feats = world.features.filter(f => f.cc === cc);
  const others = world.features.filter(f => f.cc !== cc);
  const cities = curated.filter(x => x.cc === cc).slice(0, 7).map(x => ({ x: x.lon, y: x.lat, text: x.ru, cap: x.ru === c.capRu }));
  const cap = curated.find(x => x.cc === cc && x.ru === c.capRu);
  html += `<div><b>${c.ru}</b>` + countryMap(world, { feats, others, cities, capital: cap ? { lon: cap.lon, lat: cap.lat } : null, tiny: tiny.has(cc), label: c.ru, desc: 'test', uid: 'g' + cc }) + '</div>';
}
console.log('time', Date.now() - t0, 'ms');
const links = new Map(countries.map(c => [c.cc, { href: '/strany/' + c.slug + '/', title: c.ru }]));
const wm = worldMap(world, { links, label: 'Мир', desc: 'x', uid: 'wm' });
html += `</div><h3>world ${wm.svg.length} bytes</h3>` + wm.svg;
const sochi = curated.find(x => x.ru === 'Сочи');
const ru = world.features.filter(f => f.cc === 'RU'), geo = world.features.filter(f => f.cc === 'GE');
html += '<h3>city</h3>' + cityMap(world, { feats: [...ru.map(f => ({ f, here: true })), ...geo.map(f => ({ f, here: false }))], lat: sochi.lat, lon: sochi.lon, radiusKm: 150, near: curated.filter(x => x.cc === 'RU' || x.cc === 'GE'), name: 'Сочи', label: 'Сочи на карте', desc: 'x', uid: 'cm' });
writeFileSync('/tmp/gallery.html', html);
console.log('world svg bytes', wm.svg.length);
