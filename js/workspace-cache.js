"use strict";

// Workers share an origin. Each worker owns only its shell cache and handles
// a finite set of public files, leaving account and workspace APIs alone.
function cacheWorkspace({ name, owns, pages, assets, refresh = [] }) {
  const resolve = (path) => new URL(path, self.location.href).href;
  const pageKeys = new Map(Object.entries(pages).map(([path, key]) => [
    new URL(resolve(path)).pathname,
    resolve(key),
  ]));
  const refreshKeys = new Set(refresh.map(resolve));
  const assetKeys = new Set([...assets.map(resolve), ...refreshKeys]);
  const shell = [...new Set([...pageKeys.values(), ...assetKeys])];

  self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(name).then((cache) => cache.addAll(shell)).then(() => self.skipWaiting()));
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== name && owns.test(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()));
  });

  self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    const isPage = request.mode === "navigate" || (request.headers.get("accept") || "").includes("text/html");
    const key = isPage ? pageKeys.get(url.pathname) : assetKeys.has(url.href) ? url.href : null;
    if (!key) return;
    const networkFirst = isPage || refreshKeys.has(key);

    event.respondWith((async () => {
      const cache = await caches.open(name).catch(() => null);
      if (cache && !networkFirst) {
        const cached = await cache.match(key);
        if (cached) return cached;
      }
      try {
        const response = await fetch(request, networkFirst ? { cache: "no-store" } : undefined);
        if (cache && response.ok && response.type === "basic" && !response.redirected) {
          await cache.put(key, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        return (cache && await cache.match(key)) || Response.error();
      }
    })());
  });
}
