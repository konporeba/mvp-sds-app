// Lets the Obecność hub, the room screens and the overview open offline after one online visit.
// Static assets are cache-first; those screens and their list JSON are network-first
// with a cache fallback. Everything else (other APIs, POSTs, admin, auth) goes straight to the network.
const VERSION = "v3";
const ASSET_CACHE = `sds-assets-${VERSION}`;
const DATA_CACHE = `sds-data-${VERSION}`;
// Slow mobile connections hang instead of failing: fall back to the cache after this long.
const NETWORK_TIMEOUT_MS = 4000;

const DATA_API = ["/api/attendance", "/api/locations"];
// Marks an answer from the cache, so the screen does not count it as a sync (useLiveSync).
const OFFLINE_HEADER = "X-SDS-Offline";

function isAsset(url) {
  return url.pathname.startsWith("/_astro/") || /\.(?:woff2?|png|ico|svg)$/.test(url.pathname);
}

function isPage(url) {
  return url.pathname === "/participants" || url.pathname === "/workshop" || url.pathname.startsWith("/workshop/");
}

function isDataApi(url) {
  return DATA_API.includes(url.pathname);
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

function fromCache(response) {
  const headers = new Headers(response.headers);
  headers.set(OFFLINE_HEADER, "1");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function networkFirst(request) {
  const cache = await caches.open(DATA_CACHE);
  const hit = await cache.match(request);
  // Without a cached copy there is nothing to fall back to: wait for the network as long as it takes.
  const controller = new AbortController();
  const timer = hit ? setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS) : undefined;
  try {
    const response = await fetch(request, { signal: controller.signal });
    // A redirect means the session ended (sign-in page) and an error is not data: keep the last good copy.
    if (response.ok && !response.redirected) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    if (hit) return fromCache(hit);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([ASSET_CACHE, DATA_CACHE]);
      for (const name of await caches.keys()) {
        if (name.startsWith("sds-") && !keep.has(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isAsset(url)) {
    event.respondWith(cacheFirst(request));
  } else if (request.mode === "navigate" && isPage(url)) {
    event.respondWith(networkFirst(request));
  } else if (isDataApi(url)) {
    event.respondWith(networkFirst(request));
  }
});

// Sent on sign-out: cached pages and lists hold participant names. Assets stay.
self.addEventListener("message", (event) => {
  if (event.data?.type === "clear-data") event.waitUntil(caches.delete(DATA_CACHE));
});
