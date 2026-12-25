/* Chess Mate service worker. Plain JS, no libraries, relative paths only (works under any subpath).
 * CACHE_VERSION is stamped by scripts/build.js (content hash of the precache list). */
'use strict';
const CACHE_VERSION = '__BUILD__';
const STATIC_CACHE = 'chess-static-' + CACHE_VERSION;
const AUDIO_CACHE = 'chess-audio-v2';       // keep in sync with pwa.js. v1 held the first set of voices and is deleted on activate
const CLIP_INDEX = 'coach/audio/clips.json'; // hash of every English clip, written by tts/kokoro_coach.py
const FONT_CACHE = 'chess-fonts-v1';
const RUNTIME_CACHE = 'chess-runtime-v1';   // big, rarely-changing files fetched on first use (never precached)
// Paths (relative to this folder) that are cached on first use, cache-first, NOT precached. Keep in sync with PRECACHE_SKIP in scripts/build.js.
// Add new large assets here (Stockfish WASM + its worker/glue live in sf/). Bounded by RUNTIME_MAX_ENTRIES, oldest evicted first.
const RUNTIME_PATHS = [/(^|\/)sf\//, /\.wasm$/i];
const SCAN_CACHE = 'chess-scan-v1';         // "Scan a board": filled by scan-ui.js when the user agrees to the download; kept across updates
const RUNTIME_MAX_ENTRIES = 24;
const AUDIO_MAX_ENTRIES = 6000;             // more than all clips of all coaches; oldest-inserted evicted
const NAV_TIMEOUT_MS = 4000;
const BASE = new URL('./', self.location.href);   // directory containing sw.js
const OFFLINE_URL = new URL('offline.html', BASE).href;
const isAudio = (u) => /\/coach\/audio\/.+\.(mp3|opus)$/i.test(u.pathname);
const audioType = (u) => /\.opus$/i.test(u) ? 'audio/ogg; codecs=opus' : 'audio/mpeg';
const BASE_PATH = BASE.pathname;
const isRuntime = (u) => u.pathname.startsWith(BASE_PATH) && RUNTIME_PATHS.some((re) => re.test(u.pathname.slice(BASE_PATH.length)));
// Fonts are self-hosted (same-origin fonts/*.woff2, precached). The Google hosts are kept only so a stale cached page that still links them keeps working.
const isFont = (u) => u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const res = await fetch(new Request(new URL('precache-manifest.json', BASE).href, { cache: 'reload' }));
      const list = res.ok ? await res.json() : [];
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled((list.urls || list).map(async (rel) => {
        const url = new URL(rel, BASE).href;
        const r = await fetch(new Request(url, { cache: 'reload' }));
        if (r.ok) await cache.put(url, r);
      }));
    } catch (e) { /* offline during install or dev server without manifest: still install */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set(CACHE_VERSION === '__BUILD__' ? [AUDIO_CACHE, FONT_CACHE, SCAN_CACHE] : [STATIC_CACHE, AUDIO_CACHE, FONT_CACHE, RUNTIME_CACHE, SCAN_CACHE]); // dev: drop cached app files
    for (const k of await caches.keys()) if (k.startsWith('chess-') && !keep.has(k)) await caches.delete(k);
    await dropOldClips();
    if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.disable(); } catch (e) {} }
    await self.clients.claim();
  })());
});

