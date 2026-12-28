// Tadber lightweight PWA service worker (Option B).
// Caches app shell/static assets only. API requests are network-first and never cached with secrets.
const VERSION = "tadber-web-v2";
const SHELL_CACHE = VERSION + "-shell";
const SHELL_ASSETS = ["/store", "/manifest.webmanifest", "/icons/icon.svg", "/icons/maskable.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("tadber-web-") && k !== SHELL_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for APIs (fresh availability/orders), no cache.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(req).catch(() => new Response(JSON.stringify({ ok:false, error:"offline" }), { status: 503, headers: { "Content-Type": "application/json" } })));
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(fetch(req).then((res) => {
      const copy = res.clone(); caches.open(SHELL_CACHE).then((c) => c.put(req, copy)); return res;
    }).catch(async () => (await caches.match(req)) || (await caches.match("/store")) || Response.error()));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(caches.match(req).then((cached) => cached || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL_CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});
