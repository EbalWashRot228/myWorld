// Reads the hand-checked country table and the city lists that the globe uses.
import { readFileSync } from 'node:fs';

export const PARTS = {
  EU: { ru: 'Европа', slug: 'evropa', where: 'Европе' },
  AS: { ru: 'Азия', slug: 'aziya', where: 'Азии' },
  AF: { ru: 'Африка', slug: 'afrika', where: 'Африке' },
  NA: { ru: 'Северная Америка', slug: 'severnaya-amerika', where: 'Северной Америке' },
  SA: { ru: 'Южная Америка', slug: 'yuzhnaya-amerika', where: 'Южной Америке' },
  OC: { ru: 'Океания', slug: 'okeaniya', where: 'Океании' },
};
export const REGIONS = {
  neur: ['Северная Европа', 'Северной Европе'], eeur: ['Восточная Европа', 'Восточной Европе'],
  seur: ['Южная Европа', 'Южной Европе'], weur: ['Западная Европа', 'Западной Европе'],
  casia: ['Центральная Азия', 'Центральной Азии'], easia: ['Восточная Азия', 'Восточной Азии'],
  seasia: ['Юго-Восточная Азия', 'Юго-Восточной Азии'], ssasia: ['Южная Азия', 'Южной Азии'], wasia: ['Западная Азия', 'Западной Азии'],
  nafr: ['Северная Африка', 'Северной Африке'], eafr: ['Восточная Африка', 'Восточной Африке'], cafr: ['Центральная Африка', 'Центральной Африке'],
  safr: ['Южная Африка', 'Южной Африке'], wafr: ['Западная Африка', 'Западной Африке'],
  namer: ['Северная Америка', 'Северной Америке'], camer: ['Центральная Америка', 'Центральной Америке'], carib: ['Карибский бассейн', 'Карибском бассейне'],
  samer: ['Южная Америка', 'Южной Америке'],
  anz: ['Австралия и Новая Зеландия', 'Австралии и Новой Зеландии'], mela: ['Меланезия', 'Меланезии'], micro: ['Микронезия', 'Микронезии'], poly: ['Полинезия', 'Полинезии'],
};

const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's',
  т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export function slugify(text) {
  const s = [...text.toLowerCase()].map(ch => TR[ch] ?? ch).join('');
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’ʻ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
export const flag = cc => String.fromCodePoint(127397 + cc.charCodeAt(0), 127397 + cc.charCodeAt(1));
export const unE = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[’'ʻ]/g, '').replace(/\s+/g, ' ').trim();

export function loadCountries(file) {
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const p = line.split('|');
    if (p.length !== 10) throw new Error('bad row: ' + line);
    const [cc, type, part, region, ru, en, capRu, capEn, also, note] = p;
    out.push({ cc, type, part, region, ru, en, capRu, capEn, also: also ? also.split(',').map(s => s.trim()) : [], note, slug: slugify(ru), flag: flag(cc) });
  }
  const seen = new Set();
  for (const c of out) { if (seen.has(c.slug)) throw new Error('duplicate slug ' + c.slug); seen.add(c.slug); }
  return out;
}

// curated.tsv rows: ru|en|CC|lat|lon|aliases ; cities.json rows: [name, cc, lat, lon, popThousands]
export function loadCurated(file) {
  return readFileSync(file, 'utf8').split('\n').map(s => s.trim()).filter(l => l && !l.startsWith('#')).map(l => {
    const p = l.split('|');
    return { ru: p[0], en: p[1], cc: p[2], lat: +p[3], lon: +p[4], aliases: p[5] ? p[5].split(',').map(s => s.trim()) : [] };
  }).filter(c => /^[A-Z]{2}$/.test(c.cc) && Number.isFinite(c.lat));
}
export const loadWorldCities = file => JSON.parse(readFileSync(file, 'utf8')).map(([name, cc, lat, lon, pop]) => ({ name, cc, lat, lon, pop }));
