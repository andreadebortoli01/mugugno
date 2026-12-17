// Service worker: makes the site installable and opens instantly.
// Network first (so updates arrive immediately), cache as fallback when offline.
// Supabase requests (other origin) are never cached.
const CACHE = 'mugugno-mxrh36up';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'borsa.js', 'config.js', 'store-supabase.js', 'pwa.js',
  'vendor/chart.umd.min.js', 'vendor/supabase.js', 'logo.png', 'icon-192.png', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
