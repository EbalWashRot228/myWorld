// Puts the data together: countries with neighbours and cities, and the set of cities that get a page of their own.
import { readFileSync } from 'node:fs';
import { loadWorld } from './topo.mjs';
import { indexWorld } from './maps.mjs';
import { loadCountries, loadCurated, loadWorldCities, unE, slugify, PARTS, REGIONS } from './data.mjs';
import { km } from './util.mjs';

const latin = s => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
// places in disputed or contested areas get no page of their own (they can still be found on the globe)
const CRIMEA = p => p.lat > 44.3 && p.lat < 46.3 && p.lon > 32.4 && p.lon < 36.7;
const NO_PAGE = new Set(['Сухум', 'Сухуми', 'Цхинвал', 'Гагра', 'Пицунда', 'Тирасполь', 'Бендеры', 'Донецк', 'Луганск', 'Горловка', 'Макеевка', 'Ханкенди', 'Степанакерт']);
// places in the list that are islands, regions, parks or resorts rather than cities: they never get a city page
const NOT_CITIES = new Set(('Сванетия,Алтай,Карелия,Тенерифе,Гоа,Менорка,Фуэртевентура,Лансароте,Самуи,Каппадокия,Бруней,Тенерифе-Лос-Кристианос,Санторини,Сардиния,Сицилия,Крит,Закинф,'
  + 'Кефалония,Миконос,Парос,Наксос,Лефкада,Кос,Самос,Гозо,Капри,Рюген,Зильт,Балатон,Метеоры,Ситония,Халкидики,Мёртвое море,Масаи-Мара,Серенгети,Галапагосы,Мачу-Пикчу,Гранд-Каньон,'
  + 'Чичен-Ица,Вади-Рам,Нуса-Пенида,Гили-Траванган,Ко-Чанг,Ко-Пханган,Ко-Тао,Пхи-Пхи,Ко-Липе,Ко-Ланта,Ольхон,Кижи,Валаам,Соловки,Эльбрус,Домбай,Роза Хутор,Красная Поляна,Байконур,'
  + 'Плитвицкие озёра,Нойшванштайн,Чинкве-Терре,Мон-Сен-Мишель,Бора-Бора,Сиаргао,Нуса-Дуа,Улувату,Кайо-Коко,Кайо-Санта-Мария,Боракай,Мауи,Бали,Кувейт,Хаконе,Банф,Уистлер,Гудаури,Казбеги').split(','));

