import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const ldJson = obj => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const written = new Map();
export function out(root, rel, content) {
  const file = root + '/' + rel;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  written.set(rel, Buffer.byteLength(content));
}
export const stats = () => ({ files: written.size, bytes: [...written.values()].reduce((a, b) => a + b, 0), list: written });

const D2R = Math.PI / 180;
export function km(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * D2R, dLon = (lon2 - lon1) * D2R;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}
export const num = (x, d = 1) => x.toFixed(d).replace('.', ',');
export function coord(lat, lon) {
  return `${num(Math.abs(lat), 2)}° ${lat >= 0 ? 'с. ш.' : 'ю. ш.'}, ${num(Math.abs(lon), 2)}° ${lon >= 0 ? 'в. д.' : 'з. д.'}`;
}
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  return b === 1 ? one : many;
}
export const round = (x, k = 10) => Math.round(x * k) / k;
// "около 1 200 км"
export function kmText(v) {
  const r = v < 20 ? Math.max(1, Math.round(v)) : v < 200 ? Math.round(v / 5) * 5 : v < 2000 ? Math.round(v / 10) * 10 : Math.round(v / 50) * 50;
  return String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + '\u00a0км';
}
export const list = (arr, sep = ', ') => arr.join(sep);
export const trim = (s, n) => s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1)).replace(/[,;:\s—-]+$/, '') + '…';
