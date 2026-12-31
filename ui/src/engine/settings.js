// Persistent settings. Under the desktop launcher every key is stored as its own
// file in %LOCALAPPDATA%\GLBViewer\settings, so they survive the launcher's
// per-launch port. Only keys the user (or an approved agent) changes are ever
// written: loading a model, starting up or opening a second tab writes nothing.

const rawToken = window.__GLB_VIEWER_AGENT_TOKEN__;
export const TOKEN = typeof rawToken === 'string' && rawToken.length === 64 ? rawToken : '';
export const LAUNCHED = TOKEN !== '';

const LOCAL_KEY = 'glb-viewer-settings';
const values = {};
const pending = new Map();
let writable = false;
let sending = null;
let onError = () => {};

// Lets the launcher count open tabs and exit when the last one closes.
let tabId = crypto.randomUUID();

export function launcherFetch(path, options = {}) {
  return fetch(path, {
    cache: 'no-store',
    ...options,
    headers: { 'X-GLB-Agent-Token': TOKEN, 'X-GLB-Tab': tabId, ...options.headers },
  });
}

if (LAUNCHED) {
  window.addEventListener('pagehide', () => { void launcherFetch('/__bye', { method: 'POST', keepalive: true }); });
  // A page restored from the back/forward cache is a tab again.
  window.addEventListener('pageshow', event => { if (event.persisted) tabId = crypto.randomUUID(); });
}

/** Read everything saved so far. Writes stay disabled if this fails. */
export async function loadSettings(errorHandler) {
  onError = errorHandler || onError;
  try {
    if (LAUNCHED) {
      const response = await launcherFetch('/__settings');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      Object.assign(values, await response.json());
    } else {
      Object.assign(values, JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}'));
    }
    writable = true;
  } catch (error) {
    console.warn('[GLB Viewer] Saved settings could not be read:', error);
    onError('Saved settings could not be read, so changes in this window will not be saved.');
  }
}

export function getSetting(key, fallback) {
  return Object.hasOwn(values, key) && values[key] !== null ? values[key] : fallback;
}

/** Remember one key. `null` clears it. Writes start at once and coalesce while one is in flight. */
export function saveSetting(key, value) {
  if (value === null) delete values[key];
  else values[key] = value;
  if (!writable) return;
  pending.set(key, value);
  void flushSettings();
}

async function send(batch) {
  if (!LAUNCHED) {
    try {
      const stored = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
      for (const [key, value] of batch) {
        if (value === null) delete stored[key];
        else stored[key] = value;
      }
      localStorage.setItem(LOCAL_KEY, JSON.stringify(stored));
    } catch (error) {
      console.warn('[GLB Viewer] Could not save settings:', error);
    }
    return;
  }
  await Promise.all(batch.map(async ([key, value]) => {
    try {
      const response = await launcherFetch('/__settings/' + encodeURIComponent(key), {
        method: value === null ? 'DELETE' : 'PUT',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
    } catch (error) {
      console.warn('[GLB Viewer] Could not save setting ' + key + ':', error);
      onError('A setting could not be saved. Is GLB Viewer still running?');
    }
  }));
}

function takePending() {
  const batch = [...pending];
  pending.clear();
  return batch;
}

/** Resolves once everything saved so far has been written, oldest first. */
export function flushSettings() {
  sending ??= (async () => {
    // Let synchronous callers finish, so one gesture becomes one batch.
    await null;
    while (pending.size) await send(takePending());
    sending = null;
  })();
  return sending;
}

// A closing page cannot wait for earlier writes; send what is left right away.
window.addEventListener('pagehide', () => {
  const batch = takePending();
  if (batch.length) void send(batch);
});
