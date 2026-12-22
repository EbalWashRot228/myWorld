// One-off generator for the pictures of the site: logo, icons, social card and the hero globe.
// It needs d3-geo, sharp and playwright (not part of the deploy build): run it by hand, the results are kept in public/.
//   node scripts/make-assets.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadWorld, ringLonLat } from './lib/topo.mjs';

const tools = process.env.NPM_TOOLS || '/opt/npm-tools/node_modules';
const require = createRequire(join(tools, 'x.js'));
const d3 = require('d3-geo'), sharp = require('sharp'), { chromium } = require('playwright');
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pub = join(root, 'public');
mkdirSync(pub, { recursive: true });

const num = JSON.parse(readFileSync(join(root, 'data/num2cc.json'), 'utf8'));
const world = loadWorld(join(root, 'app/world.json'), Object.fromEntries(Object.entries(num).map(([cc, n]) => [n, cc])));
const feat = f => ({ type: 'Feature', properties: { cc: f.cc }, geometry: { type: 'MultiPolygon', coordinates: f.polys.map(p => p.map(r => ringLonLat(world.arcs, r))) } });
// d3 wants the exterior rings of a few polygons the other way round (an inverted island floods the whole globe): turn those
const land = world.features.filter(f => f.id !== '010' && f.polys.length).map(feat).map(f => {
  f.geometry.coordinates = f.geometry.coordinates.map(p => (d3.geoArea({ type: 'Polygon', coordinates: p }) > 2 * Math.PI ? p.map(r => r.slice().reverse()) : p));
  return f;
});

const VISITED = new Set(['RU', 'TR', 'EG', 'TH', 'IT', 'FR', 'ES', 'GR', 'AE', 'GE', 'AM', 'DE', 'IN', 'JP', 'CN', 'KZ', 'CY']);
const CITIES = [[37.62, 55.75], [28.98, 41.01], [100.5, 13.75], [12.5, 41.9], [2.35, 48.86], [55.3, 25.2], [44.8, 41.7], [31.2, 30.04], [23.7, 37.98], [77.2, 28.6], [139.7, 35.7], [-3.7, 40.4], [13.4, 52.5], [44.5, 40.2], [72.9, 43.3], [114.2, 22.3], [105.8, 21.0], [37.4, 55.6]];

