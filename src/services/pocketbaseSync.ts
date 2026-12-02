import { getPocketBase } from './pocketbase';
import { STORAGE_KEYS } from './dbService';
import { stripHeavyInlineMedia } from '../utils/storageUtils';
import { getCollectionRaw, setCollectionCache } from '../utils/kvStorage';
import { sanitizeObjectDeep } from '../utils/textEncoding';

export interface SyncStatus {
  isSyncing: boolean;
  lastSyncTime: Date | null;
  error: string | null;
  connected: boolean;
}

let syncStatus: SyncStatus = {
  isSyncing: false,
  lastSyncTime: null,
  error: null,
  connected: true
};

const SYNC_COLLECTION = 'app_data';

// Debounce map for sync pushes to avoid excessive network calls
const pushTimeouts: Record<string, NodeJS.Timeout> = {};

function emitSyncStatusChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('oficina_hp_sync_status_changed', { detail: { ...syncStatus } }));
  }
}

/**
 * Extracts the latest modification timestamp from an item.
 */
function getItemTimestamp(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  const t1 = item.updatedAt ? new Date(item.updatedAt).getTime() : 0;
  const t2 = item.atualizadoEm ? new Date(item.atualizadoEm).getTime() : 0;
  const t3 = item.timestamp ? new Date(item.timestamp).getTime() : 0;
  const t4 = item.criadoEm ? new Date(item.criadoEm).getTime() : 0;
  const t5 = item.dataCriacao ? new Date(item.dataCriacao).getTime() : 0;
  return Math.max(
    isNaN(t1) ? 0 : t1,
    isNaN(t2) ? 0 : t2,
    isNaN(t3) ? 0 : t3,
    isNaN(t4) ? 0 : t4,
    isNaN(t5) ? 0 : t5
  );
}

function isItemTombstoned(item: any, tombstonesForKey?: Record<string, string>): boolean {
  if (!item || typeof item !== 'object' || !tombstonesForKey || typeof tombstonesForKey !== 'object') {
    return false;
  }
  const itemTime = getItemTimestamp(item);
  const idKey = item.id && String(item.id).trim() ? `id:${String(item.id).trim()}` : '';
  const numKey = item.numero && String(item.numero).trim() ? `num:${String(item.numero).trim().toUpperCase()}` : '';

  for (const k of [idKey, numKey]) {
    if (!k || !tombstonesForKey[k]) continue;
    const deletedAtMs = new Date(tombstonesForKey[k]).getTime();
    if (!isNaN(deletedAtMs) && deletedAtMs >= itemTime) {
      return true;
    }
  }
  return false;
}

/**
 * Merges local and remote collections safely without losing items.
 */
