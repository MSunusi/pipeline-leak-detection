// The demo has moved. Remove the old offline copy so that browsers follow the redirect.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k === "spillmark-1").map(k => caches.delete(k)))).then(() => self.registration.unregister()).then(() => self.clients.matchAll({ type: "window" })).then(cs => cs.forEach(c => c.navigate(c.url)))));
