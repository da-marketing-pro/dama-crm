const CACHE_NAME = "dama-crm-static-v2";

const PRECACHE_ASSETS = [
  "/manifest.json",
  "/apple-touch-icon.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/logo.png",
];

const STATIC_EXT_REGEX = /\.(?:js|css|woff2?|ttf|otf|eot|png|jpe?g|webp|svg|ico)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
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
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // 1. Network-Only for non-GET methods (POST/PUT/DELETE, Server Actions, mutations)
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  // 2. Network-Only for cross-origin requests
  if (url.origin !== self.location.origin) {
    return;
  }

  // 3. Strictly Network-Only for all API routes (clients, deals, tasks, chats, auth, webhooks)
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(request));
    return;
  }

  // 4. Strictly Network-Only for Next.js App Router RSC/Server Action fetches & HTML page navigations
  if (
    request.mode === "navigate" ||
    request.headers.get("RSC") === "1" ||
    request.headers.has("Next-Action") ||
    (request.headers.get("Accept") || "").includes("text/html")
  ) {
    return;
  }

  // 5. Cache-First for immutable Next.js static bundles (JS, CSS, fonts)
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            if (response && response.ok && response.type === "basic") {
              cache.put(request, response.clone());
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // 6. Stale-While-Revalidate for other static assets (fonts, icons, images, manifest)
  if (
    STATIC_EXT_REGEX.test(url.pathname) ||
    url.pathname === "/manifest.json"
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((response) => {
              if (response && response.ok && response.type === "basic") {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => cached);

          return cached || networkFetch;
        })
      )
    );
  }
});

// ================= WEB PUSH NOTIFICATIONS =================
self.addEventListener("push", (event) => {
  let payload = {
    title: "DAMA CRM",
    body: "Новое событие в CRM",
    url: "/",
    tag: "dama-crm-notification",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/icon-192x192.png",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...(typeof parsed === "object" && parsed !== null ? parsed : {}),
      };
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  const notificationOptions = {
    body: payload.body,
    icon: payload.icon || "/icons/icon-192x192.png",
    badge: payload.badge || "/icons/icon-192x192.png",
    tag: payload.tag || "dama-crm-notification",
    renotify: true,
    data: {
      url: payload.url || "/",
    },
  };

  event.waitUntil(
    self.registration.showNotification(payload.title || "DAMA CRM", notificationOptions)
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const rawUrl =
    (event.notification && event.notification.data && event.notification.data.url) || "/";
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin)) {
            if ("navigate" in client && client.url !== targetUrl) {
              return client.navigate(targetUrl).then((navigatedClient) => {
                if (navigatedClient && "focus" in navigatedClient) {
                  return navigatedClient.focus();
                }
                return client.focus();
              });
            }
            if ("focus" in client) {
              return client.focus();
            }
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
