import { buildModel, pickCityPages } from '../lib/model.mjs';
const m = buildModel('.');
const pages = pickCityPages(m);
console.log('curated', m.curated.length, 'with twin', m.curated.filter(c => c.twin).length, 'resort', m.curated.filter(c => c.resort).length, 'bad', m.curated.filter(c => c.bad).length);
console.log('city pages', pages.size, [...pages.values()].reduce((a, w) => (a[w] = (a[w] || 0) + 1, a), {}));
console.log('S/O without neighbours:', m.countries.filter(c => c.type !== 'T' && !c.neighbours.length).map(c => c.cc).join(' '));
console.log('countries without capital entry:', m.countries.filter(c => !c.capital).map(c => c.cc + ':' + c.capRu).join(' '));
console.log('countries with no cities:', m.countries.filter(c => !c.cityList.length).map(c => c.cc).join(' '));
for (const cc of ['VN', 'RU', 'GE', 'UA', 'MD', 'TH', 'MV']) { const c = m.byCode.get(cc); console.log(cc, c.cityList.slice(0, 6).map(x => x.ru + ':' + x.pop).join(', '), '| area', Math.round(c.areaKm2)); }
console.log('areas (smallest):', m.countries.map(c => [c.cc, Math.round(c.areaKm2)]).sort((a, b) => a[1] - b[1]).slice(0, 40).map(x => x.join(':')).join(' '));
