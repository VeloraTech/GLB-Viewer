/* Registered only after the user opts in to saving GLB Viewer for offline use. */
const CACHE_PREFIX = "glb-viewer-offline-";
const COMPLETE_MARKER = "__glb_viewer_offline_complete__";

async function findCompleteCache(request) {
  const scope = new URL(self.registration.scope);
  const lookup = request.mode === "navigate" ? new URL("index.html", scope).href : request;
  const markerUrl = new URL(COMPLETE_MARKER, scope).href;
  const names = (await caches.keys()).filter(name => name.startsWith(CACHE_PREFIX)).reverse();

  for (const name of names) {
    const cache = await caches.open(name);
    if (!await cache.match(markerUrl)) continue;
    const response = await cache.match(lookup);
    if (response) return response;
  }
  return undefined;
}

self.addEventListener("install", event => {
  // Registration itself does not download application assets. The page starts caching
  // only after the user explicitly accepts the offline-use prompt.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isManifest = url.pathname.endsWith("/asset-manifest.json");
  const forceNetwork = request.cache === "reload" || isManifest;

  event.respondWith((async () => {
    const cached = await findCompleteCache(request);

    if (forceNetwork) {
      try {
        return await fetch(request);
      } catch {
        // The manifest is needed to resume a previously approved offline download.
        if (isManifest && cached) return cached;
        return new Response("Offline asset unavailable", { status: 503, statusText: "Offline" });
      }
    }

    if (cached) return cached;
    try {
      return await fetch(request);
    } catch {
      return new Response("Offline resource unavailable", { status: 503, statusText: "Offline" });
    }
  })());
});
