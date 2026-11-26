/**
 * ============================================================================
 * SERVICE WORKER - PRESENSI GURU SMP N 1 MEKARJAYA
 * Strategi:
 * - App Shell: Precache dengan fallback aman agar tetap terbuka saat offline.
 * - API Google Apps Script: Network-only (tidak pernah di-cache agar data akurat).
 * - CDN (Tailwind) & Gambar Logo Drive: Stale-While-Revalidate / Cache-First.
 * ============================================================================
 */

const CACHE_VERSION = 'presensi-smpn1-mekarjaya-v5.0.0';
const RUNTIME_CACHE = 'presensi-runtime-v2.0.0';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './config.js',
  './js/sync.js',
  './js/analytics-engine.js',
  './js/admin.js',
  './js/presensi.js',
  './js/galeri.js',
  './js/rekap.js',
  './js/statistik.js',
  './assets/logo-sekolah.png',
  './assets/logo-pemkab.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      // Gunakan caching per item agar satu aset opsional yang belum ada tidak menggagalkan instalasi SW
      await Promise.allSettled(
        CORE_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // 1. Jangan pernah cache non-GET atau request API Google Apps Script
  if (
    request.method !== 'GET' ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com')
  ) {
    return;
  }

  // 2. Navigasi halaman HTML: Network-First dengan fallback ke cache index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', clone));
          return response;
        })
        .catch(() => caches.match('./index.html').then((res) => res || caches.match('./')))
    );
    return;
  }

  // 3. Aset lintas origin (Tailwind CDN, Google Fonts, Gambar Google Drive): Stale-While-Revalidate
  if (url.origin !== self.location.origin) {
    if (
      url.hostname.includes('cdn.tailwindcss.com') ||
      url.hostname.includes('fonts.googleapis.com') ||
      url.hostname.includes('fonts.gstatic.com') ||
      url.hostname.includes('lh3.googleusercontent.com')
    ) {
      event.respondWith(
        caches.open(RUNTIME_CACHE).then(async (cache) => {
          const cached = await cache.match(request);
          const networkPromise = fetch(request)
            .then((networkResp) => {
              if (networkResp && (networkResp.status === 200 || networkResp.type === 'opaque')) {
                cache.put(request, networkResp.clone());
              }
              return networkResp;
            })
            .catch(() => null);
          return cached || networkPromise || new Response('', { status: 503 });
        })
      );
    }
    return;
  }

  // 4. Aset statis lokal (JS, manifest, gambar assets/): Cache-First lalu update di latar belakang
  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(request);
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      return cached || networkFetch;
    })
  );
});