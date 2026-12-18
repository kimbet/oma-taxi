// Service Worker: hält die App offline verfügbar.
// Strategie "network first": immer die neueste Version laden, bei fehlendem
// Netz aus dem Cache. Bei Änderungen an der Dateiliste CACHE hochzählen.

const CACHE = 'oma-taxi-v7';
const SHELL = [
  './',
  'index.html',
  'einrichten.html',
  'antworten.html',
  'css/style.css',
  'js/app.js',
  'js/setup.js',
  'js/reply.js',
  'js/config.js',
  'js/uber-link.js',
  'js/help.js',
  'js/icons.js',
  'js/secure.js',
  'js/places.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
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
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })),
  );
});