export function mergeCollectionData(
  localData: any,
  remoteData: any,
  tombstonesForKey?: Record<string, string>
): any {
  if (!remoteData) return localData;
  if (!localData) {
    if (Array.isArray(remoteData)) {
      return remoteData.filter((item: any) => !isItemTombstoned(item, tombstonesForKey));
    }
    return remoteData;
  }

  // If not arrays (e.g. configuration object), prefer remote if available or merge objects
  if (!Array.isArray(localData) || !Array.isArray(remoteData)) {
    if (typeof localData === 'object' && typeof remoteData === 'object') {
      return { ...localData, ...remoteData };
    }
    return remoteData;
  }

  // IDs to ignore/never resurrect during synchronization
  const BLACKLISTED_IDS = new Set([
    '90633d8a-9aad-4cf1-8356-a4cd0dd8a62b',
    'eq_001',
    'eq_003',
    'eq_002'
  ]);

  const BLACKLISTED_TRUNCATED_PLATES = new Set([
    'VRWG3SNBCF'
  ]);

  const isInvalidItem = (item: any): boolean => {
    if (!item || typeof item !== 'object') return false;
    if (item.id && BLACKLISTED_IDS.has(item.id)) return true;
    if (!item.numero && item.matricula && BLACKLISTED_TRUNCATED_PLATES.has(String(item.matricula).trim().toUpperCase())) {
      return true;
    }
    return false;
  };

  const smartMergeTwoItems = (olderItem: any, newerItem: any): any => {
    const merged = { ...olderItem, ...newerItem };
    if ('_test' in merged) {
      delete merged._test;
    }

    const oldMat = String(olderItem?.matricula || '').trim().toUpperCase();
    const newMat = String(newerItem?.matricula || '').trim().toUpperCase();
    if (oldMat.length > newMat.length && newMat.length >= 8 && oldMat.startsWith(newMat)) {
      merged.matricula = olderItem.matricula;
      if (olderItem.equipamentoId) merged.equipamentoId = olderItem.equipamentoId;
      if (olderItem.modelo) merged.modelo = olderItem.modelo;
      if (olderItem.nSerie) merged.nSerie = olderItem.nSerie;
    }

    if ((!Array.isArray(merged.servicos) || merged.servicos.length === 0) && Array.isArray(olderItem?.servicos) && olderItem.servicos.length > 0) {
      merged.servicos = olderItem.servicos;
    }

    if ((!Array.isArray(merged.fotos) || merged.fotos.length === 0) && Array.isArray(olderItem?.fotos) && olderItem.fotos.length > 0) {
      merged.fotos = olderItem.fotos;
    }

    if (!merged.notasCliente && olderItem?.notasCliente) {
      merged.notasCliente = olderItem.notasCliente;
    }

    return merged;
  };

  const mergedMap = new Map<string, any>();

  const getKey = (item: any, idx: number): string => {
    if (item && typeof item === 'object') {
      if (item.numero && String(item.numero).trim()) return `num:${String(item.numero).trim().toUpperCase()}`;
      if (item.id && String(item.id).trim()) return `id:${String(item.id).trim()}`;
      if (item.codigo && String(item.codigo).trim()) return `cod:${String(item.codigo).trim().toUpperCase()}`;
      if (item.matricula && String(item.matricula).trim()) return `mat:${String(item.matricula).trim().toUpperCase()}`;
    }
    return `idx:${idx}`;
  };

  // Add remote items first
  remoteData.forEach((item: any, idx: number) => {
    if (isInvalidItem(item) || isItemTombstoned(item, tombstonesForKey)) return;
    mergedMap.set(getKey(item, idx), item);
  });

  // Merge or add local items (compare accurate timestamps & data completeness)
  localData.forEach((item: any, idx: number) => {
    if (isInvalidItem(item) || isItemTombstoned(item, tombstonesForKey)) return;
    const key = getKey(item, idx);
    if (mergedMap.has(key)) {
      const remoteItem = mergedMap.get(key);
      const localTime = getItemTimestamp(item);
      const remoteTime = getItemTimestamp(remoteItem);

      if (localTime >= remoteTime) {
        mergedMap.set(key, smartMergeTwoItems(remoteItem, item));
      } else {
        mergedMap.set(key, smartMergeTwoItems(item, remoteItem));
      }
    } else {
      mergedMap.set(key, item);
    }
  });

  return Array.from(mergedMap.values());
}

/**
 * Envia um único item (criação ou atualização) para o servidor central (/api/item/:key).
 */
export async function syncPushItemToServer(key: string, item: any): Promise<boolean> {
  if (!item || typeof fetch === 'undefined') return false;
  try {
    const cleanArr = stripHeavyInlineMedia(key, [item]);
    const cleanItem = Array.isArray(cleanArr) && cleanArr.length > 0 ? cleanArr[0] : item;
    const res = await fetch(`/api/item/${encodeURIComponent(key)}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: cleanItem })
    });
    if (res.ok) {
      syncStatus.lastSyncTime = new Date();
      syncStatus.connected = true;
      syncStatus.error = null;
      emitSyncStatusChange();
      return true;
    }

    syncStatus.connected = false;
    syncStatus.error = `Erro HTTP ${res.status} ao guardar ${key}`;
    emitSyncStatusChange();
  } catch (err: any) {
    syncStatus.connected = false;
    syncStatus.error = err?.message || `Falha de rede ao enviar item para ${key}`;
    emitSyncStatusChange();
  }

  // Fallback para push completo/chunked se disponível localmente
  const localVal = getCollectionRaw(key);
  if (localVal) {
    try {
      return await executePush(key, localVal);
    } catch {}
  }
  return false;
}

/**
 * Remove um item no servidor central registando tombstone para propagar entre PCs.
 */
export async function syncDeleteItemOnServer(
  key: string,
  deleteId: string,
  deleteNumero?: string
): Promise<boolean> {
  if (typeof fetch === 'undefined') return false;
  try {
    const res = await fetch(`/api/item/${encodeURIComponent(key)}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deleteId, deleteNumero })
    });
    if (res.ok) {
      syncStatus.lastSyncTime = new Date();
      syncStatus.connected = true;
      syncStatus.error = null;
      emitSyncStatusChange();
      return true;
    }
    syncStatus.connected = false;
    syncStatus.error = `Erro HTTP ${res.status} ao eliminar em ${key}`;
    emitSyncStatusChange();
    return false;
  } catch (err: any) {
    syncStatus.connected = false;
    syncStatus.error = err?.message || `Falha de rede ao eliminar em ${key}`;
    emitSyncStatusChange();
    return false;
  }
}