// Clips are served cache-first, so a clip that was recorded again or removed must leave the cache when a new version arrives.
// The index the cached clips belong to is kept in the same cache; everything that is not the same in the new one is deleted.
async function dropOldClips() {
  if (CACHE_VERSION === '__BUILD__') return;
  try {
    const url = new URL(CLIP_INDEX, BASE).href, cache = await caches.open(AUDIO_CACHE);
    const res = await fetch(new Request(url, { cache: 'no-cache' })); if (!res.ok) return;
    const next = (await res.clone().json()).audio || {}, old = await cache.match(url), prev = old ? (await old.json()).audio || {} : {};
    const byFile = (idx) => { const o = {}; for (const c in idx) for (const id in idx[c]) o[c + '/en/' + id.replace(/#/g, '_')] = idx[c][id]; return o; };
    const a = byFile(prev), b = byFile(next);
    for (const req of await cache.keys()) {
      const m = /\/coach\/audio\/([^/]+\/en\/[^/]+)\.(?:mp3|opus)$/.exec(new URL(req.url).pathname);
      if (m && (!b[m[1]] || a[m[1]] !== b[m[1]])) await cache.delete(req);
    }
    await cache.put(url, res);
  } catch (e) { /* offline: tried again with the next version */ }
}

self.addEventListener('message', (event) => {
  const d = event.data || {};
  const reply = (msg) => { const p = event.ports && event.ports[0]; if (p) p.postMessage(msg); else if (event.source) event.source.postMessage(msg); };
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  else if (d.type === 'GET_VERSION') reply({ type: 'VERSION', version: CACHE_VERSION });
  else if (d.type === 'CACHE_URLS' && Array.isArray(d.urls)) {
    event.waitUntil((async () => {
      let done = 0, failed = 0;
      for (const rel of d.urls) {
        try {
          const u = new URL(rel, BASE);
          if (u.origin !== self.location.origin && !isFont(u)) { failed++; continue; }
          const r = await fetch(u.href);
          if (!r.ok) { failed++; continue; }
          await (await caches.open(isAudio(u) ? AUDIO_CACHE : isFont(u) ? FONT_CACHE : isRuntime(u) ? RUNTIME_CACHE : STATIC_CACHE)).put(u.href, r);
          done++;
        } catch (e) { failed++; }
      }
      reply({ type: 'CACHE_URLS_DONE', done, failed });
    })());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Unbuilt source tree (local dev server: CACHE_VERSION was never stamped by scripts/build.js): never serve cached copies,
  // otherwise a half-updated mix of old and new files is shown while files are being edited. Deployed builds are unaffected.
  if (CACHE_VERSION === '__BUILD__') return;
  const url = new URL(req.url);
  if (isFont(url)) return event.respondWith(staleWhileRevalidate(req, FONT_CACHE));
  if (url.origin !== self.location.origin) return;
  if (url.pathname === new URL('sw.js', BASE).pathname) return;   // let the browser handle SW updates
  if (/^scan\/(model|ort)/.test(url.pathname.slice(BASE_PATH.length))) return;   // big files that scan-ui.js keeps itself
  if (isAudio(url)) return event.respondWith(audioResponse(req, url));
  if (isRuntime(url)) return event.respondWith(runtimeResponse(req, url));
  if (req.mode === 'navigate') return event.respondWith(navigate(req, url));
  event.respondWith(staleWhileRevalidate(req, STATIC_CACHE));
});

function cacheable(r) { return r && r.status === 200 && (r.type === 'basic' || r.type === 'cors'); }

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const net = fetch(req).then((r) => { if (cacheable(r) || (r && r.type === 'opaque' && cacheName === FONT_CACHE)) cache.put(req, r.clone()); return r; });
  if (hit) { net.catch(() => {}); return hit; }
  try { return await net; } catch (e) {
    const any = await caches.match(req, { ignoreSearch: true });
    return any || Response.error();
  }
}

function navKey(url) { const u = new URL(url.href); u.search = ''; u.hash = ''; if (u.pathname.endsWith('/')) u.pathname += 'index.html'; return u.href; }

async function navigate(req, url) {
  const cache = await caches.open(STATIC_CACHE);
  const key = navKey(url);
  const fromCache = async () => (await cache.match(key)) || (await cache.match(req, { ignoreSearch: true }));
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), NAV_TIMEOUT_MS);
    let res;
    try { res = await fetch(req, { signal: ctl.signal }); } finally { clearTimeout(timer); }
    if (res.ok && res.type === 'basic') cache.put(key, res.clone());
    if (res.status === 404 || res.status >= 500) { const c = await fromCache(); if (c) return c; }
    return res;
  } catch (e) {
    return (await fromCache()) || (await caches.match(OFFLINE_URL)) || Response.error();
  }
}

// cache-first for big files; Range requests (WASM streaming, media) go to the network untouched unless the full file is cached
async function runtimeResponse(req, url) {
  const cache = await caches.open(RUNTIME_CACHE);
  const key = url.origin + url.pathname;
  const hit = (await cache.match(key)) || (await (await caches.open(STATIC_CACHE)).match(key));   // small builds are precached into STATIC_CACHE
  if (hit) return req.headers.get('range') ? sliceRange(hit, req.headers.get('range')) : hit;
  try {
    const net = await fetch(key);   // whole file, so it can be cached
    if (net.status !== 200) return net;
    const keep = net.clone();
    await cache.put(key, keep);
    cache.keys().then((ks) => Promise.all(ks.slice(0, Math.max(0, ks.length - RUNTIME_MAX_ENTRIES)).map((k) => cache.delete(k)))).catch(() => {});
    return req.headers.get('range') ? sliceRange(net, req.headers.get('range')) : net;
  } catch (e) { return (await caches.match(req, { ignoreSearch: true })) || Response.error(); }
}

async function audioResponse(req, url) {
  const cache = await caches.open(AUDIO_CACHE);
  const key = url.origin + url.pathname;
  let full = await cache.match(key);
  if (!full) {
    try {
      const net = await fetch(key);   // always fetch the whole clip (no Range) so it can be cached and sliced
      if (net.status !== 200) return net;
      await cache.put(key, net.clone());
      trimAudio(cache);
      full = net;
    } catch (e) { return Response.error(); }
  }
  const range = req.headers.get('range');
  return range ? sliceRange(full, range) : full;
}

async function sliceRange(res, header) {
  const buf = await res.clone().arrayBuffer();
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return res;
  const size = buf.byteLength;
  let start, end;
  if (m[1] === '') { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
  else { start = parseInt(m[1], 10); end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1); }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(buf.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': res.headers.get('Content-Type') || audioType(res.url || ''), 'Content-Length': String(end - start + 1),
    'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Accept-Ranges': 'bytes' } });
}

let trimming = false;
async function trimAudio(cache) {   // oldest-inserted-first eviction (cache.keys() is insertion ordered)
  if (trimming) return; trimming = true;
  try {
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - AUDIO_MAX_ENTRIES; i++) await cache.delete(keys[i]);
  } finally { trimming = false; }
}
