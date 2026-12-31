import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, Loader2, RefreshCw, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CACHE_PREFIX, cacheOfflineAssets } from "@/offline/offline-cache.js";
import { useViewerState } from "@/lib/viewer-context";

const CONSENT_KEY = "glb-viewer.offline-consent";
const DISMISSED_KEY = "glb-viewer.offline-dismissed-at";
const VERSION_KEY = "glb-viewer.offline-version";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

type Status = "prompt" | "downloading" | "waiting" | "ready" | "error" | "unsupported" | "dismissed";
type Progress = { completed: number; total: number; current: string };

export function OfflineSavePrompt() {
  const ready = useViewerState(state => state.ready);
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<Status>("prompt");
  const [progress, setProgress] = useState<Progress>({ completed: 0, total: 0, current: "" });
  const [message, setMessage] = useState("");
  const running = useRef(false);

  const syncOfflineCopy = useCallback(async () => {
    if (running.current) return;
    if (!("serviceWorker" in navigator) || !("caches" in window) || !window.isSecureContext) {
      setStatus("unsupported");
      setVisible(true);
      return;
    }

    running.current = true;
    setStatus("downloading");
    setMessage("");
    setProgress({ completed: 0, total: 0, current: "" });
    try {
      const baseUrl = new URL("./", document.baseURI);
      const manifestUrl = new URL("asset-manifest.json", baseUrl);
      const workerUrl = new URL("service-worker.js", baseUrl);
      await navigator.serviceWorker.register(workerUrl.href, { scope: baseUrl.pathname });
      await navigator.serviceWorker.ready;

      const manifestResponse = await fetch(manifestUrl.href, { cache: "no-store" });
      if (!manifestResponse.ok) {
        throw new Error("The offline asset manifest is not available. Build and preview the web viewer before testing offline saving.");
      }
      const manifestCopy = manifestResponse.clone();
      const manifest = await manifestResponse.json();
      if (!manifest || typeof manifest.version !== "string" || !Array.isArray(manifest.assets) || !manifest.assets.length) {
        throw new Error("The offline asset manifest is invalid.");
      }

      const cacheName = CACHE_PREFIX + manifest.version;
      const cache = await caches.open(cacheName);
      const cacheNames = (await caches.keys()).filter(name => name.startsWith(CACHE_PREFIX) && name !== cacheName);
      const previousCaches: Cache[] = [];
      for (const name of cacheNames) {
        const previous = await caches.open(name);
        const complete = await previous.match(new URL("__glb_viewer_offline_complete__", baseUrl).href);
        if (complete) previousCaches.push(previous);
      }

      await cacheOfflineAssets({
        manifest,
        baseUrl,
        cache,
        previousCaches,
        onProgress: ((next: { completed: number; total: number; asset?: string }) => setProgress({ completed: next.completed, total: next.total, current: next.asset || "" })) as unknown as () => void,
      });

      await cache.put(manifestUrl.href, manifestCopy);
      const markerUrl = new URL("__glb_viewer_offline_complete__", baseUrl).href;
      await cache.put(markerUrl, new Response(manifest.version, { headers: { "Content-Type": "text/plain" } }));

      const names = await caches.keys();
      await Promise.all(names
        .filter(name => name.startsWith(CACHE_PREFIX) && name !== cacheName)
        .map(name => caches.delete(name)));

      localStorage.setItem(VERSION_KEY, manifest.version);
      setProgress(previous => ({ ...previous, completed: previous.total }));
      setStatus("ready");
      setMessage("The viewer and its required runtime files are saved on this device. Your model files are not included.");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setMessage(detail);
      setStatus(navigator.onLine ? "error" : "waiting");
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    let accepted = false;
    try { accepted = localStorage.getItem(CONSENT_KEY) === "yes"; } catch { /* Storage may be disabled. */ }
    if (accepted) {
      setVisible(true);
      void syncOfflineCopy();
      return;
    }
    let dismissedAt = 0;
    try { dismissedAt = Number(localStorage.getItem(DISMISSED_KEY) || 0); } catch { /* Storage may be disabled. */ }
    if (!dismissedAt || Date.now() - dismissedAt > DISMISS_FOR_MS) {
      setStatus("prompt");
      setVisible(true);
    } else {
      setStatus("dismissed");
      setVisible(false);
    }
  }, [ready, syncOfflineCopy]);

  useEffect(() => {
    const retryWhenOnline = () => {
      try {
        if (localStorage.getItem(CONSENT_KEY) === "yes") {
          setVisible(true);
          void syncOfflineCopy();
        }
      } catch { /* Storage may be disabled. */ }
    };
    window.addEventListener("online", retryWhenOnline);
    return () => window.removeEventListener("online", retryWhenOnline);
  }, [syncOfflineCopy]);

  const accept = () => {
    try { localStorage.setItem(CONSENT_KEY, "yes"); } catch { /* Session can still proceed. */ }
    setVisible(true);
    void syncOfflineCopy();
  };
  const dismiss = () => {
    try { localStorage.setItem(DISMISSED_KEY, String(Date.now())); } catch { /* Ignore unavailable storage. */ }
    setVisible(false);
    setStatus("dismissed");
  };

  if (!visible) {
    if (status === "ready") {
      return (
        <button type="button" onClick={() => setVisible(true)}
          className="fixed bottom-3 left-3 z-40 inline-flex items-center gap-2 rounded-full border bg-card/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
          <CheckCircle2 className="size-4 text-green-600" aria-hidden /> Offline ready
        </button>
      );
    }
    return (
      <button type="button" onClick={() => { setStatus("prompt"); setVisible(true); }}
        className="fixed bottom-3 left-3 z-40 inline-flex items-center gap-2 rounded-full border bg-card/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
        <Download className="size-4" aria-hidden /> Save for offline
      </button>
    );
  }

  const percent = progress.total ? Math.round(progress.completed / progress.total * 100) : 0;
  return (
    <section role="status" aria-live="polite"
      className="fixed bottom-3 left-3 z-40 w-[min(23rem,calc(100%-1.5rem))] rounded-xl border bg-card/95 p-4 text-card-foreground shadow-xl backdrop-blur">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          {status === "downloading" ? <Loader2 className="size-5 animate-spin" aria-hidden />
            : status === "waiting" ? <WifiOff className="size-5" aria-hidden />
              : status === "ready" ? <CheckCircle2 className="size-5 text-green-600" aria-hidden />
                : <Download className="size-5" aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {status === "prompt" ? "Save GLB Viewer for offline use?"
              : status === "downloading" ? "Saving viewer for offline use"
                : status === "waiting" ? "Waiting for your connection"
                  : status === "ready" ? "Offline use is ready"
                    : status === "unsupported" ? "Offline saving is unavailable"
                      : status === "error" ? "Some files could not be saved"
                        : "Save GLB Viewer for offline use?"}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {status === "prompt" ? "Download the viewer's required runtime files once so it can open without a network connection. Your models are not included."
              : status === "downloading" ? `${progress.completed} of ${progress.total || "…"} files saved${progress.current ? ` · ${progress.current.split("/").pop()}` : ""}`
                : status === "waiting" ? "The download paused after retries. It will resume automatically when you are online again."
                  : status === "ready" ? message
                    : status === "unsupported" ? "This browser or connection does not support the secure storage features required for offline use."
                      : message}
          </p>
        </div>
        <button type="button" aria-label="Close offline status" onClick={() => setVisible(false)} className="rounded p-1 text-muted-foreground hover:bg-muted">
          <X className="size-4" aria-hidden />
        </button>
      </div>

      {status === "downloading" && (
        <div className="mt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-1 text-right text-[11px] tabular-nums text-muted-foreground">{percent}%</p>
        </div>
      )}

      {status === "prompt" && (
        <div className="mt-3 flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={dismiss}>Not now</Button>
          <Button size="sm" onClick={accept}><Download />Save offline</Button>
        </div>
      )}
      {(status === "error" || status === "waiting") && (
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="outline" onClick={() => void syncOfflineCopy()}><RefreshCw />Retry now</Button>
        </div>
      )}
      {status === "unsupported" && (
        <div className="mt-3 flex justify-end"><Button size="sm" variant="outline" onClick={dismiss}>Close</Button></div>
      )}
    </section>
  );
}
