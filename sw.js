// Offline support: keeps the app working without internet once it has loaded once.
const CACHE = 'lean-v11';
const JS = ['util', 'data', 'store', 'calc', 'goals', 'ai', 'coach', 'ui', 'flows', 'actions', 'views', 'main'].map(n => `./js/${n}.js`);
const ASSETS = ['./', './index.html', './styles.css', ...JS, './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin) {
    // Network first so updates show up; fall back to cache when offline.
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' })
        .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; })
        .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
    );
  } else if (url.hostname === 'unpkg.com') {
    // Barcode scanner library: cache after first use.
    e.respondWith(
      caches.match(e.request).then(r => r || fetch(e.request).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; }))
    );
  }
});
