/**
 * Service Worker untuk Derap — Live Navigation Notification, Offline Map Cache,
 * Background Sync, Periodic Background Sync, Web Push Notifications & Windows Widgets.
 */

const SHELL_CACHE = 'derap-app-shell-v4';
const TILE_CACHE = 'derap-offline-tiles-v1';
const BG_SYNC_CACHE = 'derap-bg-sync-queue-v1';

const PRECACHE_URLS = [
  '/',
  '/manifest.json',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/widgets/derap-nav-widget.json',
  '/widgets/derap-nav-data.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .finally(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith('derap-app-shell-') && key !== SHELL_CACHE
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isTileRequest(url) {
  return (
    url.pathname.startsWith('/api/tiles/') ||
    url.hostname.includes('tile.openstreetmap.org') ||
    url.hostname.includes('tile.opentopomap.org') ||
    url.hostname.includes('tile.memomaps.de') ||
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('basemaps.cartocdn.com') ||
    url.hostname.includes('openfreemap.org')
  );
}

function shouldSkipInterception(request, url) {
  if (request.method !== 'GET') return true;
  if (!url.protocol.startsWith('http')) return true;
  if (url.searchParams.has('net_ping')) return true;
  if (
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('securetoken.googleapis.com') ||
    url.hostname.endsWith('.googleapis.com') ||
    url.hostname.endsWith('.gstatic.com') ||
    url.hostname.includes('firebase')
  ) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (shouldSkipInterception(event.request, url)) {
    return;
  }

  // 1. Jubin Peta (Utamakan Cache Offline apabila tiada rangkaian / muat turun daerah)
  if (isTileRequest(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const exactHit = await cache.match(event.request);
        if (exactHit) {
          return exactHit;
        }

        try {
          const networkResp = await fetch(event.request);
          if (networkResp && (networkResp.ok || networkResp.type === 'opaque')) {
            if (networkResp.ok) {
              cache.put(event.request, networkResp.clone()).catch(() => {});
            }
            return networkResp;
          }
        } catch {
          // Tiada capaian internet: teruskan semakan cache offline
        }

        const ignoreSearchHit = await cache.match(event.request, {
          ignoreSearch: true,
        });
        if (ignoreSearchHit) {
          return ignoreSearchHit;
        }

        // Fallback silang gaya (/api/tiles/<gaya>/z/x/y.png -> /api/tiles/standard/z/x/y.png)
        const apiTileMatch = url.pathname.match(
          /^\/api\/tiles\/[^/]+\/(\d+\/\d+\/\d+(?:\.png)?)/i
        );
        if (apiTileMatch) {
          const standardUrl = `${url.origin}/api/tiles/standard/${apiTileMatch[1]}`;
          const standardHit = await cache.match(standardUrl, {
            ignoreSearch: true,
          });
          if (standardHit) {
            return standardHit;
          }
        }

        return new Response('', { status: 504, statusText: 'Offline Tile Miss' });
      })
    );
    return;
  }

  // 2. Aset Aplikasi Same-Origin (HTML, JS, CSS, Ikon, Manifest, Widgets) -> Network-First dengan Fallback Cache
  if (url.origin === self.location.origin && !url.pathname.startsWith('/api/')) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const networkResp = await fetch(event.request);
          if (networkResp && networkResp.ok) {
            cache.put(event.request, networkResp.clone()).catch(() => {});
          }
          return networkResp;
        } catch {
          const cachedExact = await cache.match(event.request);
          if (cachedExact) return cachedExact;

          if (event.request.mode === 'navigate') {
            const rootFallback = await cache.match('/');
            if (rootFallback) return rootFallback;
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      })
    );
  }
});

// ============================================================================
// Background Sync API: Menyegerakkan tugasan tertunda (laporan jalan / nota)
// secara automatik apabila sambungan rangkaian kembali stabil
// ============================================================================
async function processDeferredBackgroundTasks(tag) {
  try {
    const queueCache = await caches.open(BG_SYNC_CACHE);
    const queuedRequests = await queueCache.keys();
    for (const req of queuedRequests) {
      try {
        const res = await queueCache.match(req);
        if (!res) continue;
        const payload = await res.json();
        if (payload && payload.endpoint) {
          const response = await fetch(payload.endpoint, {
            method: payload.method || 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload.body || {}),
          });
          if (response.ok) {
            await queueCache.delete(req);
          }
        } else {
          await queueCache.delete(req);
        }
      } catch {
        // Kekalkan dalam giliran untuk cubaan Background Sync seterusnya
      }
    }
  } catch {
    // Abaikan jika Cache Storage tidak tersedia
  }

  // Maklumkan semua tetingkap aplikasi Derap yang terbuka supaya menyegerakkan simpanan setempat
  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  for (const client of clients) {
    client.postMessage({
      type: 'DERAP_BACKGROUND_SYNC_COMPLETE',
      tag,
      timestamp: Date.now(),
    });
  }
}

