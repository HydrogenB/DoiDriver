const cacheName = 'doitrip-BUILD_VERSION';
const assets = ['/', '/style.css', '/app.js', '/trip.js', '/geoid.js', '/icon.svg',
  '/manifest.webmanifest', '/vendor/maplibre-gl.js', '/vendor/maplibre-gl.css'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('doitrip-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match('/')) ?? fetch(event.request)));
    return;
  }
  if (assets.includes(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(url.pathname)) ?? fetch(event.request)));
  }
});
