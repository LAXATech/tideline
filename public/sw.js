const CACHE_NAME = 'tideline-shell-v1';
const APP_SHELL = [
  '/manifest.webmanifest',
  '/icons/tideline.svg',
  '/icons/tideline-192.png',
  '/icons/tideline-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith('tideline-shell-') && key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request));
    return;
  }
  if (url.pathname === '/manifest.webmanifest' || url.pathname.startsWith('/icons/')) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'Tideline', body: 'You have a new update.' };
  }

  const title = typeof payload.title === 'string' ? payload.title.slice(0, 120) : 'Tideline';
  const body = typeof payload.body === 'string' ? payload.body.slice(0, 300) : 'You have a new update.';
  const tag = typeof payload.tag === 'string' ? payload.tag.slice(0, 100) : 'tideline-update';
  const target = typeof payload.url === 'string' ? payload.url : '/';
  const safeUrl = new URL(target, self.location.origin);
  const url = safeUrl.origin === self.location.origin ? safeUrl.href : self.location.origin;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/tideline-192.png',
      badge: '/icons/tideline-192.png',
      tag,
      renotify: false,
      data: { url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url;
  const url = new URL(typeof target === 'string' ? target : '/', self.location.origin);
  const safeUrl = url.origin === self.location.origin ? url.href : self.location.origin;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.navigate(safeUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(safeUrl);
    })
  );
});
