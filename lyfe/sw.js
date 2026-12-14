/* Lyfe service worker - offline app shell for the installed Android/PWA app.
   HTML is network-first (always fresh when online); versioned assets cache-first. */
"use strict";

const CACHE = "lyfe-studio-8";
const SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=aero-core-14",
  "./supabase-config.js?v=aero-core-12",
  "./cloud.js?v=aero-core-12",
  "./aero-core.js?v=lyfe-7",
  "./aero-knowledge.js?v=aero-core-10",
  "./app.js?v=lyfe-7",
  "./connect.html",
  "./connect.css?v=people7",
  "./identity.css?v=7",
  "./connect.js?v=people7",
  "../assets/lyfe.svg",
  "../assets/sonne-home/geist.woff2",
  "../assets/sonne-home/orbit.webp",
  "../assets/SonneSystemsCompanyLogo.svg",
  "./connect.webmanifest",
  "./privacy.html",
  "./legal.css?v=2",
  "../assets/lyfe_connect_logo.png",
  "../assets/lyfe_connect_logo.svg",
  "../assets/lyfe-aero.svg",
  "../assets/lyfe_logo.png",
  "./manifest.webmanifest",
  "./icon-192.png?v=lyfe-7",
  "./favicon-32.png?v=lyfe-7",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("lyfe-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // never touch the user's data or third-party APIs (Ollama, Wikipedia, fonts, photos)
  if (url.origin !== location.origin) return;

  const isDoc = req.mode === "navigate" ||
    (req.headers.get("accept") || "").includes("text/html");

  if (isDoc) {
    // network-first so the app shell updates the moment you're online
    e.respondWith(
      fetch(req, { cache: "no-store" }).then((res) => {
        const copy = res.clone();
        const pageKey = url.pathname.endsWith("/connect.html") ? "./connect.html" : "./index.html";
        caches.open(CACHE).then((c) => c.put(pageKey, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req).then((h) => h || caches.match(url.pathname.endsWith("/connect.html") ? "./connect.html" : "./index.html")))
    );
    return;
  }

  // the cloud config must never be served stale: filling in the Supabase keys
  // later has to take effect without bumping a version. Network-first, with the
  // cache only as an offline fallback.
  if (url.pathname.endsWith("supabase-config.js")) {
    e.respondWith(
      fetch(req, { cache: "no-store" }).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req))
    );
    return;
  }

  // versioned static assets: cache-first, then fill the cache
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.status === 200 && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => Response.error()))
  );
});
