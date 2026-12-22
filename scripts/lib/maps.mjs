// Draws small SVG maps from the world TopoJSON: the whole world, one country with its neighbours, or the surroundings of a city.
import { ringLonLat } from './topo.mjs';
import { esc, km, round } from './util.mjs';

const D = Math.PI / 180, ER = 6371;

/* ---------- projections: both return [x, y] with y pointing up, in units of the Earth radius ---------- */
export function naturalEarth(lon, lat) {
  const l = lon * D, p = lat * D, p2 = p * p, p4 = p2 * p2;
  return [l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4))),
    p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)))];
}
export function laea(lon0, lat0) {
  const l0 = lon0 * D, p0 = lat0 * D, sp0 = Math.sin(p0), cp0 = Math.cos(p0);
  return (lon, lat) => {
    const dl = lon * D - l0, p = lat * D, sp = Math.sin(p), cp = Math.cos(p), cdl = Math.cos(dl);
    const den = 1 + sp0 * sp + cp0 * cp * cdl;
    if (den < 1e-6) return null;
    const k = Math.sqrt(2 / den);
    return [k * cp * Math.sin(dl), k * (cp0 * sp - sp0 * cp * cdl)];
  };
}

export function mercator(lon0) {
  return (lon, lat) => {
    const dl = (((lon - lon0 + 540) % 360) + 360) % 360 - 180, phi = Math.max(-85, Math.min(85, lat)) * D;
    return [dl * D, Math.log(Math.tan(Math.PI / 4 + phi / 2))];
  };
}

/* ---------- facts about every polygon, worked out once ---------- */
export function indexWorld(world) {
  for (const f of world.features) {
    f.parts = f.polys.map(poly => {
      const ring = ringLonLat(world.arcs, poly[0]);
      let a = 0, cx = 0, cy = 0, minLon = 181, maxLon = -181, minLat = 91, maxLat = -91;
      for (let i = 0; i < ring.length; i++) {
        const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
        const cr = x0 * y1 - x1 * y0;
        a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
        if (x0 < minLon) minLon = x0; if (x0 > maxLon) maxLon = x0; if (y0 < minLat) minLat = y0; if (y0 > maxLat) maxLat = y0;
      }
      a /= 2;
      const lon = a ? cx / (6 * a) : ring[0][0], lat = a ? cy / (6 * a) : ring[0][1];
      const area = Math.abs(a) * Math.cos(lat * D);
      const clon = (minLon + maxLon) / 2, clat = (minLat + maxLat) / 2;
      const rad = Math.max(km(clat, clon, minLat, minLon), km(clat, clon, maxLat, maxLon), km(clat, clon, minLat, maxLon), km(clat, clon, maxLat, minLon));
      return { poly, lon, lat, area, bb: [minLon, minLat, maxLon, maxLat], clon, clat, rad };
    });
  }
}

// the middle of a set of polygons as a longitude and latitude (area-weighted mean of 3D vectors)
export function centre(parts) {
  let x = 0, y = 0, z = 0;
  for (const p of parts) {
    const w = Math.sqrt(p.area) + 1e-9, la = p.lat * D, lo = p.lon * D;
    x += w * Math.cos(la) * Math.cos(lo); y += w * Math.cos(la) * Math.sin(lo); z += w * Math.sin(la);
  }
  return [Math.atan2(y, x) / D, Math.atan2(z, Math.hypot(x, y)) / D];
}

