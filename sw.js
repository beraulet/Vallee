// Cache hors-ligne : l'app s'ouvre même sans réseau.
const CACHE = 'vallee-v4';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest',
  'css/tokens.css', 'css/base.css', 'css/bento.css',
  'js/app.js', 'js/store.js', 'js/ambiance.js', 'js/google.js', 'js/config.js', 'js/valley.js',
  'js/views/home.js', 'js/views/budget.js', 'js/views/cuisine.js',
  'js/drive.js', 'js/calendar.js', 'js/tasks.js', 'js/health.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Réseau d'abord pour avoir les mises à jour, cache en secours.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request))
  );
});
