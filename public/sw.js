/* 껍데기(시각표만) 캐시한다. 비행기·공항철도 같은 실시간은 새로 받아 온다.
   public/ 안의 무엇이든 고쳤으면 V 를 올려라. 안 올리면 옛 화면이 계속 나온다. */
const V = "ddak-v14";
const SHELL = ["/", "/style.css", "/app.css", "/core.js", "/tool.js", "/icons.js", "/demo.js", "/icon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.startsWith("/api/")) return; // 실시간은 캐시하지 않는다

  // 화면(HTML)은 네트워크 우선. V 를 깜빡해도 옛 화면이 안 나온다. 끊기면 캐시로 떨어진다
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request).then((res) => {
        const cp = res.clone();
        caches.open(V).then((c) => c.put(e.request, cp));
        return res;
      }).catch(() => caches.match(e.request).then((hit) => hit || caches.match("/")))
    );
    return;
  }

  // 나머지 정적 파일은 캐시 우선
  e.respondWith(
    caches.match(e.request).then((hit) =>
      hit || fetch(e.request).then((res) => {
        if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(e.request, cp)); }
        return res;
      }).catch(() => hit)
    )
  );
});
