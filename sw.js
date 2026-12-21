// Offline support. The whole app is downloaded as one versioned set when this file changes, and
// then always served from that set (no per-file refreshes, so files from different versions are
// never mixed, and no network use after install).
//
// RELEASES: bump the version in version.js whenever any app file changes, or phones keep the
// old version. (The browser checks this file and version.js for changes.)

importScripts('version.js');
const CACHE = `night-sky-${self.NIGHT_SKY_VERSION}`;
const FILES = [
  './',
  'version.js',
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
  event.waitUntil(
    caches.open(CACHE)
      // Bypass the HTTP cache so a new version isn't assembled from stale copies.
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('night-sky-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // URL parameters (?lat=…) don't change the files, so match without them.
      const hit = await cache.match(req, { ignoreSearch: true })
        || (req.mode === 'navigate' ? await cache.match('./') : undefined);
      return hit || fetch(req);
    }),
  );
});
