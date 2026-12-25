// The build inserts the cache name and public file list. Never cache user workouts.
const worker = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const cacheName = 'progg-timer-@revision';
const assets = /** @type {string[]} */ (JSON.parse('@assets'));

worker.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map((path) => new Request(path, { cache: 'reload' })));
    await worker.skipWaiting();
  })());
});
worker.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Every running timer has all of its code, fonts and sounds inline. Never reload a session.
    await worker.clients.claim();
    const old = (await caches.keys()).filter((key) => key.startsWith('progg-timer-') && key !== cacheName);
    await Promise.all(old.map((key) => caches.delete(key)));
  })());
});
worker.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== worker.location.origin) return;
  const path = url.pathname === '/index.html' ? '/' : url.pathname;
  if (!assets.includes(path) || (path === '/' && request.mode !== 'navigate')) return;
  event.respondWith((async () => {
    const saved = await caches.match(path, { cacheName }).catch(() => undefined);
    return saved || fetch(request);
  })());
});
