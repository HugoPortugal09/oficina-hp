import { safeLocalStorageSet } from './storageUtils';

const IDB_NAME = 'oficina_hp_kv_db';
const IDB_STORE = 'collections';
const IDB_VERSION = 1;

const memoryCache: Record<string, any> = {};

function openKVDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open kv IndexedDB'));
  });
}

export async function idbGetCollection(key: string): Promise<any | null> {
  try {
    const db = await openKVDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function idbSetCollection(key: string, value: any): Promise<void> {
  try {
    const db = await openKVDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // IndexedDB unavailable or blocked
  }
}

export function getCollectionRaw(key: string): any {
  if (Object.prototype.hasOwnProperty.call(memoryCache, key) && memoryCache[key] !== undefined) {
    return memoryCache[key];
  }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    memoryCache[key] = parsed;
    return parsed;
  } catch {
    return null;
  }
}

export function setCollectionCache(key: string, value: any): void {
  memoryCache[key] = value;

  // Persistência garantida em IndexedDB sem limite de 5 MB
  idbSetCollection(key, value).catch(() => {});

  // Tentar gravar também no localStorage sem nunca falhar por QuotaExceededError
  if (typeof localStorage !== 'undefined') {
    try {
      safeLocalStorageSet(key, JSON.stringify(value));
    } catch (err) {
      console.warn('[Storage] localStorage cheio para', key, '- a usar cache em memória/IndexedDB', err);
    }
  }
}

function getCollectionMaxTs(items: any): number {
  if (!Array.isArray(items)) return 0;
  let maxTs = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    for (const field of ['updatedAt', 'atualizadoEm', 'timestamp', 'criadoEm', 'dataCriacao']) {
      if (item[field]) {
        const ts = new Date(item[field]).getTime();
        if (!isNaN(ts) && ts > maxTs) maxTs = ts;
      }
    }
  }
  return maxTs;
}

export async function hydrateAllFromIndexedDB(keys: string[]): Promise<boolean> {
  let hydrated = false;
  try {
    for (const key of keys) {
      const idbVal = await idbGetCollection(key);
      if (idbVal === null || idbVal === undefined) continue;

      const localVal = getCollectionRaw(key);
      let shouldUseIdb = false;

      if (localVal === null || localVal === undefined) {
        shouldUseIdb = true;
      } else if (Array.isArray(idbVal) && Array.isArray(localVal)) {
        const idbTs = getCollectionMaxTs(idbVal);
        const localTs = getCollectionMaxTs(localVal);
        if (idbTs > localTs || (idbTs === localTs && idbVal.length > localVal.length)) {
          shouldUseIdb = true;
        }
      }

      if (shouldUseIdb) {
        memoryCache[key] = idbVal;
        if (typeof localStorage !== 'undefined') {
          try {
            safeLocalStorageSet(key, JSON.stringify(idbVal));
          } catch {}
        }
        hydrated = true;
      }
    }

    if (hydrated && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('oficina_hp_db_changed', { detail: { source: 'idb_hydrate' } }));
    }
  } catch (err) {
    console.warn('[Storage] Erro ao hidratar cache do IndexedDB:', err);
  }
  return hydrated;
}