/**
 * Directly pushes a specific collection to the central server (automatically chunked if > 250 KB) and PocketBase.
 */
async function executePush(key: string, data: any): Promise<boolean> {
  try {
    const cleanData = stripHeavyInlineMedia(key, data);

    // 1. Centralized Node.js Server Push (Authoritative Storage)
    if (typeof fetch !== 'undefined') {
      const serialized = JSON.stringify(cleanData);

      if (Array.isArray(cleanData) && serialized.length > 250000) {
        const CHUNK_SIZE = 60;
        const totalChunks = Math.ceil(cleanData.length / CHUNK_SIZE);
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
          const chunk = cleanData.slice(chunkIndex * CHUNK_SIZE, (chunkIndex + 1) * CHUNK_SIZE);
          const res = await fetch(`/api/data-chunk/${encodeURIComponent(key)}`, {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: chunk, chunkIndex, totalChunks })
          });
          if (!res.ok) {
            syncStatus.connected = false;
            syncStatus.error = `Erro HTTP ${res.status} ao sincronizar bloco ${chunkIndex + 1}/${totalChunks} (${key})`;
            emitSyncStatusChange();
            return false;
          }
        }
      } else {
        const res = await fetch(`/api/data/${encodeURIComponent(key)}`, {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: cleanData })
        });
        if (!res.ok) {
          syncStatus.connected = false;
          syncStatus.error = `Erro HTTP ${res.status} ao sincronizar ${key}`;
          emitSyncStatusChange();
          return false;
        }
        const json = await res.json();
        if (json.data && Array.isArray(json.data)) {
          setCollectionCache(key, json.data);
        }
      }
    }

    // 2. Secondary Cloud Backup: PocketBase (background non-blocking)
    (async () => {
      try {
        const pb = getPocketBase();
        let existingRecord = null;
        try {
          existingRecord = await pb.collection(SYNC_COLLECTION).getFirstListItem(`key="${key}"`);
        } catch {}

        if (existingRecord) {
          await pb.collection(SYNC_COLLECTION).update(existingRecord.id, {
            data: cleanData,
            timestamp: new Date().toISOString()
          });
        } else {
          await pb.collection(SYNC_COLLECTION).create({
            key: key,
            data: cleanData,
            timestamp: new Date().toISOString()
          });
        }
      } catch {
        // PocketBase may have strict write rules or timeout; server storage already guaranteed persistence
      }
    })();

    syncStatus.lastSyncTime = new Date();
    syncStatus.connected = true;
    syncStatus.error = null;
    emitSyncStatusChange();
    return true;
  } catch (err: any) {
    console.warn(`[Sync] Error syncing ${key}:`, err?.message || err);
    syncStatus.connected = false;
    syncStatus.error = err?.message || `Erro ao sincronizar ${key}`;
    emitSyncStatusChange();
    return false;
  }
}

/**
 * Pushes a specific collection to cloud/server in background (or immediately if options.immediate is true)
 */
export async function syncPushToCloud(key: string, data: any, options?: { immediate?: boolean }): Promise<boolean> {
  if (pushTimeouts[key]) {
    clearTimeout(pushTimeouts[key]);
    delete pushTimeouts[key];
  }

  if (options?.immediate) {
    return executePush(key, data);
  }

  return new Promise((resolve) => {
    pushTimeouts[key] = setTimeout(async () => {
      delete pushTimeouts[key];
      const result = await executePush(key, data);
      resolve(result);
    }, 250);
  });
}

/**
 * Directly queries server / cloud for a specific key
 */
