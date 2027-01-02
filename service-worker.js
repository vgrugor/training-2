// Raise VERSION with every release that changes an app file.
const VERSION = 7;
const PREFIX = 'training-2-';
const CACHE = `${PREFIX}v${VERSION}`;
const ASSETS = [
  './', './index.html', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './src/app.js', './src/charts.js', './src/db.js', './src/logic.js', './src/objects.js', './src/plan.js', './src/styles.css',
  './fonts/onest-cyrillic.woff2', './fonts/onest-latin.woff2'
];

const fill = async () => (await caches.open(CACHE)).addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })));

self.addEventListener('install', (event) => event.waitUntil(fill().then(() => self.skipWaiting())));

// Other apps on this origin keep their own caches: remove only ours.
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key)));
  await self.clients.claim();
})()));

// training-journal and life-balance delete every cache on the origin when they update, so restore ours if it is gone.
self.addEventListener('message', (event) => {
  if (event.data !== 'check-cache') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    if ((await cache.keys()).length < ASSETS.length) await fill();
  })().catch(() => {}));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(request.mode === 'navigate' ? './index.html' : request, { ignoreSearch: true }) || fetch(request);
  })());
});
