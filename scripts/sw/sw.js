// «Мой глобус»: service worker. Он живёт на адресе /app/sw.js и отвечает только за страницу глобуса и всё, что она подгружает.
// В самое начало при сборке дописывается self.SW_CONFIG (scripts/lib/pwa.mjs): версии файлов и списки адресов.
'use strict';
const C = self.SW_CONFIG;
const SHELL = 'globe-shell-' + C.version;   // страница глобуса, значки, страница «нет интернета»
const DATA = 'globe-data-' + C.data;        // карта и города: при новых данных имя другое, старое стирается
const LIBS = 'globe-libs-v1';               // три скрипта и карта мира с сети доставки jsdelivr
const SHARDS = 'globe-shards-v1';           // улицы: только те города, которые открывали
const KEEP = new Set([SHELL, DATA, LIBS, SHARDS]);
const MAX_SHARDS = 30;      // район улиц весит в среднем 0,4 МБ
const APP = '/app/';

const timeout = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
const isHtml = res => (res.headers.get('content-type') || '').includes('text/html');

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // без страницы «нет интернета» воркер не нужен, остальное докладывается по возможности
    await cache.add(new Request('/offline/', { cache: 'reload' }));
    await Promise.allSettled(C.precache.map(url => cache.add(new Request(url, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('globe-') && !KEEP.has(name)) await caches.delete(name);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    const path = url.pathname;
    if (path.startsWith('/api/')) return;                                   // входы и места всегда идут на сервер
    if (req.mode === 'navigate') { if (path === APP) event.respondWith(openApp(event)); return; }
    if (path.startsWith('/app/s/') && path !== '/app/s/index.json') return event.respondWith(shard(event));
    if (path === '/app/world.json' || path === '/app/cities.json' || path === '/app/s/index.json') return event.respondWith(fromCache(event, DATA));
    if (/\.(png|svg|webp|webmanifest|ico)$/.test(path)) return event.respondWith(fresh(event, SHELL));
    return;
  }
  if (url.hostname === 'cdn.jsdelivr.net') event.respondWith(lib(event));
});

// сначала сеть, чтобы после выкладки сразу была новая версия; если связи нет или она слишком медленная, берётся копия
async function openApp(event) {
  const cache = await caches.open(SHELL);
  const copy = await cache.match(APP);
  try {
    const res = await timeout(Promise.resolve(event.preloadResponse).then(r => r || fetch(event.request)), copy ? 3500 : 20000);
    if (res.type === 'error') throw new Error('network');   // предзагрузка при отсутствии сети может вернуть ошибку не исключением, а ответом
    if (res.ok && !res.redirected && isHtml(res)) { event.waitUntil(cache.put(APP, res.clone())); return res; }
    if (copy && res.status >= 500) return copy;
    return res;
  } catch {
    return copy || (await caches.match('/offline/', { cacheName: SHELL })) || Response.error();
  }
}

async function fromCache(event, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok) event.waitUntil(cache.put(event.request, res.clone()));
  return res;
}

// значки и подобное: сразу из копии, а новая версия подгружается для следующего раза
async function fresh(event, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(event.request);
  const net = fetch(event.request).then(res => { if (res.ok) event.waitUntil(cache.put(event.request, res.clone())); return res; });
  if (hit) { event.waitUntil(net.catch(() => {})); return hit; }
  return net;
}

async function shard(event) {
  const cache = await caches.open(SHARDS);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok) {
    event.waitUntil((async () => {
      await cache.put(event.request, res.clone());
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SHARDS))) await cache.delete(k);
    })());
  }
  return res;
}

// скрипты с jsdelivr кладутся целиком, с проверкой CORS: так они не занимают в хранилище лишнего
async function lib(event) {
  const url = event.request.url, cache = await caches.open(LIBS);
  const hit = await cache.match(url, { ignoreVary: true });
  if (hit) return hit;
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) event.waitUntil(cache.put(url, res.clone()));
    return res;
  } catch {
    return fetch(event.request);   // сеть не ответила или CORS не разрешён: пусть браузер попробует, как просил
  }
}

// страница при первой загрузке просит заранее положить всё нужное для работы без интернета
async function warm() {
  const data = await caches.open(DATA), libs = await caches.open(LIBS), shell = await caches.open(SHELL);
  await Promise.allSettled([
    ...C.warm.map(async url => { if (!(await data.match(url))) { const r = await fetch(url); if (r.ok) await data.put(url, r); } }),
    ...C.libs.map(async url => { if (!(await libs.match(url, { ignoreVary: true }))) { const r = await fetch(url, { mode: 'cors', credentials: 'omit' }); if (r.ok) await libs.put(url, r); } }),
    shell.match(APP).then(async hit => { if (!hit) { const r = await fetch(APP, { cache: 'reload' }); if (r.ok && !r.redirected && isHtml(r)) await shell.put(APP, r); } }),
  ]);
}
self.addEventListener('message', event => {
  const type = event.data && event.data.type;
  if (type === 'warm-app') event.waitUntil(warm());
  if (type === 'skip-waiting') self.skipWaiting();
});

/* ---------- уведомления о сообщениях ---------- */
// сервер присылает { from, text, unread }; показать уведомление обязательно, иначе iPhone отключит их для приложения
self.addEventListener('push', event => {
  let m = {}; try { m = event.data.json() || {}; } catch {}
  const from = typeof m.from === 'string' ? m.from : '';
  event.waitUntil((async () => {
    await self.registration.showNotification(from || 'Мой глобус', {
      body: typeof m.text === 'string' ? m.text : 'Новое сообщение', lang: 'ru',
      icon: '/icon-192.png', badge: '/icon-192.png',
      tag: 'chat:' + from, renotify: true, data: { from },
    });
    if (self.navigator.setAppBadge && m.unread > 0) await self.navigator.setAppBadge(m.unread).catch(() => {});
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'push', from });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const from = (event.notification.data && event.notification.data.from) || '';
  event.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).find(c => new URL(c.url).pathname === APP);
    if (open) { await open.focus().catch(() => {}); open.postMessage({ type: 'open-chat', from }); return; }
    await self.clients.openWindow(APP + (from ? '?chat=' + encodeURIComponent(from) : ''));
  })());
});