export async function fetchRecordFromCloud<T = any>(key: string): Promise<T | null> {
  try {
    if (typeof fetch !== 'undefined') {
      const res = await fetch(`/api/data/${encodeURIComponent(key)}?_t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json.data !== undefined) return json.data as T;
      }
    }
  } catch {}

  try {
    const pb = getPocketBase();
    const record = await pb.collection(SYNC_COLLECTION).getFirstListItem(`key="${key}"`);
    if (record && record.data !== undefined) {
      return record.data as T;
    }
  } catch {}

  return null;
}

let activePullPromise: Promise<boolean> | null = null;

/**
 * Pulls all data from the central server and cloud into local storage
 */
export async function syncPullFromCloud(options?: { force?: boolean }): Promise<boolean> {
  if (activePullPromise) {
    await activePullPromise;
    if (!options?.force) return true;
  }

  syncStatus.isSyncing = true;
  emitSyncStatusChange();

  activePullPromise = (async () => {
    try {
      let hasChanges = false;
      let serverReachable = false;
      const serverKeysLoaded = new Set<string>();

      // 1. Primary Pull from Central Node.js Server (/api/data-all)
      try {
        if (typeof fetch !== 'undefined') {
          const res = await fetch(`/api/data-all?_t=${Date.now()}`, { cache: 'no-store' });
          if (res.ok) {
            serverReachable = true;
            const json = await res.json();
            const serverStore = json.data || {};
            const tombstones = json.tombstones || {};

            // Processar primeiro coleções leves/críticas (ex: visitas, tarefas) e por último folhas_servico
            const orderedEntries = Object.entries(serverStore).sort(([keyA], [keyB]) => {
              if (keyA === STORAGE_KEYS.FOLHAS_SERVICO && keyB !== STORAGE_KEYS.FOLHAS_SERVICO) return 1;
              if (keyB === STORAGE_KEYS.FOLHAS_SERVICO && keyA !== STORAGE_KEYS.FOLHAS_SERVICO) return -1;
              return 0;
            });

            for (const [key, serverData] of orderedEntries) {
              if (!key.startsWith('oficina_hp_') || key.startsWith('folha_photos_')) continue;
              serverKeysLoaded.add(key);
              try {
                const currentLocal = getCollectionRaw(key);
                const merged = mergeCollectionData(
                  currentLocal,
                  sanitizeObjectDeep(serverData),
                  tombstones?.[key]
                );
                const prevStr = currentLocal ? JSON.stringify(currentLocal) : '';
                const newStr = JSON.stringify(merged);
                if (prevStr !== newStr) {
                  setCollectionCache(key, merged);
                  hasChanges = true;
                }
              } catch (keyErr) {
                console.warn(`[Sync] Aviso ao processar chave ${key}:`, keyErr);
              }
            }
          } else {
            syncStatus.connected = false;
            syncStatus.error = `Erro HTTP ${res.status} ao obter dados do servidor`;
          }
        }
      } catch (err: any) {
        console.warn('[Sync] Falha no pull do servidor central:', err);
        syncStatus.connected = false;
        syncStatus.error = err?.message || 'Falha ao contactar servidor central';
      }

      // 2. Secondary Pull from PocketBase ONLY for keys not returned by central server (/api/data-all)
      try {
        const pb = getPocketBase();
        let records: any[] = [];
        try {
          records = await pb.collection(SYNC_COLLECTION).getFullList({
            filter: 'key ~ "oficina_hp_"',
            sort: '-created'
          });
        } catch {
          records = await pb.collection(SYNC_COLLECTION).getFullList({
            sort: '-created'
          });
        }

        if (records && records.length > 0) {
          for (const record of records) {
            if (record.key && record.data) {
              if (!record.key.startsWith('oficina_hp_') || record.key.startsWith('folha_photos_')) continue;
              if (serverKeysLoaded.has(record.key)) continue;
              try {
                const currentLocal = getCollectionRaw(record.key);
                const merged = mergeCollectionData(currentLocal, sanitizeObjectDeep(record.data));
                const prevStr = currentLocal ? JSON.stringify(currentLocal) : '';
                const newCloudStr = JSON.stringify(merged);
                if (prevStr !== newCloudStr) {
                  setCollectionCache(record.key, merged);
                  hasChanges = true;
                }
              } catch (keyErr) {
                console.warn(`[Sync] Aviso ao processar chave PocketBase ${record.key}:`, keyErr);
              }
            }
          }
        }
      } catch {
        // PocketBase is optional
      }

      if ((hasChanges || options?.force) && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('oficina_hp_db_changed', { detail: { source: 'cloud_sync' } }));
      }

      if (serverReachable) {
        syncStatus.lastSyncTime = new Date();
        syncStatus.connected = true;
        syncStatus.error = null;
      }
      syncStatus.isSyncing = false;
      emitSyncStatusChange();
      return serverReachable;
    } catch (err: any) {
      syncStatus.isSyncing = false;
      syncStatus.connected = false;
      syncStatus.error = err?.message || 'Erro de sincronização';
      emitSyncStatusChange();
      return false;
    } finally {
      activePullPromise = null;
    }
  })();

  return activePullPromise;
}

/**
 * Subscribes to Real-Time SSE updates from the central server and PocketBase
 */
export function subscribeToRealtimeSync(): () => void {
  let sseSource: EventSource | null = null;
  let pbUnsubscribe: (() => void) | null = null;

  // 1. Connect to Central Node.js Server SSE stream (/api/sync-events)
  try {
    if (typeof window !== 'undefined' && typeof EventSource !== 'undefined') {
      sseSource = new EventSource('/api/sync-events');
      sseSource.onmessage = async (event) => {
        try {
          if (!event.data || event.data.startsWith(':')) return;
          const payload = JSON.parse(event.data);
          if (payload.type === 'sync' && payload.key && payload.key.startsWith('oficina_hp_')) {
            const res = await fetch(`/api/data/${encodeURIComponent(payload.key)}?_t=${Date.now()}`, {
              cache: 'no-store'
            });
            if (res.ok) {
              const json = await res.json();
              if (json.data) {
                const currentLocal = getCollectionRaw(payload.key);
                const merged = mergeCollectionData(
                  currentLocal,
                  sanitizeObjectDeep(json.data),
                  json.tombstones
                );
                const prevStr = currentLocal ? JSON.stringify(currentLocal) : '';
                const newStr = JSON.stringify(merged);
                if (prevStr !== newStr) {
                  setCollectionCache(payload.key, merged);
                  window.dispatchEvent(new CustomEvent('oficina_hp_db_changed', {
                    detail: { source: 'server_sse', key: payload.key }
                  }));
                }
              }
            }
            if (payload.key === STORAGE_KEYS.VISITAS || payload.key === STORAGE_KEYS.FOLHAS_SERVICO) {
              syncPullFromCloud({ force: true }).catch(() => {});
            }
          }
        } catch (err) {
          console.warn('[Server SSE] Erro ao processar evento:', err);
        }
      };
      sseSource.onerror = () => {
        // Browser automatically retries EventSource connection
      };
    }
  } catch (err) {
    console.warn('[Server SSE] Falha ao inicializar EventSource:', err);
  }

  // 2. Also keep PocketBase SSE as secondary backup
  try {
    const pb = getPocketBase();
    pb.collection(SYNC_COLLECTION).subscribe('*', (e) => {
      if (e.action === 'create' || e.action === 'update') {
        const record = e.record;
        if (record.key && record.data) {
          if (!record.key.startsWith('oficina_hp_') || record.key.startsWith('folha_photos_')) return;

          try {
            const currentLocal = getCollectionRaw(record.key);
            const merged = mergeCollectionData(currentLocal, sanitizeObjectDeep(record.data));
            const prevStr = currentLocal ? JSON.stringify(currentLocal) : '';
            const newCloudStr = JSON.stringify(merged);
            if (prevStr !== newCloudStr) {
              setCollectionCache(record.key, merged);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('oficina_hp_db_changed', { detail: { source: 'realtime_event', key: record.key } }));
              }
            }
          } catch {}
        }
      }
    }).catch(() => {});

    pbUnsubscribe = () => {
      try {
        pb.collection(SYNC_COLLECTION).unsubscribe('*');
      } catch {}
    };
  } catch {}

  return () => {
    if (sseSource) {
      try { sseSource.close(); } catch {}
    }
    if (pbUnsubscribe) {
      try { pbUnsubscribe(); } catch {}
    }
  };
}

/**
 * Pushes entire local database to PocketBase & Server
 */
export async function uploadAllLocalToCloud(): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    let count = 0;
    const keys = Object.values(STORAGE_KEYS);

    for (const key of keys) {
      const localVal = getCollectionRaw(key);
      if (localVal) {
        try {
          const ok = await executePush(key, localVal);
          if (ok) count++;
        } catch {}
      }
    }

    return { success: count > 0, count };
  } catch (err: any) {
    return { success: false, count: 0, error: err?.message || 'Erro ao enviar dados para a cloud' };
  }
}

/**
 * Envia todas as coleções da cache local / localStorage individualmente (em chunks se grande) para o servidor Node.js,
 * evitando erros HTTP 413 e mantendo o estado de sincronização atualizado.
 */
export async function syncPushAllToServer(): Promise<boolean> {
  try {
    if (typeof fetch === 'undefined') return false;
    let allSucceeded = true;

    for (const key of Object.values(STORAGE_KEYS)) {
      const val = getCollectionRaw(key);
      if (!val) continue;
      try {
        const ok = await executePush(key, val);
        if (!ok) allSucceeded = false;
      } catch {
        allSucceeded = false;
      }
    }

    return allSucceeded;
  } catch (err: any) {
    syncStatus.connected = false;
    syncStatus.error = err?.message || 'Erro ao enviar dados para o servidor';
    emitSyncStatusChange();
    return false;
  }
}

export function getSyncStatus(): SyncStatus {
  return { ...syncStatus };
}