// Which polygons decide the framing of a country's map: the biggest, big siblings, and everything near the reference place.
export function mainParts(features, ref, tiny) {
  const parts = features.flatMap(f => f.parts);
  const big = parts.reduce((a, b) => (b.area > a.area ? b : a), parts[0]);
  const here = ref || [big.lon, big.lat];
  const reach = tiny ? 3000 : 1200;
  const main = parts.filter(p => p === big || p.area >= big.area * 0.2 || (p.area >= big.area * 0.002 || tiny) && km(p.lat, p.lon, here[1], here[0]) <= reach);
  // a country cut by the date line (Russia, Fiji): the piece on the other side belongs to the picture too
  const east = main.some(p => p.bb[2] >= 179.9), west = main.some(p => p.bb[0] <= -179.9);
  for (const p of parts) {
    if (main.includes(p)) continue;
    if ((east && p.bb[0] <= -179.9 && p.area >= big.area * 0.002) || (west && p.bb[2] >= 179.9 && p.area >= big.area * 0.002)) main.push(p);
  }
  return main;
}

/* ---------- simplifying and writing paths ---------- */
function simplify(pts, tol) {
  const n = pts.length;
  if (n < 3) return pts;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]], t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[a][0], ay = pts[a][1], dx = pts[b][0] - ax, dy = pts[b][1] - ay, len2 = dx * dx + dy * dy;
    let max = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0], py = pts[i][1];
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + t * dx - px, qy = ay + t * dy - py, d2 = qx * qx + qy * qy;
      if (d2 > max) { max = d2; at = i; }
    }
    if (max > t2 && at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out;
}
const tok = v => { let s = (Math.round(v * 10) / 10).toString(); if (s.startsWith('0.')) s = s.slice(1); else if (s.startsWith('-0.')) s = '-' + s.slice(2); return s === '-0' ? '0' : s; };
function ringD(pts) {
  if (pts.length < 3) return '';
  let px = Math.round(pts[0][0] * 10), py = Math.round(pts[0][1] * 10), d = 'M' + tok(px / 10) + ' ' + tok(py / 10) + 'l', last = '';
  for (let i = 1; i < pts.length; i++) {
    const x = Math.round(pts[i][0] * 10), y = Math.round(pts[i][1] * 10);
    if (x === px && y === py) continue;
    for (const v of [(x - px) / 10, (y - py) / 10]) { const t = tok(v); d += (last && t[0] !== '-' ? ' ' : '') + t; last = t; }
    px = x; py = y;
  }
  return last ? d + 'z' : '';
}

export class Painter {
  // toPx(lon, lat) -> [x, y] in pixels or null; view = [width, height]
  constructor(world, toPx, view, tol = 0.4) { this.world = world; this.toPx = toPx; this.view = view; this.tol = tol; this.cache = new Map(); this.margin = 30; this.wrap = 0; }
  arc(i) {
    let a = this.cache.get(i);
    if (!a) {
      const pts = [];
      for (const [lon, lat] of this.world.arcs[i]) { const p = this.toPx(lon, lat); if (p) pts.push(p); }
      this.cache.set(i, a = simplify(pts, this.tol));
    }
    return a;
  }
  ring(idxs) {
    const out = [];
    idxs.forEach((i, k) => { const a = i >= 0 ? this.arc(i) : this.arc(~i).slice().reverse(); for (let j = k === 0 ? 0 : 1; j < a.length; j++) out.push(a[j]); });
    return out;
  }
  // width, height and middle of a polygon in pixels
  size(part) {
    const outer = this.ring(part.poly[0]);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return [x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2];
  }
  // The path of one polygon, or '' when it lies outside the picture.
  // A ring that jumps across the map (it runs over the cut meridian) is either dropped (Mercator country maps)
  // or, with `split`, cut into pieces that are closed one by one along the edge of the map (the world maps).
  poly(part) {
    const outer = this.ring(part.poly[0]);
    const [W, H] = this.view, m = this.margin;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, px = null, jumps = 0;
    for (const [x, y] of outer) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (this.wrap && px !== null && Math.abs(x - px) > this.wrap / 2) jumps++;
      px = x;
    }
    if (this.wrap && outer.length > 1 && Math.abs(outer[0][0] - px) > this.wrap / 2) jumps++;
    if (jumps && !this.split) return '';
    if (jumps) return this.pieces(outer).filter(r => r.some(([x, y]) => x > -m && x < W + m && y > -m && y < H + m)).map(ringD).join('');
    if (x1 < -m || x0 > W + m || y1 < -m || y0 > H + m) return '';
    return part.poly.map((r, k) => ringD(k ? this.ring(r) : outer)).join('');
  }
  pieces(pts) {
    const n = pts.length, thr = this.wrap / 2;
    let first = -1;
    for (let i = 0; i < n; i++) if (Math.abs(pts[(i + 1) % n][0] - pts[i][0]) > thr) { first = i; break; }
    if (first < 0) return [pts];
    const start = (first + 1) % n, rot = pts.slice(start).concat(pts.slice(0, start)), out = [];
    let cur = [rot[0]];
    for (let i = 1; i < n; i++) { if (Math.abs(rot[i][0] - rot[i - 1][0]) > thr) { out.push(cur); cur = []; } cur.push(rot[i]); }
    out.push(cur);
    return out;
  }
}

