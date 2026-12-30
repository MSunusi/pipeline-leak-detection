// Keeps the whole app on the device so that it works with no network.
// Change VERSION whenever any file changes, or phones keep the old copy.
const VERSION = "spillmark-1";
const FILES = ["./", "index.html", "css/app.css", "js/app.js", "js/measure.js", "js/detector.js", "js/store.js", "icon.svg", "icon-192.png", "icon-512.png", "manifest.webmanifest", "data/countries.geojson", "samples/scenes.json", "samples/laterite.jpg", "samples/sand.jpg", "samples/clay.jpg", "vendor/leaflet/leaflet.css", "vendor/leaflet/leaflet.js", "vendor/fonts/archivo.woff2", "vendor/fonts/atkinson.woff2", "vendor/ort/ort.wasm.min.mjs", "vendor/ort/ort-wasm-simd-threaded.mjs", "vendor/ort/ort-wasm-simd-threaded.wasm", "model/leak-detector.onnx"];
self.addEventListener("install", e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("spillmark-") && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => { if (e.request.method === "GET" && new URL(e.request.url).origin === location.origin) e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))); });
