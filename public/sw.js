// Lưu sẵn ứng dụng để mở nhanh / dùng khi mạng yếu. Đổi VERSION khi cập nhật form.
const VERSION = "hd-v22";
self.addEventListener("install", (e) => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const heavy = url.pathname.includes("/vendor/") || (url.pathname.includes("/assets/sites/") && url.pathname.endsWith(".png"));
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (heavy) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
    }
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request)) || Response.error();
    }
  })());
});
