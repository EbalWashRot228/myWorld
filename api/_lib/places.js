// Места: проверяем всё, что пришло от браузера, и оставляем только известные поля.
const text = (v, max) => (typeof v === 'string' ? v.normalize('NFC').replace(/[\p{C}<>]/gu, '').trim().slice(0, max) : '');

export function cleanPlaces(list) {
  if (!Array.isArray(list) || list.length > 2000) return null;
  const out = [], ids = new Set();
  for (const p of list) {
    if (!p || typeof p !== 'object') return null;
    const city = text(p.city, 120);
    const lat = p.lat, lon = p.lon;
    if (!city || typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const id = typeof p.id === 'string' && /^[\w.:-]{1,60}$/.test(p.id) ? p.id : null;
    if (!id) return null;
    if (ids.has(id)) continue;
    ids.add(id);
    out.push({
      id, city, country: text(p.country, 120),
      cc: typeof p.cc === 'string' && /^[A-Za-z]{2}$/.test(p.cc) ? p.cc.toUpperCase() : '',
      lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4,
      at: Number.isFinite(p.at) && p.at > 0 && p.at < 4e12 ? Math.round(p.at) : 0,
    });
  }
  return out;
}

export function tally(places) {
  return { cities: places.length, countries: new Set(places.map(p => p.cc).filter(Boolean)).size };
}

export function parsePlaces(textJson) {
  try { const v = JSON.parse(textJson); return Array.isArray(v) ? v : []; } catch { return []; }
}