export function buildModel(root) {
  const num = JSON.parse(readFileSync(root + '/data/num2cc.json', 'utf8'));
  const world = loadWorld(root + '/app/world.json', Object.fromEntries(Object.entries(num).map(([cc, n]) => [n, cc])));
  indexWorld(world);
  const countries = loadCountries(root + '/data/countries.tsv');
  const curated = [...loadCurated(root + '/data/curated.tsv'), ...loadCurated(root + '/data/extra-cities.tsv')];
  const towns = loadWorldCities(root + '/app/cities.json');
  const byCode = new Map(countries.map(c => [c.cc, c]));
  const featsOf = new Map();
  world.features.forEach(f => { if (f.cc) { if (!featsOf.has(f.cc)) featsOf.set(f.cc, []); featsOf.get(f.cc).push(f); } });

  // towns by one-degree cell and country
  const cell = new Map();
  for (const t of towns) { const k = t.cc + ':' + Math.floor(t.lat) + ':' + Math.floor(t.lon); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(t); }
  const townsNear = (cc, lat, lon) => {
    const out = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of cell.get(cc + ':' + (Math.floor(lat) + a) + ':' + (Math.floor(lon) + b)) || []) out.push(t);
    return out;
  };

  // curated places: find the world-list town of the same name, it tells that the place is a city and gives a size to sort by
  const tourist = new Set();
  let inResorts = false;
  for (const l of readFileSync(root + '/data/curated.tsv', 'utf8').split('\n')) {
    if (l.startsWith('#')) { inResorts = /курорты/.test(l); continue; }
    if (inResorts && l.trim()) tourist.add(l.split('|')[0]);
  }
  for (const c of curated) {
    const names = new Set([unE(c.ru), ...c.aliases.map(unE)]), lat = new Set([latin(c.en)]);
    let pop = 0, twin = false, nearest = null, nd = 1e9;
    for (const t of townsNear(c.cc, c.lat, c.lon)) {
      const d = km(c.lat, c.lon, t.lat, t.lon);
      if (d > 60) continue;
      if (names.has(unE(t.name)) || lat.has(latin(t.name))) { twin = true; pop = Math.max(pop, t.pop || 0); }
      else if (d < nd && (t.pop || 0) >= 10) { nd = d; nearest = t; }
    }
    // spelled differently in the two lists (Кишинёв / Кишинэу): a sizeable town right there is the same city
    if (!twin && nearest && nd < 10 && !NOT_CITIES.has(c.ru)) { twin = true; pop = nearest.pop || 0; }
    c.pop = pop; c.twin = twin; c.resort = tourist.has(c.ru);
    c.bad = CRIMEA(c) || NO_PAGE.has(c.ru) || NOT_CITIES.has(c.ru);
  }
  // capitals that only the world list has: take them from there
  for (const c of countries) {
    if (curated.some(x => x.cc === c.cc && (unE(x.ru) === unE(c.capRu) || latin(x.en) === latin(c.capEn) || x.aliases.some(a => unE(a) === unE(c.capRu))))) continue;
    const t = towns.find(x => x.cc === c.cc && (unE(x.name) === unE(c.capRu) || latin(x.name) === latin(c.capEn)));
    if (!t) throw new Error('capital not found anywhere: ' + c.cc + ' ' + c.capRu);
    curated.push({ ru: c.capRu, en: c.capEn, cc: c.cc, lat: t.lat, lon: t.lon, aliases: [], pop: t.pop || 0, twin: true, resort: false, bad: false, synthetic: true });
  }
  const country = new Map();
  for (const c of countries) {
    const feats = featsOf.get(c.cc) || [];
    // neighbours: states that share a border arc with this country's polygons (territories are not listed for states)
    const nb = new Set();
    for (const f of feats) for (const { n } of f.next) { const o = world.features[n].cc; if (o && o !== c.cc && byCode.has(o)) nb.add(o); }
    c.neighbours = [...nb].map(cc => byCode.get(cc)).filter(o => c.type === 'T' || o.type !== 'T').sort((a, b) => a.ru.localeCompare(b.ru, 'ru'));
    c.feats = feats;
    c.areaKm2 = feats.reduce((s, f) => s + f.parts.reduce((t, p) => t + p.area, 0), 0) * 12370;
    country.set(c.cc, c);
  }
  // cities per country, the biggest first; cities that are certainly cities come first
  for (const c of countries) {
    c.capital = curated.find(x => x.cc === c.cc && (unE(x.ru) === unE(c.capRu) || latin(x.en) === latin(c.capEn) || x.aliases.some(a => unE(a) === unE(c.capRu)))) || null;
    if (c.capital) {
      // the table's spelling wins for the capital; a capital is always a city that has a page
      if (c.capital.ru !== c.capRu) { c.capital.aliases.push(c.capital.ru); c.capital.ru = c.capRu; }
      c.capital.bad = false; c.capital.twin = true; c.capital.resort = false;
    }
    const list = curated.filter(x => x.cc === c.cc && !x.bad);
    c.cityList = list.filter(x => x.twin && !x.resort).sort((a, b) => b.pop - a.pop || a.ru.localeCompare(b.ru, 'ru'));
    c.townCount = towns.filter(t => t.cc === c.cc).length;
  }
  return { world, countries, byCode, curated, towns, tourist, PARTS, REGIONS };
}

// Which cities get a page: capitals, the biggest cities of every country and the very big cities elsewhere
// city-states: the "city" and the country are one place, the country page already says everything
const CITY_STATES = new Set(['SG', 'VA', 'MC', 'MO', 'HK', 'SM']);
export function pickCityPages(model) {
  const chosen = new Map();
  const add = (c, why) => { if (c && !(CITY_STATES.has(c.cc) && c.ru === model.byCode.get(c.cc).ru) && !chosen.has(c)) chosen.set(c, why); };
  for (const co of model.countries) {
    if (co.capital && !co.capital.bad) add(co.capital, 'capital');
    co.cityList.slice(0, 6).forEach(c => add(c, 'top'));
  }
  for (const c of model.curated) if (!c.bad && c.twin && c.pop >= 1500) add(c, 'big');
  return chosen;
}

// Url names for the city pages; the same name in two countries gets the country code added
export function citySlugs(chosen, slugify) {
  const groups = new Map();
  for (const c of chosen.keys()) { const s = slugify(c.ru) || slugify(c.en); if (!groups.has(s)) groups.set(s, []); groups.get(s).push(c); }
  const used = new Set();
  for (const [s, list] of groups) {
    list.forEach((c, i) => {
      let slug = list.length > 1 ? s + '-' + c.cc.toLowerCase() : s;
      while (used.has(slug)) slug += '-' + (i + 2);
      used.add(slug); c.slug = slug;
    });
  }
}
