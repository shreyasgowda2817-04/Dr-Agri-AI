const CACHE_NAME = 'dr-agri-v7';
const urlsToCache = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/favicon.ico?v=2',
  '/icons/favicon-16x16.png?v=2',
  '/icons/favicon-32x32.png?v=2',
  '/icons/apple-touch-icon.png?v=2',
  '/icons/icon-192x192.png?v=2'
];

self.addEventListener('install', event => {
  // Activate immediately without waiting for existing clients to close
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
  );
});

self.addEventListener('activate', event => {
  // Clean up all legacy caches (agrivision-v1, agrivision-v2, etc.)
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME) {
            console.log('[SW] Deleting legacy cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  // Claim clients immediately so the updated SW takes control
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  // Ignore non-GET requests and non-HTTP(S) schemes (e.g. chrome-extension://)
  if (event.request.method !== 'GET') {
    return;
  }
  let reqProtocol = '';
  try {
    reqProtocol = new URL(event.request.url).protocol;
  } catch {
    return;
  }
  if (reqProtocol !== 'http:' && reqProtocol !== 'https:') {
    return;
  }

  // Never cache API requests or Vite development requests
  if (
    event.request.url.includes('/api/v1/') || 
    event.request.url.includes('@vite') || 
    event.request.url.includes('@react-refresh') ||
    event.request.url.includes('/src/') ||
    event.request.url.includes('node_modules')
  ) {
    return;
  }

  // Network-first for manifest.json and page navigation (HTML)
  // Ensures updated branding, splash screen, and theme color are never trapped by stale cache
  const isNav = event.request.mode === 'navigate';
  const isManifest = event.request.url.includes('manifest.json');

  if (isNav || isManifest) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response && response.status === 200) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, responseClone).catch(() => {});
            });
          }
          return response;
        })
        .catch(async () => {
          // If offline, fall back to cached version
          const cache = await caches.open(CACHE_NAME);
          const cachedResponse = await cache.match(isNav ? '/index.html' : '/manifest.json');
          if (cachedResponse) return cachedResponse;
          return new Response('Network error occurred. Please check your internet connection.', { 
            status: 408, 
            headers: { 'Content-Type': 'text/plain' } 
          });
        })
    );
    return;
  }

  // Cache-first with background revalidation for static assets
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        if (response) {
          return response;
        }

        return fetch(event.request).then(networkResponse => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const respClone = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, respClone).catch(() => {});
            });
          }
          return networkResponse;
        }).catch(async () => {
          return new Response('Offline asset unavailable.', { status: 404 });
        });
      })
  );
});

// Standards-based Web Push background notification display
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { title: 'Dr Agri AI', body: event.data.text() };
  }
  const title = data.title || 'Dr Agri AI';
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192x192.png?v=2',
    badge: '/icons/icon-96x96.png?v=2',
    tag: data.id || data.category || 'dragri-alert',
    data: { url: data.url || '/notifications' },
    renotify: false,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/notifications';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
