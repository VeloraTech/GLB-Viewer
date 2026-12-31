import test from "node:test";
import assert from "node:assert/strict";
import { cacheOfflineAssets } from "../ui/src/offline/offline-cache.js";

function memoryCache() {
  const values = new Map();
  return {
    values,
    async match(key) { return values.get(String(key)); },
    async put(key, response) { values.set(String(key), response.clone()); },
  };
}

test("downloads all required assets and reports progress", async () => {
  const cache = memoryCache();
  const progress = [];
  const result = await cacheOfflineAssets({
    manifest: { assets: ["index.html", "assets/viewer.js"] },
    baseUrl: "https://example.test/GLB-Viewer/web/",
    cache,
    fetcher: async url => new Response(url, { status: 200 }),
    wait: async () => {},
    onProgress: event => progress.push(event),
  });

  assert.deepEqual(result, { completed: 2, total: 2 });
  assert.equal(cache.values.size, 2);
  assert.equal(progress.at(-1).completed, 2);
});

test("retries a failed asset at most three times", async () => {
  const cache = memoryCache();
  let attempts = 0;
  await assert.rejects(
    cacheOfflineAssets({
      manifest: { assets: ["index.html"] },
      baseUrl: "https://example.test/web/",
      cache,
      fetcher: async () => { attempts += 1; throw new Error("offline"); },
      wait: async () => {},
    }),
    /after 3 attempts/,
  );
  assert.equal(attempts, 3);
});

test("reuses unchanged hashed assets but refreshes index.html", async () => {
  const previous = memoryCache();
  const next = memoryCache();
  const baseUrl = "https://example.test/web/";
  await previous.put(new URL("assets/chunk-a.js", baseUrl).href, new Response("unchanged"));
  await previous.put(new URL("index.html", baseUrl).href, new Response("old index"));
  let fetched = [];

  await cacheOfflineAssets({
    manifest: { assets: ["index.html", "assets/chunk-a.js"] },
    baseUrl,
    cache: next,
    previousCaches: [previous],
    fetcher: async url => {
      fetched.push(url);
      return new Response(url.endsWith("index.html") ? "new index" : "network chunk");
    },
    wait: async () => {},
  });

  assert.equal(fetched.length, 1);
  assert.match(fetched[0], /index\.html$/);
  assert.equal(await (await next.match(new URL("assets/chunk-a.js", baseUrl).href)).text(), "unchanged");
  assert.equal(await (await next.match(new URL("index.html", baseUrl).href)).text(), "new index");
});

test("rejects paths that escape the viewer scope", async () => {
  await assert.rejects(
    cacheOfflineAssets({
      manifest: { assets: ["../../outside.js"] },
      baseUrl: "https://example.test/web/",
      cache: memoryCache(),
      wait: async () => {},
    }),
    /outside the viewer scope/,
  );
});