// Keeps polygons that can touch the picture: a quick check on the sphere before any projecting
function maybeVisible(part, centreLL, radiusKm) { return km(centreLL[1], centreLL[0], part.clat, part.clon) - part.rad <= radiusKm; }

/* ---------- common svg pieces ---------- */
const svgOpen = (W, H, label, desc, uid, cls = 'map') =>
  `<svg class="${cls}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="${uid}t ${uid}d" xmlns="http://www.w3.org/2000/svg"><title id="${uid}t">${esc(label)}</title><desc id="${uid}d">${esc(desc)}</desc><rect class="sea" width="${W}" height="${H}" rx="18"/>`;

// the little labels on the map: they must not run into each other
function labels(items, W, H, fs = 12) {
  const boxes = [], out = [];
  for (const it of items) {
    const w = it.text.length * fs * 0.56 + 6, left = it.side === 'l';
    const x = it.x + (left ? -9 - w + 6 : 9), y = it.y + fs * 0.35;
    const b = [left ? x : x - 3, y - fs, left ? x + w : x + w - 3, y + 3];
    if (b[0] < 4 || b[2] > W - 4 || b[1] < 4 || b[3] > H - 4) continue;
    if (boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
    boxes.push(b);
    out.push(`<text class="lbl${it.cls ? ' ' + it.cls : ''}" x="${round(x, 10)}" y="${round(y, 10)}"${left ? ' text-anchor="start"' : ''}>${esc(it.text)}</text>`);
  }
  return out.join('');
}
const star = (x, y, r) => {
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; pts.push(round(x + rr * Math.cos(a), 10) + ',' + round(y + rr * Math.sin(a), 10)); }
  return `<polygon class="cap" points="${pts.join(' ')}"/>`;
};

