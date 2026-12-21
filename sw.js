// Offline support: precache the whole app, then serve from cache and refresh in the background.
// Bump CACHE when the file list changes.

const CACHE = 'night-sky-v1';
const FILES = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'js/main.js',
  'js/ui.js',
  'js/sensors.js',
  'js/orientation.js',
  'js/camera.js',
  'js/sky.js',
  'js/vec.js',
  'js/catalog.js',
  'js/render.js',
  'js/info.js',
  'vendor/astronomy.js',
  'data/stars.json',
  'data/constellations.json',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // URL parameters (?lat=…) don't change the files, so match without them.
      const cached = await cache.match(req, { ignoreSearch: true });
      const refresh = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(new URL(req.url).pathname === new URL('./', self.location).pathname ? './' : req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(refresh);
        return cached;
      }
      const res = await refresh;
      if (res) return res;
      if (req.mode === 'navigate') return (await cache.match('./')) || Response.error();
      return Response.error();
    }),
  );
});
