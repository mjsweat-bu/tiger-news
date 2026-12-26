// Service worker: shows push notifications, opens the right screen when one
// is tapped, and keeps a copy of the app + latest news for weak signal.
const CACHE = 'tiger-news-v6';
const SHELL = ['/', '/app.css', '/app.js', '/social.js', '/update.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// Network first (always the newest news and app version), cached copy if offline.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const cacheable = url.pathname === '/api/data' || !url.pathname.startsWith('/api/');
  if (!cacheable) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req.mode === 'navigate' ? '/' : req, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(req.mode === 'navigate' ? '/' : req, { ignoreSearch: true });
        if (hit) return hit;
        throw err;
      }
    })(),
  );
});

self.addEventListener('push', (event) => {
  let p = {};
  try {
    p = event.data ? event.data.json() : {};
  } catch {
    p = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(p.title || 'Tiger News', {
      body: p.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: p.id || undefined,
      data: { url: p.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        try {
          await client.focus();
        } catch {}
        client.postMessage({ type: 'navigate', url: target });
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
