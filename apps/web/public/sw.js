/* UniTransfer Service Worker — Web Push hors app + Mode Hors Ligne PWA */

const CACHE_VERSION = 'unitransfer-v2';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const DATA_CACHE = `${CACHE_VERSION}-data`;

const PRECACHE_URLS = [
  '/',
  '/login',
  '/operator',
  '/operator/payouts',
  '/operator/cashbox',
  '/operator/history',
  '/operator/notifications',
  '/operator/transfers/new',
  '/operator/tickets',
  '/operator/deposits',
  '/operator/profile',
  '/owner',
  '/owner/dashboard',
  '/owner/transfers',
  '/owner/operators',
  '/owner/activities',
  '/owner/commissions',
  '/owner/notifications',
  '/owner/reports',
  '/owner/settings',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/logo-unitransfer.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      // Cache chaque ressource de façon résiliente sans bloquer l'installation
      await Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url, { credentials: 'include' })
            .then((res) => {
              if (res && res.ok) return cache.put(url, res);
            })
            .catch(() => {}),
        ),
      );
    }),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Ne jamais intercepter ni cacher les écritures financières (Section 18.5)
  if (req.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  // 1. Assets statiques Next.js / images : Cache-First avec mise à jour réseau
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.webmanifest')
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const clone = res.clone();
              caches.open(SHELL_CACHE).then((c) => c.put(req, clone));
            }
            return res;
          })
          .catch(() => cached);
        return cached || net;
      }),
    );
    return;
  }

  // 2. Lecture API GET (soldes, transferts, notifications, config) : Network-First + Cache Hors Ligne
  if (url.pathname.startsWith('/api/v1/')) {
    // Exclure PDF / exports lourds du cache JSON
    if (url.pathname.endsWith('.pdf') || url.pathname.endsWith('.csv')) return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(DATA_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          return new Response(
            JSON.stringify({
              offline: true,
              message: 'Mode hors ligne — donnée non encore mise en cache.',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }),
    );
    return;
  }

  // 3. Navigations HTML : Network-First avec fallback sur cache offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          const fallback = await caches.match('/operator');
          return fallback || caches.match('/login');
        }),
    );
  }
});

// ============================================================================
// NOTIFICATIONS WEB PUSH HORS APPLICATION (style WhatsApp sur iOS / Android / PC)
// ============================================================================
self.addEventListener('push', (event) => {
  let data = {
    title: 'UniTransfer',
    body: 'Nouvelle activité sur votre espace UniTransfer.',
    url: '/',
    tag: 'unitransfer-notif',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch {
      data.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag,
      renotify: true,
      vibrate: [200, 100, 200],
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.focus();
            if ('navigate' in client) {
              return client.navigate(targetUrl);
            }
            return client;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      }),
  );
});
