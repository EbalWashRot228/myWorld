// A small TopoJSON reader: decodes arcs, keeps the polygons of every country as lists of arc numbers
// and finds which countries share a border (they use the same arc).
import { readFileSync } from 'node:fs';

export function loadWorld(file, numToCc) {
  const topo = JSON.parse(readFileSync(file, 'utf8'));
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  const arcs = topo.arcs.map(a => {
    let x = 0, y = 0;
    return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
  });
  const features = topo.objects.countries.geometries.map(g => {
    const id = g.id == null ? '' : String(g.id).padStart(3, '0');
    const name = (g.properties && g.properties.name) || '';
    const cc = numToCc[id] || (name === 'Kosovo' ? 'XK' : '');
    const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];   // polys[p][ring] = [arc, arc, ...]
    const used = new Set();
    polys.forEach(p => p.forEach(r => r.forEach(i => used.add(i >= 0 ? i : ~i))));
    return { id, name, cc, polys, arcSet: used };
  });
  const byArc = new Map();
  features.forEach((f, n) => f.arcSet.forEach(a => { if (!byArc.has(a)) byArc.set(a, []); byArc.get(a).push(n); }));
  const next = features.map(() => new Map());
  for (const [arc, list] of byArc) {
    if (list.length < 2) continue;
    for (const a of list) for (const b of list) if (a !== b) next[a].set(b, (next[a].get(b) || 0) + arcs[arc].length);
  }
  features.forEach((f, n) => { f.next = [...next[n]].map(([m, pts]) => ({ n: m, pts })); });
  return { arcs, features };
}

// the points of a ring in lon/lat order
export function ringLonLat(arcs, ring) {
  const out = [];
  ring.forEach((i, k) => {
    const pts = i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
    for (let j = k === 0 ? 0 : 1; j < pts.length; j++) out.push(pts[j]);
  });
  return out;
}
