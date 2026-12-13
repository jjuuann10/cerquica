const SHELL_CACHE = "cerquica-shell-v1";
const PHOTOS_CACHE = "cerquica-photos-v1";
const MAX_CACHED_PHOTOS = 250;

const SHELL_ASSETS = ["/marco", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== PHOTOS_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function trimCacheLru(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

function isCacheableMediaImage(url, request) {
  if (request.headers.has("range")) return false;
  const pathname = url.pathname.toLowerCase();
  if (pathname.endsWith("/sync/version.json") || pathname.startsWith("/api/")) return false;
  if (pathname.includes("/thumbs/")) return true;
  if (pathname.includes("/media/") && /\.(webp|jpe?g|png|gif)$/.test(pathname)) return true;
  return false;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Never intercept API or sync/version.json or video range requests
  if (url.pathname.startsWith("/api/") || url.pathname.endsWith("version.json") || request.headers.has("range")) {
    return;
  }

  // Cache-First for R2 photos and thumbnails (200 OK only)
  if (isCacheableMediaImage(url, request)) {
    event.respondWith(
      caches.open(PHOTOS_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && response.status === 200) {
            cache.put(request, response.clone()).then(() => trimCacheLru(PHOTOS_CACHE, MAX_CACHED_PHOTOS));
          }
          return response;
        } catch {
          return Response.error();
        }
      })
    );
    return;
  }

  // Network-First with cache fallback for same-origin navigation & static shell
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && (request.mode === "navigate" || url.pathname.startsWith("/_next/static/"))) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          if (request.mode === "navigate") {
            return caches.match("/marco");
          }
          return Response.error();
        })
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = { title: "❤️ Cerquica", body: "Alguien acaba de pensar en ti.", url: "/enviar" };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    if (event.data) payload.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: payload.url || "/enviar" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/enviar";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(targetUrl) && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