/* ---------- the world ---------- */
// links: Map cc -> {href, title}; the extent is cropped to `crop` [minLon, minLat, maxLon, maxLat] in the world projection
export function worldMap(world, { links, mark = null, crop = null, lon0 = 0, width = 1000, label, desc, uid = 'w', minCls = 'land' }) {
  const shift = lon => { let l = lon - lon0; while (l > 180) l -= 360; while (l < -180) l += 360; return l; };
  const proj = (lon, lat) => { const p = naturalEarth(shift(lon), lat); return [p[0], p[1]]; };
  const win = crop || [-180, -58, 180, 84];
  // frame: the projected corners and edges of the window
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i <= 20; i++) for (const [lo, la] of [[win[0], win[1] + (win[3] - win[1]) * i / 20], [win[2], win[1] + (win[3] - win[1]) * i / 20], [win[0] + (win[2] - win[0]) * i / 20, win[1]], [win[0] + (win[2] - win[0]) * i / 20, win[3]]]) {
    const p = proj(crop ? lo : lo, la); if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  const pad = 8, s = (width - pad * 2) / (x1 - x0), H = Math.round((y1 - y0) * s + pad * 2);
  const toPx = (lon, lat) => { const p = proj(lon, lat); return [(p[0] - x0) * s + pad, (y1 - p[1]) * s + pad]; };
  const painter = new Painter(world, toPx, [width, H], 0.45);
  painter.wrap = (naturalEarth(180, 0)[0] - naturalEarth(-180, 0)[0]) * s; painter.split = true;
  const body = [], dots = [];
  for (const f of world.features) {
    if (!f.cc || f.id === '010') continue;
    const d = f.parts.map(p => painter.poly(p)).join('');
    const l = links.get(f.cc), marked = !mark || mark.has(f.cc);
    // a country too small to be seen on this map gets a dot that can be tapped
    if (l && marked) {
      const big = f.parts.reduce((m, p) => (p.area > m.area ? p : m), f.parts[0]), [bw, bh, bx, by] = painter.size(big);
      if (Math.max(bw, bh) < 3.2 && bx > 4 && bx < width - 4 && by > 4 && by < H - 4) dots.push(`<a href="${esc(l.href)}"><title>${esc(l.title)}</title><circle class="isl" data-cc="${f.cc}" cx="${round(bx, 10)}" cy="${round(by, 10)}" r="3"/></a>`);
    }
    if (!d) continue;
    const cls = mark ? (mark.has(f.cc) ? 'me' : 'land dim') : minCls;
    const path = `<path class="${cls}" d="${d}"/>`;
    body.push(l && marked ? `<a href="${esc(l.href)}"><title>${esc(l.title)}</title>${path.replace('<path ', `<path data-cc="${f.cc}" `)}</a>` : path);
  }
  return { svg: svgOpen(width, H, label, desc, uid) + `<g fill-rule="evenodd">${body.join('')}</g>${dots.join('')}</svg>`, height: H };
}

/* ---------- one country ---------- */
// feats: the country's features; others: every other feature (drawn quietly); cities: [{x:lon,y:lat,text,cap}]; capital: {lon,lat} or null
export function countryMap(world, { feats, others, cities, capital, tiny, label, desc, uid = 'c', W = 720 }) {
  const parts = mainParts(feats, capital ? [capital.lon, capital.lat] : null, tiny);
  const [clon, clat] = centre(parts);
  const polar = Math.abs(clat) > 70;
  const proj = polar ? laea(clon, clat) : mercator(clon);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of parts) for (const [lo, la] of ringLonLat(world.arcs, p.poly[0])) {
    const q = proj(lo, la); if (!q) continue;
    if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
  }
  const minSpan = tiny ? 0.016 : 0.03;   // roughly 100 and 190 km: tiny states still show some surroundings
  const w = Math.max(x1 - x0, minSpan), h = Math.max(y1 - y0, minSpan * 0.6);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, m = 44;
  const H = Math.max(330, Math.min(620, Math.round(W * (h / w) * 0.92 + 2 * m)));
  const s = Math.min((W - 2 * m) / w, (H - 2 * m) / h);
  const toPx = (lon, lat) => { const q = proj(lon, lat); return q && [(q[0] - cx) * s + W / 2, (cy - q[1]) * s + H / 2]; };
  const scaleKm = polar ? ER : ER * Math.cos(clat * D);
  const viewKm = Math.hypot(W, H) / 2 / s * scaleKm * 1.15;
  const painter = new Painter(world, toPx, [W, H], 0.6);
  painter.wrap = polar ? 0 : 2 * Math.PI * s;
  const near = [], mine = new Set(feats);
  for (const f of others) {
    if (mine.has(f) || f.id === '010') continue;
    const d = f.parts.filter(p => maybeVisible(p, [clon, clat], viewKm)).map(p => painter.poly(p)).join('');
    if (d) near.push(`<path class="nb" d="${d}"/>`);
  }
  const own = feats.map(f => f.parts.map(p => painter.poly(p)).join('')).join('');
  let out = svgOpen(W, H, label, desc, uid) + `<g fill-rule="evenodd">${near.join('')}<path class="me" d="${own}"/></g>`;
  // islands too small to be seen get a dot; a very small country gets a ring
  let biggest = 0, bigAt = null;
  for (const f of feats) for (const p of f.parts) {
    const [pw, ph, px, py] = painter.size(p);
    if (px < 0 || px > W || py < 0 || py > H) continue;
    if (Math.max(pw, ph) < 2.5) out += `<circle class="isl" cx="${round(px, 10)}" cy="${round(py, 10)}" r="2.1"/>`;
    if (Math.max(pw, ph) > biggest) { biggest = Math.max(pw, ph); bigAt = [px, py]; }
  }
  if (tiny && bigAt && biggest < 8 && feats.reduce((n, f) => n + f.parts.length, 0) <= 3) out += `<circle class="ring" cx="${round(bigAt[0], 10)}" cy="${round(bigAt[1], 10)}" r="17"/>`;
  const dots = [], tags = [];
  for (const c of cities) {
    const p = toPx(c.x, c.y);
    if (!p || p[0] < 8 || p[0] > W - 8 || p[1] < 8 || p[1] > H - 8) continue;
    if (c.cap) { dots.push(star(p[0], p[1], 7.5)); tags.unshift({ x: p[0], y: p[1], text: c.text, cls: 'capl' }); }
    else { dots.push(`<circle class="dot" cx="${round(p[0], 10)}" cy="${round(p[1], 10)}" r="3.4"/>`); tags.push({ x: p[0], y: p[1], text: c.text }); }
  }
  out += dots.join('') + labels(tags, W, H, 12.5) + '</svg>';
  return out;
}

