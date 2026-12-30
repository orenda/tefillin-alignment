'use strict';
// Bump VERSION whenever any precached file changes. Scope separates caches for
// different project sites sharing a single username.github.io origin.
const VERSION = '14';
const scope = self.registration.scope;
const prefix = `tefillin-pwa:${scope}:`;
const cacheName = prefix + VERSION;
const url = path => new URL(path, scope).href;
const index = url('index.html');
// Same SIMD feature probe as the pinned MediaPipe FilesetResolver. Classic
// workers cannot dynamically import the ES module during installation.
const simdProbe = new Uint8Array([
  0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11
]);
const simd = typeof WebAssembly !== 'undefined' && WebAssembly.validate(simdProbe);
const engine = simd ? 'vendor/wasm/vision_wasm_internal' : 'vendor/wasm/vision_wasm_nosimd_internal';
const precache = [
  'app.js', 'camera.js', 'detector.js', 'style.css',
  'index.html', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png',
  'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
  'vendor/vision_bundle.mjs', 'vendor/face_landmarker.task',
  engine + '.js', engine + '.wasm'
].map(url);
const files = new Set(precache);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // Activation only follows a successful batch. Don't skipWaiting: an older
    // open page can still be using the previous build and its model files.
    await cache.addAll(precache.map(path => new Request(path, {cache: 'reload'})));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const target = new URL(request.url);
  target.search = '';
  target.hash = '';
  const homeNavigation = request.mode === 'navigate' && (target.href === scope || target.href === index);
  const key = homeNavigation ? index : request.url;
  if (!files.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const stored = await cache.match(key);
    if (stored) return stored;
    // Recover a partially evicted cache on an online visit.
    const fresh = await fetch(homeNavigation ? key : request);
    if (fresh.ok && fresh.status === 200) await cache.put(key, fresh.clone());
    return fresh;
  })());
});
