"use strict";

const CACHE = "landyshevaya-pwa-v2";
const ROOT = new URL("./", self.location.href);
const INDEX = new URL("index.html", ROOT).href;
const ASSETS = ["index.html", "style.css?v=2", "app.js?v=2", "schedule.json", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
const CACHED_URLS = new Set(ASSETS.map(path => new URL(path, ROOT).href));

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...CACHED_URLS])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith("landyshevaya-pwa-") && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const appNavigation = event.request.mode === "navigate" &&
    url.origin === ROOT.origin && (url.pathname === ROOT.pathname || url.pathname === new URL(INDEX).pathname);
  if (!appNavigation && !CACHED_URLS.has(url.href)) return;
  const key = appNavigation ? INDEX : url.href;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request, appNavigation ? { cache: "no-cache" } : undefined);
      if (response.ok) {
        try { await cache.put(key, response.clone()); } catch { /* The response is still usable online. */ }
        return response;
      }
      return (await cache.match(key)) || response;
    } catch (error) {
      const cached = await cache.match(key);
      if (cached) return cached;
      throw error;
    }
  })());
});
