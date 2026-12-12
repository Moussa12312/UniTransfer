/* UniTransfer Service Worker — Web Push hors app + Cache Shell Public (C6 durci) */

const CACHE_VERSION = 'unitransfer-v3';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;

// C6 : uniquement des ressources publiques (JAMAIS de donnees authentifiees ou /api/*)
const PRECACHE_URLS = [
  '/login',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/logo-unitransfer.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url)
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
  // Purge automatiquement les anciennes versions de cache (dont unitransfer-v2-data)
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

  if (req.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  // C6 : JAMAIS de mise en cache des endpoints API (donnees personnelles / financieres)
  if (url.pathname.startsWith('/api/')) return;

  // Assets statiques publics Next.js / icônes : Cache-First avec rafraîchissement réseau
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

  // Navigations HTML : Network-First, repli sur /login hors ligne
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const fallback = await caches.match('/login');
        return (
          fallback ||
          new Response(
            '<!doctype html><html lang="fr"><body style="font-family:sans-serif;padding:24px;background:#f3f6fb;color:#0a2558"><h2>UniTransfer — Hors ligne</h2><p>Connexion réseau requise pour accéder à vos opérations financières sécurisées.</p></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          )
        );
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