// an orthographic globe as an svg string of a given size; centre = [lon, lat]
function globe(size, centre, { hatch = true, glow = true } = {}) {
  const r = size * 0.43, cx = size / 2, cy = size / 2;
  const proj = d3.geoOrthographic().rotate([-centre[0], -centre[1], 0]).translate([cx, cy]).scale(r).clipAngle(90).precision(0.6);
  const path = d3.geoPath(proj);
  const grat = path(d3.geoGraticule10());
  const paths = land.map(f => `<path d="${path(f) || ''}" fill="${hatch && VISITED.has(f.properties.cc) ? 'url(#hatch)' : 'url(#land)'}" stroke="${hatch && VISITED.has(f.properties.cc) ? '#ffcf6a' : '#33415c'}" stroke-width="${hatch && VISITED.has(f.properties.cc) ? 1.15 : 0.6}" stroke-linejoin="round"/>`).join('');
  const dots = CITIES.map(c => { const p = proj(c); if (!p) return ''; const vis = d3.geoDistance(c, centre) < 1.45; return vis ? `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${size * 0.0105}" fill="#ffd76e"${glow ? ' filter="url(#glow)"' : ''}/>` : ''; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
<defs>
<radialGradient id="ocean" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="#1a2740"/><stop offset=".55" stop-color="#0d1523"/><stop offset="1" stop-color="#060a12"/></radialGradient>
<linearGradient id="land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26334d"/><stop offset="1" stop-color="#1a2438"/></linearGradient>
<radialGradient id="atmo" cx="50%" cy="50%" r="50%"><stop offset=".84" stop-color="#6aa9ff" stop-opacity="0"/><stop offset=".91" stop-color="#6aa9ff" stop-opacity=".28"/><stop offset="1" stop-color="#6aa9ff" stop-opacity="0"/></radialGradient>
<radialGradient id="shade" cx="35%" cy="28%" r="85%"><stop offset="0" stop-color="#fff" stop-opacity=".10"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
<pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#3b3320" fill-opacity=".55"/><line x1="0" y1="0" x2="0" y2="7" stroke="#ffcf6a" stroke-width="2" stroke-opacity=".85"/></pattern>
<filter id="glow" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="${size * 0.006}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<clipPath id="ball"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
</defs>
<circle cx="${cx}" cy="${cy}" r="${r * 1.18}" fill="url(#atmo)"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#ocean)"/>
<g clip-path="url(#ball)"><path d="${grat}" fill="none" stroke="#3a4a68" stroke-opacity=".28" stroke-width=".6"/>${paths}</g>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#shade)"/>
<g clip-path="url(#ball)">${dots}</g>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#8fb8ff" stroke-opacity=".35" stroke-width="1.2"/>
</svg>`;
}

const browser = await chromium.launch();
async function shot(html, w, h, file, { transparent = false } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: file, omitBackground: transparent });
  await page.close();
}

// hero: the globe on a transparent background
const heroSvg = globe(1000, [48, 28]);
await shot(`<body style="margin:0;background:transparent">${heroSvg}</body>`, 1000, 1000, '/tmp/hero.png', { transparent: true });
await sharp('/tmp/hero.png').resize(800, 800).webp({ quality: 82, alphaQuality: 90, effort: 5 }).toFile(join(pub, 'hero.webp'));

// social card 1200x630
const card = `<body style="margin:0;width:1200px;height:630px;background:radial-gradient(900px 600px at 78% 45%,#16233d 0,#0a0c11 62%);position:relative;overflow:hidden;font-family:Inter,'Segoe UI',Roboto,Arial,sans-serif;color:#f5f5f7">
<div style="position:absolute;right:-90px;top:-40px;width:760px;height:760px">${globe(760, [52, 24])}</div>
<div style="position:absolute;left:72px;top:150px;width:520px">
<div style="font-size:30px;color:#ffcf6a;font-weight:700;letter-spacing:.02em">3D-ГЛОБУС ОНЛАЙН</div>
<div style="font-size:84px;line-height:1.02;font-weight:800;letter-spacing:-.03em;margin:16px 0 22px">Мой глобус</div>
<div style="font-size:33px;line-height:1.3;color:#b9c2d3">Личная карта путешествий: введите город — страна подставится сама</div>
</div></body>`;
await shot(card, 1200, 630, '/tmp/og.png');
await sharp('/tmp/og.png').png({ compressionLevel: 9, palette: false }).toFile(join(pub, 'og-image.png'));

// icons: a small globe with a warm dot
const iconSvg = (pad, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><defs>
<radialGradient id="g" cx="36%" cy="30%" r="80%"><stop offset="0" stop-color="#3b4d70"/><stop offset=".6" stop-color="#141c2e"/><stop offset="1" stop-color="#080b13"/></radialGradient>
<radialGradient id="h" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffcf6a" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf6a" stop-opacity="0"/></radialGradient>
<clipPath id="c"><circle cx="256" cy="256" r="${256 - pad}"/></clipPath></defs>
${bg ? `<rect width="512" height="512" fill="#06080e"/>` : ''}
<circle cx="256" cy="256" r="${256 - pad}" fill="url(#g)"/>
<g clip-path="url(#c)" fill="#2b3a58"><path d="M70 190c58-44 112-18 146 18s84 22 112 62-40 78-98 80-104-30-132-72z" opacity=".95"/><path d="M300 90c40-14 80 6 96 40s-8 46-40 40-70-40-56-80z" opacity=".9"/><path d="M330 330c30-10 60 10 56 40s-34 40-56 26-12-58 0-66z" opacity=".85"/></g>
<circle cx="256" cy="256" r="${256 - pad}" fill="none" stroke="#6f88b8" stroke-opacity=".5" stroke-width="5"/>
<circle cx="338" cy="196" r="64" fill="url(#h)"/><circle cx="338" cy="196" r="24" fill="#ffcf6a"/><circle cx="338" cy="196" r="24" fill="none" stroke="#fff3cf" stroke-opacity=".8" stroke-width="4"/>
</svg>`;
writeFileSync(join(pub, 'favicon.svg'), iconSvg(14, false).replace('width="512" height="512"', 'width="64" height="64"'));
for (const [name, size, pad, bg] of [['icon-192.png', 192, 14, false], ['icon-512.png', 512, 14, false], ['apple-touch-icon.png', 180, 36, true], ['icon-maskable-512.png', 512, 70, true]]) {
  await sharp(Buffer.from(iconSvg(pad, bg))).resize(size, size).png({ compressionLevel: 9 }).toFile(join(pub, name));
}
await browser.close();
console.log('assets written to', pub);
