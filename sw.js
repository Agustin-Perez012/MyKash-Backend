const CACHE_NAME = 'mykash-v33';
const ASSETS = [
    '/',
    '/index.html',
    '/style.css',
    '/app.js',
    '/manifest.json',
    '/icon-192.png',
    '/icon-512.png',
    'https://cdn.jsdelivr.net/npm/chart.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
    if (event.data && event.data.type === 'CLEAR_CACHE') {
        event.waitUntil(
            caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k))))
        );
    }
});

self.addEventListener('fetch', (event) => {
    const url = event.request.url;
    const req = event.request;

    if (url.includes('googleapis.com') || url.includes('firebaseapp.com')) return;

    const esHTML = req.destination === 'document' || url.endsWith('.html');
    const esJS   = url.endsWith('.js') || url.includes('.js?');
    const esCSS  = url.endsWith('.css') || url.includes('.css?');

    // NETWORK-FIRST para HTML/JS/CSS
    if (esHTML || esJS || esCSS) {
        event.respondWith(
            fetch(req).then((response) => {
                if (response && response.status === 200) {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
                }
                return response;
            }).catch(() => {
                return caches.match(req).then(cached => {
                    if (cached) return cached;
                    if (req.destination === 'document') return caches.match('/index.html');
                });
            })
        );
        return;
    }

    // CACHE-FIRST para imágenes y demás
    event.respondWith(
        caches.match(req).then((cached) => {
            if (cached) return cached;
            return fetch(req).then((response) => {
                if (!response || response.status !== 200 || response.type === 'opaque') return response;
                const clone = response.clone();
                caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
                return response;
            });
        })
    );
});