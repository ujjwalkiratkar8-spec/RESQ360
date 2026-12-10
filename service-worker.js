// ============================================================================
// ResQ360 - Autonomous Offline Service Worker & PWA Caching Engine (v5.0-pro)
// ============================================================================

const CACHE_NAME = 'resq360-offline-v5.0-pro';

// Core assets required for 100% offline emergency lifeline startup
const PRECACHE_ASSETS = [
    './',
    './index.html',
    './styles.css',
    './css/themes.css',
    './css/components.css',
    './css/map-markers.css',
    './css/modals.css',
    './app.js',
    './js/securityService.js',
    './js/themeService.js',
    './js/uiRenderer.js',
    './js/uiModals.js',
    './js/keyboardShortcuts.js',
    './js/safetyToolkit.js',
    './config.js',
    './emergencyEngine.js',
    './mapService.js',
    './supabaseClient.js',
    './manifest.json',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
    'https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js',
    'https://cdn.tailwindcss.com/3.4.16'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            console.log('[ResQ360 SW v5.0] Pre-caching autonomous offline lifeline assets...');
            for (const asset of PRECACHE_ASSETS) {
                try {
                    await cache.add(asset);
                } catch (err) {
                    console.warn(`[ResQ360 SW] Could not precache ${asset}:`, err);
                }
            }
        })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => {
                    console.log('[ResQ360 SW] Evicting stale cache:', key);
                    return caches.delete(key);
                })
            );
        }).then(() => self.clients.claim())
    );
});

// Network-First Strategy for Local Application Code (Guarantees fresh code with offline fallback)
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);

    // Don't intercept Supabase API calls or local python api endpoints
    if (url.hostname.includes('supabase.co') || url.pathname.startsWith('/api/')) {
        return;
    }

    // For local app scripts & pages: Network first, fall back to cache if offline
    if (url.origin === location.origin) {
        event.respondWith(
            fetch(event.request).then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200) {
                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
                }
                return networkResponse;
            }).catch(() => {
                return caches.match(event.request).then((cached) => {
                    if (cached) return cached;
                    if (event.request.headers.get('accept')?.includes('text/html')) {
                        return caches.match('./index.html');
                    }
                    return null;
                });
            })
        );
        return;
    }

    // For external CDNs (Leaflet, Lucide, Tailwind): Cache first
    event.respondWith(
        caches.match(event.request).then((cachedResponse) => {
            if (cachedResponse) return cachedResponse;

            return fetch(event.request).then((networkResponse) => {
                if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(event.request, responseToCache);
                    });
                }
                return networkResponse;
            }).catch(() => null);
        })
    );
});
