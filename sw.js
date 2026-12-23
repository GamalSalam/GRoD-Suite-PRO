const CACHE_NAME = 'grod-suite-ui-v1';
const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/suite-design.css',
  '/js/suite-config.js',
  '/js/suite-license.js',
  '/js/suite-motion.js',
  '/js/suite-brand.js',
  '/js/suite-pwa.js',
  '/js/hardware-profiles.js',
  '/js/hardware-profiles-ui.js',
  '/db/suite-db.js',
  '/db/cbal-model.js',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Never cache Worker API requests or cross-origin calls
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
