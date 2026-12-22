// Builds the whole site into dist/: content pages, search files, the globe app and its data.
// Zero dependencies: it needs only Node 20+ and the files in this repository.
import { rmSync, mkdirSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildModel, pickCityPages, citySlugs } from './lib/model.mjs';
import { slugify } from './lib/data.mjs';
import { siteUrl } from './lib/config.mjs';
import { renderPage } from './lib/shell.mjs';
import { out, stats } from './lib/util.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const site = siteUrl();
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;   // dev: build just some generators
const t0 = Date.now();

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const model = buildModel(root);
const chosen = pickCityPages(model);
citySlugs(chosen, slugify);
const ctx = { site, model, chosen, root, dist, pages: [] };

const generators = ['countries', 'cities', 'hubs', 'guides', 'home'];   // each file exports a function that returns pages
for (const g of generators) {
  if (only && !only.has(g)) continue;
  const file = join(root, 'scripts/pages', g + '.mjs');
  if (!existsSync(file)) continue;
  const mod = await import(file);
  const make = mod.default || mod[Object.keys(mod).find(k => k.endsWith('Pages'))];
  ctx.pages.push(...await make(ctx));
}
for (const p of ctx.pages) out(dist, (p.path === '/' ? '' : p.path.slice(1)) + (p.file || 'index.html'), p.raw ?? renderPage(site, p));

// files that every deploy needs: search engine files, assets, the app
const seoFile = join(root, 'scripts/pages/seo-files.mjs');
if (existsSync(seoFile) && !only) await (await import(seoFile)).default(ctx);
if (!only && existsSync(join(root, 'scripts/lib/assemble.mjs'))) await (await import(join(root, 'scripts/lib/assemble.mjs'))).default(ctx);
if (!only && existsSync(join(root, 'scripts/lib/pwa.mjs'))) ctx.sw = (await import(join(root, 'scripts/lib/pwa.mjs'))).default(ctx);

const s = stats();
console.log(`built ${ctx.pages.length} pages, ${s.files} files, ${(s.bytes / 1e6).toFixed(1)} MB of text in ${((Date.now() - t0) / 1000).toFixed(1)} s → ${dist}`);
