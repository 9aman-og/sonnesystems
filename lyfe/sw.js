/* Lyfe service worker: opens the app without a connection.
   Pages come from the network first, so a new version shows at once. Files with
   a ?v= number come from the cache first.
   When a file in NEEDED or EXTRA changes: raise its ?v= here and in the pages,
   and raise CACHE. */
"use strict";

const CACHE = "lyfe-shell-21";

/* Lyfe cannot open without these. If one fails to download, the update is
   dropped and the installed version keeps working. */
const NEEDED = [
  "./index.html",
  "./people.html",
  "./boot.js?v=19",
  "./styles.css?v=19",
  "./identity.css?v=19",
  "./desk.css?v=19",
  "./connect.css?v=19",
  "./connect.js?v=19",
  "./supabase-config.js?v=aero-core-12",
  "./cloud.js?v=19",
  "./aero-core.js?v=19",
  "./aero-knowledge.js?v=aero-core-10",
  "./when.js?v=1",
  "./desk.js?v=19",
  "./app.js?v=19",
  "../aero/workspace.js?v=13",
  "../assets/sonne-home/movement.css?v=21",
  "../assets/sonne-home/movement.js?v=21",
];
const EXTRA = [
  "../aero/reader.js?v=1",
  "../aero/aero.css?v=1",
  "../aero/planner.js?v=1",
  "../aero/promises.js?v=1",
  "../aero/changes.js?v=1",
  "../aero/engine.js?v=1",
  "../aero/review.js?v=1",
  "./lyfe.svg?v=18",
  "../assets/lyfe-aero.svg?v=14",
  "../assets/sonne-home/geist.woff2",
  "./assets/ridge.webp",
  "./manifest.webmanifest",
  "./icon-192.png?v=lyfe-13",
  "./icon-192.png",
  "./icon-512.png",
  "../assets/SonneSystemsCompanyLogo.svg",
  "./connect.html",
  "./network.js?v=19",
  "./network.css?v=12",
  "../assets/lyfe_connect_logo.svg",
  "./connect.webmanifest",
  "./connect-512.png",
  "./privacy.html",
  "./legal.css?v=2",
];

// past the browser's own cache, which may still hold the previous page
const fresh = (url) => new Request(url, { cache: "reload" });

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(async (cache) => {
    await cache.addAll(NEEDED.map(fresh));
    await Promise.allSettled(EXTRA.map((url) => cache.add(fresh(url))));
    await self.skipWaiting();
  }));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("lyfe-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const PAGES = ["./index.html", "./people.html", "./connect.html", "./privacy.html"];

/* The network, or the saved copy if there is no answer within three seconds. */
async function page(request, key) {
  const cache = await caches.open(CACHE), saved = await cache.match(key);
  const online = fetch(request, { cache: "no-store" }).then((res) => {
    if (res.ok && !res.redirected) cache.put(key, res.clone()).catch(() => {});
    return res;
  });
  if (!saved) return online;
  return Promise.race([
    online.catch(() => saved),
    new Promise((resolve) => setTimeout(resolve, 3000, saved)),
  ]).then((res) => (res.status >= 500 ? saved : res));
}

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  // never touch the person's data or another site
  if (req.method !== "GET" || url.origin !== location.origin) return;

  if (req.mode === "navigate") {
    const key = url.pathname === "/lyfe/" ? "./index.html" : "./" + url.pathname.split("/").pop();
    if (PAGES.includes(key)) e.respondWith(page(req, key));
    return;
  }

  // the account settings must never be stale: network first
  if (url.pathname.endsWith("/supabase-config.js")) {
    e.respondWith(fetch(req, { cache: "no-store" }).then((res) => {
      const copy = res.clone();
      if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(req)));
    return;
  }

  if (req.headers.has("authorization") || !/\.(?:js|css|woff2?|png|svg|webp|webmanifest)$/i.test(url.pathname)) return;
  if ([...url.searchParams.keys()].some((k) => k !== "v")) return;
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.status === 200 && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }))
  );
});