/* ---------- the surroundings of a city ---------- */
export function cityMap(world, { feats, lat, lon, radiusKm, near, name, label, desc, uid = 'm', W = 720, H = 420 }) {
  const proj = laea(lon, lat);
  const s = (Math.min(W, H) / 2 - 8) / (radiusKm / ER);
  const toPx = (lo, la) => { const q = proj(lo, la); return q && [q[0] * s + W / 2, -q[1] * s + H / 2]; };
  const painter = new Painter(world, toPx, [W, H], 0.6);
  const d = [];
  for (const { f, here } of feats) {
    const own = f.parts.filter(p => maybeVisible(p, [lon, lat], radiusKm * 1.5)).map(p => painter.poly(p)).join('');
    if (own) d.push(`<path class="${here ? 'me' : 'nb'}" d="${own}"/>`);
  }
  let out = svgOpen(W, H, label, desc, uid) + `<g fill-rule="evenodd">${d.join('')}</g>`;
  const tags = [{ x: W / 2, y: H / 2, text: name, cls: 'capl' }];
  let dots = `<circle class="halo" cx="${W / 2}" cy="${H / 2}" r="14"/><circle class="dot big" cx="${W / 2}" cy="${H / 2}" r="5.2"/>`;
  for (const c of near) {
    const p = toPx(c.lon, c.lat);
    if (!p || p[0] < 10 || p[0] > W - 10 || p[1] < 10 || p[1] > H - 10) continue;
    dots += `<circle class="dot" cx="${round(p[0], 10)}" cy="${round(p[1], 10)}" r="3.2"/>`;
    tags.push({ x: p[0], y: p[1], text: c.ru });
  }
  // a scale bar
  const bar = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(v => v * s / ER >= 70) || 1000, bw = bar * s / ER;
  out += dots + labels(tags, W, H, 12.5) + `<g class="scale"><path d="M${W - 18 - bw} ${H - 16}v6h${bw}v-6"/><text x="${W - 18 - bw / 2}" y="${H - 22}" text-anchor="middle">${bar} км</text></g></svg>`;
  return out;
}
