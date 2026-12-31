export const CACHE_PREFIX = "glb-viewer-offline-";

const defaultWait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

/**
 * Save a manifest's same-origin assets into one versioned cache.
 * Existing assets in the target cache are retained; unchanged hashed assets can be copied
 * from the last complete cache. index.html is always fetched for a new cache version.
 */
export async function cacheOfflineAssets({
  manifest,
  baseUrl,
  cache,
  previousCaches = [],
  fetcher = fetch,
  onProgress = () => {},
  retries = 3,
  wait = defaultWait,
}) {
  if (!manifest || !Array.isArray(manifest.assets) || !manifest.assets.length) {
    throw new TypeError("The offline manifest must contain an assets array.");
  }
  if (!Number.isInteger(retries) || retries < 1) {
    throw new TypeError("The retry count must be a positive integer.");
  }

  const base = new URL(baseUrl);
  const assets = [...new Set(manifest.assets)];
  let completed = 0;

  for (const asset of assets) {
    if (typeof asset !== "string" || !asset || asset.startsWith("/")) {
      throw new TypeError("Offline manifest assets must be relative paths.");
    }
    const url = new URL(asset, base);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
      throw new Error(`The offline manifest contains an asset outside the viewer scope: ${asset}`);
    }

    let response = await cache.match(url.href);
    let source = "existing";

    if (!response && asset !== "index.html") {
      for (const previousCache of previousCaches) {
        response = await previousCache.match(url.href);
        if (response) {
          await cache.put(url.href, response.clone());
          source = "previous";
          break;
        }
      }
    }

    if (!response) {
      let lastError;
      for (let attempt = 1; attempt <= retries; attempt += 1) {
        try {
          const downloaded = await fetcher(url.href, { cache: "reload" });
          if (!downloaded || !downloaded.ok || downloaded.type === "opaque") {
            throw new Error(`HTTP ${downloaded?.status ?? "network error"}`);
          }
          await cache.put(url.href, downloaded.clone());
          response = downloaded;
          source = "downloaded";
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (attempt < retries) await wait(400 * attempt);
        }
      }
      if (lastError || !response) {
        const detail = lastError instanceof Error ? lastError.message : String(lastError || "unknown error");
        const error = new Error(`Could not save ${asset} after ${retries} attempts: ${detail}`);
        error.asset = asset;
        throw error;
      }
    }

    completed += 1;
    onProgress({ completed, total: assets.length, asset, source });
  }

  const missing = [];
  for (const asset of assets) {
    const url = new URL(asset, base).href;
    if (!await cache.match(url)) missing.push(asset);
  }
  if (missing.length) {
    throw new Error(`Offline verification failed. Missing: ${missing.join(", ")}`);
  }

  return { completed, total: assets.length };
}
