const CACHE_NAME = 'grod-suite-ui-v6';
const ASSETS = [
  "./",
  "index.html",
  "manifest.json",
  "favicon.ico",
  "css/suite-design.css",
  "css/suite-modern.css",
  "js/hardware-profiles-ui.js",
  "js/hardware-profiles.js",
  "js/suite-brand.js",
  "js/suite-config.js",
  "js/suite-license.js",
  "js/suite-motion.js",
  "js/suite-pwa.js",
  "db/cbal-model.js",
  "db/suite-db.js",
  "grod/css/style.css",
  "grod/index.html",
  "grod/js/remote/grod-api.js",
  "grod/js/ui-core/catalog.js",
  "grod/js/ui-core/deviation-ui.js",
  "grod/js/ui-core/units.js",
  "grod/js/ui/app.js",
  "grod/js/ui/charts.js",
  "grod/js/ui/gsdiagParsers.js",
  "grod/js/ui/report.js",
  "grod/js/ui/wizard.js",
  "gsdyno/index.html",
  "gsdyno/js/gb_charts.js",
  "gsdyno/js/gb_database.js",
  "gsdyno/js/parsers.js",
  "gsdyno/js/quick_access.js",
  "gsdyno/js/remote/gsdyno-api.js",
  "gsdyno/js/ui.js",
  "gsdyno/styles.css",
  "newIcon/GRoD.png",
  "newIcon/about-avatar.svg",
  "newIcon/apple-touch-icon.png",
  "newIcon/grod-favicon.ico",
  "newIcon/grod-mark.png",
  "newIcon/gsdyno-favicon.ico",
  "newIcon/gsdyno-mark.png",
  "newIcon/pwa-192x192.png",
  "newIcon/pwa-512x512.png",
  "newIcon/pwa-maskable-512x512.png",
  "newIcon/suite-favicon.ico",
  "newIcon/suite-mark.png"
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('grod-suite-') && k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first, so updates show at once; the cache is the offline fallback.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE_NAME).then((c) => c.put(e.request, copy)));
    }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