self.addEventListener('sync', (event) => {
  if (
    event.tag === 'derap-background-sync' ||
    event.tag === 'derap-sync-reports' ||
    event.tag === 'derap-sync-notes'
  ) {
    event.waitUntil(processDeferredBackgroundTasks(event.tag));
  }
});

// ============================================================================
// Periodic Background Sync API: Mengemas kini data peta, manifest & widget
// secara berkala di latar belakang walaupun aplikasi belum dibuka
// ============================================================================
async function runPeriodicBackgroundRefresh() {
  try {
    const shellCache = await caches.open(SHELL_CACHE);
    const refreshUrls = [
      '/manifest.json',
      '/widgets/derap-nav-widget.json',
      '/widgets/derap-nav-data.json',
    ];
    await Promise.all(
      refreshUrls.map(async (url) => {
        try {
          const resp = await fetch(url, { cache: 'no-cache' });
          if (resp && resp.ok) {
            await shellCache.put(url, resp.clone());
          }
        } catch {
          // Luar talian: kekalkan versi sedia ada dalam cache
        }
      })
    );
  } catch {
    // Abaikan ralat cache
  }

  await refreshDerapWidget('Sedia untuk navigasi · Data dikemas kini');

  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  for (const client of clients) {
    client.postMessage({
      type: 'DERAP_PERIODIC_SYNC_COMPLETE',
      timestamp: Date.now(),
    });
  }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'derap-periodic-sync') {
    event.waitUntil(runPeriodicBackgroundRefresh());
  }
});

// ============================================================================
// Web Push Notifications API: Papar notifikasi pop-up walaupun aplikasi ditutup
// ============================================================================
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Derap — Amaran Jalan Raya',
    body: 'Kemas kini laluan dan makluman trafik terkini tersedia.',
    url: '/',
    tag: 'derap-push-alert',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
      };
    } catch {
      const textBody = event.data.text();
      if (textBody) {
        payload.body = textBody;
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || '/pwa-192x192.png',
      badge: payload.badge || '/pwa-192x192.png',
      tag: payload.tag || 'derap-push-alert',
      renotify: true,
      data: { url: payload.url || '/' },
      actions: [
        { action: 'open', title: 'Buka Derap' },
        { action: 'dismiss', title: 'Tutup' },
      ],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;

  const targetUrl =
    (event.notification &&
      event.notification.data &&
      event.notification.data.url) ||
    '/';

  // Memfokuskan semula tetingkap aplikasi Derap ke skrin navigasi penuh
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});

// ============================================================================
// Windows Widgets API (Adaptive Cards): Kemas kini & interaksi papan widget
// ============================================================================
async function refreshDerapWidget(statusText) {
  if (!('widgets' in self) || !self.widgets) return;
  try {
    const templateResp = await fetch('/widgets/derap-nav-widget.json');
    if (!templateResp.ok) return;
    const template = await templateResp.text();
    const nowStr = new Date().toLocaleTimeString('ms-MY', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const data = JSON.stringify({
      iconUrl: '/pwa-192x192.png',
      title: 'Derap — Navigasi Malaysia',
      subtitle: 'Peta OpenStreetMap & 3D OpenFreeMap sedia digunakan',
      statusText: statusText || 'Sedia untuk memulakan perjalanan',
      lastUpdated: `Dikemas kini ${nowStr}`,
    });
    await self.widgets.updateByTag('derap-nav-widget', { template, data });
  } catch {
    // Abaikan jika API Widgets tidak disokong pada platform semasa
  }
}

self.addEventListener('widgetinstall', (event) => {
  event.waitUntil(refreshDerapWidget('Widget Derap dipasang'));
});

self.addEventListener('widgetresume', (event) => {
  event.waitUntil(refreshDerapWidget('Sedia untuk memulakan perjalanan'));
});

self.addEventListener('widgetclick', (event) => {
  if (event.action === 'refresh') {
    event.waitUntil(refreshDerapWidget('Status navigasi disegarkan'));
  }
});
