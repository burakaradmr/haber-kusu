// Yalnız bildirim içindir; sayfaları saklamaz, böylece uygulama hep güncel açılır.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let n = {};
  try { n = e.data.json().notification || {}; } catch { /* boş bildirim de gösterilmek zorunda */ }
  e.waitUntil(self.registration.showNotification(n.title || "Yeni mesaj", {
    body: n.body || "",
    tag: n.tag || "mesaj",
    renotify: n.renotify !== false,
    icon: "/icon-192.png",
    badge: "/badge.png",
    lang: "tr",
    data: { url: n.navigate || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin);
  // Adres değişmiş olabilir; her zaman bu uygulamanın içinde kal.
  const target = self.location.origin + url.pathname + url.search;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true }))[0];
    if (!open) return self.clients.openWindow(target);
    open.postMessage({ open: url.search });
    return open.focus();
  })());
});
