// "Last model" restore for browser-only sessions. The desktop launcher does not
// use this: every launch has a new origin, so copies would only pile up on disk.
const DB_NAME = 'glb-viewer';
const STORE = 'models';

async function withStore(mode, run) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

const quietly = promise => promise.catch(error => {
  console.warn('[GLB Viewer] Saved model storage is unavailable:', error);
  return null;
});

export const loadLastModel = () => quietly(withStore('readonly', store => store.get('last')));
export const saveLastModel = (name, blob) =>
  quietly(withStore('readwrite', store => store.put({ id: 'last', name, blob, size: blob.size, savedAt: Date.now() })));
export const clearSavedModel = () => quietly(withStore('readwrite', store => store.delete('last')));
export const savedModelSize = async () => (await loadLastModel())?.size || 0;
