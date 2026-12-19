// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Service worker of Elffuss Map: the app works offline once loaded, and the map tiles already seen
// stay available (contracts/basemap.md: «the last 200 MB of tiles seen, LRU»). It caches areas, never
// places. It sends nothing anywhere: it only answers the page's own requests.

const VERSION = '2026-12-19.1';
const SHELL = `elffuss-map-shell-${VERSION}`;
const RUNTIME = 'elffuss-map-runtime-v1'; // glyph ranges beyond the first, the towns index
const TILES = 'elffuss-map-tiles-v1';
const TILE_BUDGET = 200 * 1024 * 1024;
const TILE_TARGET = 180 * 1024 * 1024;

// The app shell, relative to this file. tests/unit/sw.test.mjs checks the list against the repo.
const SHELL_FILES = [
  './', 'index.html', 'pick.html', 'app.css', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
  'src/app.js', 'src/config.js', 'src/dom.js', 'src/i18n.js', 'src/i18n/en.js', 'src/i18n/es.js', 'src/icons.js',
  'src/io/common.js', 'src/io/export.js', 'src/io/geojson.js', 'src/io/gpx.js', 'src/io/import.js', 'src/io/kml.js',
  'src/io/xml.js', 'src/io/zip.js', 'src/map/style.js', 'src/map/view.js', 'src/model.js', 'src/place.js',
  'src/search/fold.js', 'src/search/local.js', 'src/search/towns-core.js', 'src/search/towns-worker.js',
  'src/store/crdt.js', 'src/store/db.js', 'src/text.js', 'src/trusted.js',
  'src/ui/files.js', 'src/ui/forms.js', 'src/ui/lists.js', 'src/ui/locate.js', 'src/ui/places.js', 'src/ui/search.js',
  'src/ui/settings.js', 'src/ui/sheet.js',
  'vendor/maplibre-gl-6.23.0/maplibre-gl.mjs', 'vendor/maplibre-gl-6.23.0/maplibre-gl-worker.mjs', 'vendor/maplibre-gl-6.23.0/maplibre-gl.css',
  'map/style.json',
  'sprite/dark.json', 'sprite/dark.png', 'sprite/dark@2x.json', 'sprite/dark@2x.png',
  'fonts/archivo/archivo-latin.woff2', 'fonts/archivo/archivo-latin-ext.woff2',
  'fonts/Noto Sans Regular/0-255.pbf', 'fonts/Noto Sans Medium/0-255.pbf', 'fonts/Noto Sans Italic/0-255.pbf',
];

const scope = new URL(self.registration ? self.registration.scope : self.location.href);
const url = (p) => new URL(p, scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(SHELL_FILES.map((f) => new Request(url(f), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('elffuss-map-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

// ---------- tile LRU: sizes and last use in IndexedDB, so the budget holds across restarts ----------

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open('elffuss-map-sw', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('tiles', { keyPath: 'url' }).createIndex('used', 'used');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbp;
}

function done(tx) {
  return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
}

let total = null;
async function totalBytes() {
  if (total != null) return total;
  const d = await db();
  const tx = d.transaction('tiles', 'readonly');
  const all = await new Promise((res, rej) => { const r = tx.objectStore('tiles').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  total = all.reduce((s, x) => s + x.size, 0);
  return total;
}

const touched = new Map();
let flushTimer = null;
function touch(u) {
  touched.set(u, Date.now());
  if (!flushTimer) flushTimer = setTimeout(flush, 5000);
}
async function flush() {
  flushTimer = null;
  const d = await db();
  const tx = d.transaction('tiles', 'readwrite');
  const os = tx.objectStore('tiles');
  for (const [u, used] of touched) {
    const r = os.get(u);
    r.onsuccess = () => { if (r.result) os.put({ ...r.result, used }); };
  }
  touched.clear();
  await done(tx);
}

async function remember(u, size) {
  await totalBytes();
  const d = await db();
  const tx = d.transaction('tiles', 'readwrite');
  tx.objectStore('tiles').put({ url: u, size, used: Date.now() });
  await done(tx);
  total += size;
  if (total > TILE_BUDGET) await evict();
}

async function evict() {
  const d = await db();
  const cache = await caches.open(TILES);
  const tx = d.transaction('tiles', 'readwrite');
  const idx = tx.objectStore('tiles').index('used');
  const gone = [];
  await new Promise((resolve, reject) => {
    const r = idx.openCursor();
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const c = r.result;
      if (!c || total <= TILE_TARGET) return resolve();
      total -= c.value.size;
      gone.push(c.value.url);
      c.delete();
      c.continue();
    };
  });
  await done(tx);
  await Promise.all(gone.map((u) => cache.delete(u)));
}

// Tells the open pages when the network stops answering tiles, or answers again, so they can show
// «Sin conexión» even when the device thinks it is online (the server or the connection is down).
let netUp = true;
async function net(up) {
  if (up === netUp) return;
  netUp = up;
  for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'elffuss-map:net', online: up });
}

async function tile(request) {
  const key = request.url.split('?')[0];
  const cache = await caches.open(TILES);
  const hit = await cache.match(key);
  if (hit) { touch(key); return hit; }
  try {
    const res = await fetch(request);
    net(true);
    if (res.status === 200) {
      const body = await res.clone().arrayBuffer();
      await cache.put(key, new Response(body, { status: 200, headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/vnd.mapbox-vector-tile' } }));
      remember(key, body.byteLength).catch(() => {});
    }
    return res;
  } catch {
    // Offline and never seen: an empty tile, so the map shows its plain background there.
    net(false);
    return new Response(null, { status: 204 });
  }
}

async function runtime(request) {
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch {
    // Offline: a glyph range not seen yet comes back empty (those letters are not drawn); the towns
    // index says it is unavailable, and the search says so.
    if (/\.pbf$/.test(new URL(request.url).pathname)) return new Response(new Uint8Array(0), { status: 200, headers: { 'Content-Type': 'application/x-protobuf' } });
    return new Response(null, { status: 503 });
  }
}

async function shell(request) {
  const cache = await caches.open(SHELL);
  const path = new URL(request.url).pathname;
  let hit = await cache.match(request, { ignoreSearch: true });
  if (!hit && request.mode === 'navigate') hit = await cache.match(url(path.endsWith('/pick.html') ? 'pick.html' : 'index.html'));
  if (hit) return hit;
  return fetch(request);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  const inScope = req.url.startsWith(scope.href);
  if (/\/t\/\d+\/\d+\/\d+\.mvt$/.test(u.pathname) && (inScope || u.origin === 'https://map.elffuss.com')) {
    event.respondWith(tile(req));
    return;
  }
  if (!inScope) return;
  if (/\/fonts\/[^/]+\/\d+-\d+\.pbf$/.test(u.pathname) || /\/data\/towns-\d{8}\.json\.gz$/.test(u.pathname)) {
    event.respondWith(caches.match(req, { cacheName: SHELL }).then((hit) => hit || runtime(req)));
    return;
  }
  event.respondWith(shell(req));
});
