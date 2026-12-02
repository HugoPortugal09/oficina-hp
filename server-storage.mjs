import fs from 'fs';
import path from 'path';

const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/data') ? '/data' : process.cwd());
const DATA_FILE = path.join(DATA_DIR, 'server_data_store.json');
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch {}

// In-memory cache of stored collections
let memoryStore = {};

try {
  const cwdFallback = path.join(process.cwd(), 'server_data_store.json');
  const fileToLoad = fs.existsSync(DATA_FILE)
    ? DATA_FILE
    : (DATA_DIR !== process.cwd() && fs.existsSync(cwdFallback) ? cwdFallback : null);

  if (fileToLoad) {
    const raw = fs.readFileSync(fileToLoad, 'utf8');
    memoryStore = JSON.parse(raw);
    console.log(`[ServerStorage] 📦 Carregadas ${Object.keys(memoryStore).length} coleções de ${fileToLoad}`);
  }
} catch (err) {
  console.warn('[ServerStorage] Aviso ao carregar server_data_store.json:', err.message);
  memoryStore = {};
}

let saveTimeout = null;

function persistToDisk() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tempFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(memoryStore, null, 2), 'utf8');
    fs.renameSync(tempFile, DATA_FILE);
  } catch (err) {
    console.error('[ServerStorage] ❌ Erro ao gravar no disco:', err.message);
  }
}

function schedulePersist() {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    persistToDisk();
    saveTimeout = null;
  }, 150);
}

function pruneOldTombstones() {
  const tombstones = memoryStore._tombstones;
  if (!tombstones || typeof tombstones !== 'object') return;
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  for (const [colKey, entries] of Object.entries(tombstones)) {
    if (!entries || typeof entries !== 'object') {
      delete tombstones[colKey];
      continue;
    }
    for (const [itemKey, deletedAt] of Object.entries(entries)) {
      const ts = deletedAt ? new Date(deletedAt).getTime() : 0;
      if (!ts || isNaN(ts) || ts < cutoff) {
        delete entries[itemKey];
      }
    }
    if (Object.keys(entries).length === 0) {
      delete tombstones[colKey];
    }
  }
}

function getItemTimestamp(item) {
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

const BLACKLISTED_IDS = new Set([
  '90633d8a-9aad-4cf1-8356-a4cd0dd8a62b',
  'eq_001',
  'eq_003',
  'eq_002'
]);

const BLACKLISTED_TRUNCATED_PLATES = new Set([
  'VRWG3SNBCF'
]);

function isInvalidItem(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.id && BLACKLISTED_IDS.has(item.id)) return true;
  if (!item.numero && item.matricula && BLACKLISTED_TRUNCATED_PLATES.has(String(item.matricula).trim().toUpperCase())) {
    return true;
  }
  return false;
}

function isTombstoned(item, tombstonesForKey) {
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

function smartMergeTwoItems(olderItem, newerItem) {
  const merged = { ...olderItem, ...newerItem };
  if ('_test' in merged) {
    delete merged._test;
  }

  // Garantir que newerItem prevalece nos estados e carimbos temporais
  if (newerItem?.status !== undefined) merged.status = newerItem.status;
  if (newerItem?.requisicao !== undefined) merged.requisicao = newerItem.requisicao;
  if (newerItem?.faturacao !== undefined) merged.faturacao = newerItem.faturacao;
  if (newerItem?.updatedAt !== undefined) merged.updatedAt = newerItem.updatedAt;
  if (newerItem?.atualizadoEm !== undefined) merged.atualizadoEm = newerItem.atualizadoEm;

  // Nunca permitir que uma matrícula truncada (ex: VRWG3SNBCF) substitua a matrícula completa (ex: VRWG3SNBCF0000339)
  const oldMat = String(olderItem?.matricula || '').trim().toUpperCase();
  const newMat = String(newerItem?.matricula || '').trim().toUpperCase();
  if (oldMat.length > newMat.length && newMat.length >= 8 && oldMat.startsWith(newMat)) {
    merged.matricula = olderItem.matricula;
    if (olderItem.equipamentoId) merged.equipamentoId = olderItem.equipamentoId;
    if (olderItem.modelo) merged.modelo = olderItem.modelo;
    if (olderItem.nSerie) merged.nSerie = olderItem.nSerie;
  }

  // Preservar serviços se uma das versões tiver serviços e a outra estiver vazia
  if ((!Array.isArray(merged.servicos) || merged.servicos.length === 0) && Array.isArray(olderItem?.servicos) && olderItem.servicos.length > 0) {
    merged.servicos = olderItem.servicos;
  }

  // Preservar fotos se uma das versões tiver fotos e a outra estiver vazia
  if ((!Array.isArray(merged.fotos) || merged.fotos.length === 0) && Array.isArray(olderItem?.fotos) && olderItem.fotos.length > 0) {
    merged.fotos = olderItem.fotos;
  }

  // Preservar notasCliente se uma das versões tiver notas e a outra estiver vazia
  if (!merged.notasCliente && olderItem?.notasCliente) {
    merged.notasCliente = olderItem.notasCliente;
  }

  return merged;
}

function getKey(item, idx) {
  if (item && typeof item === 'object') {
    if (item.numero && String(item.numero).trim()) return `num:${String(item.numero).trim().toUpperCase()}`;
    if (item.id && String(item.id).trim()) return `id:${String(item.id).trim()}`;
    if (item.codigo && String(item.codigo).trim()) return `cod:${String(item.codigo).trim().toUpperCase()}`;
    if (item.matricula && String(item.matricula).trim()) return `mat:${String(item.matricula).trim().toUpperCase()}`;
  }
  return `idx:${idx}`;
}

export function mergeCollection(currentData, incomingData, tombstonesForKey = {}) {
  if (!incomingData) return currentData;
  if (!currentData) {
    if (Array.isArray(incomingData)) {
      return incomingData.filter(item => !isInvalidItem(item) && !isTombstoned(item, tombstonesForKey));
    }
    return incomingData;
  }

  if (!Array.isArray(currentData) || !Array.isArray(incomingData)) {
    if (typeof currentData === 'object' && typeof incomingData === 'object') {
      return { ...currentData, ...incomingData };
    }
    return incomingData;
  }

  const mergedMap = new Map();

  // 1. Inserir dados existentes no servidor
  currentData.forEach((item, idx) => {
    if (isInvalidItem(item) || isTombstoned(item, tombstonesForKey)) return;
    mergedMap.set(getKey(item, idx), item);
  });

  // 2. Fundir dados recebidos (comparar carimbos temporais e completude dos dados)
  incomingData.forEach((item, idx) => {
    if (isInvalidItem(item) || isTombstoned(item, tombstonesForKey)) return;
    const key = getKey(item, idx);
    if (mergedMap.has(key)) {
      const existingItem = mergedMap.get(key);
      const incomingTime = getItemTimestamp(item);
      const existingTime = getItemTimestamp(existingItem);

      if (incomingTime >= existingTime) {
        mergedMap.set(key, smartMergeTwoItems(existingItem, item));
      } else {
        mergedMap.set(key, smartMergeTwoItems(item, existingItem));
      }
    } else {
      mergedMap.set(key, item);
    }
  });

  return Array.from(mergedMap.values());
}

/**
 * Obtém dados de uma coleção guardada no servidor
 */
export function getServerData(key, fallback = null) {
  if (memoryStore && Object.prototype.hasOwnProperty.call(memoryStore, key)) {
    return memoryStore[key];
  }
  return fallback;
}

/**
 * Grava dados de uma coleção no servidor com merge inteligente
 */
export function setServerData(key, data) {
  pruneOldTombstones();
  const current = memoryStore[key];
  const tombstonesForKey = memoryStore._tombstones?.[key] || {};
  const merged = mergeCollection(current, data, tombstonesForKey);
  memoryStore[key] = merged;
  schedulePersist();
  return merged;
}

/**
 * Insere ou atualiza um único registo de uma coleção sem necessidade de enviar a coleção inteira.
 */
export function upsertServerItem(key, item) {
  pruneOldTombstones();
  if (!item || typeof item !== 'object') return null;

  if (!memoryStore._tombstones) memoryStore._tombstones = {};
  const tombstonesForKey = memoryStore._tombstones[key];
  if (tombstonesForKey && typeof tombstonesForKey === 'object') {
    const itemTime = getItemTimestamp(item) || Date.now();
    const idKey = item.id && String(item.id).trim() ? `id:${String(item.id).trim()}` : '';
    const numKey = item.numero && String(item.numero).trim() ? `num:${String(item.numero).trim().toUpperCase()}` : '';
    for (const k of [idKey, numKey]) {
      if (k && tombstonesForKey[k]) {
        const deletedAtMs = new Date(tombstonesForKey[k]).getTime();
        if (isNaN(deletedAtMs) || itemTime >= deletedAtMs) {
          delete tombstonesForKey[k];
        }
      }
    }
  }

  const current = Array.isArray(memoryStore[key]) ? memoryStore[key] : [];
  const merged = mergeCollection(current, [item], memoryStore._tombstones[key] || {});
  memoryStore[key] = merged;
  schedulePersist();

  const targetKey = getKey(item, 0);
  const finalItem = merged.find((el, idx) => getKey(el, idx) === targetKey);
  return finalItem || item;
}

/**
 * Remove um item pelo id ou numero e regista tombstone para sincronizar eliminações entre PCs.
 */
export function deleteServerItem(key, deleteId, deleteNumero) {
  pruneOldTombstones();
  const current = Array.isArray(memoryStore[key]) ? memoryStore[key] : [];
  const normNum = deleteNumero ? String(deleteNumero).trim().toUpperCase() : '';

  const filtered = current.filter(item => {
    if (!item || typeof item !== 'object') return true;
    if (deleteId && item.id === deleteId) return false;
    if (normNum && item.numero && String(item.numero).trim().toUpperCase() === normNum) return false;
    return true;
  });

  memoryStore[key] = filtered;

  if (!memoryStore._tombstones) memoryStore._tombstones = {};
  if (!memoryStore._tombstones[key]) memoryStore._tombstones[key] = {};
  const nowIso = new Date().toISOString();
  if (deleteId && String(deleteId).trim()) {
    memoryStore._tombstones[key][`id:${String(deleteId).trim()}`] = nowIso;
  }
  if (normNum) {
    memoryStore._tombstones[key][`num:${normNum}`] = nowIso;
  }

  schedulePersist();
  return { deleted: true, count: filtered.length };
}

/**
 * Devolve os tombstones de eliminações ativas.
 */
export function getTombstones() {
  pruneOldTombstones();
  return memoryStore._tombstones || {};
}

/**
 * Devolve estatísticas atuais de armazenamento e contagens do servidor.
 */
export function getServerStats() {
  const countOf = (k) => (Array.isArray(memoryStore[k]) ? memoryStore[k].length : 0);
  return {
    folhas: countOf('oficina_hp_folhas_servico'),
    visitas: countOf('oficina_hp_visitas'),
    tarefas: countOf('oficina_hp_tarefas'),
    equipamentos: countOf('oficina_hp_equipamentos'),
    empresas: countOf('oficina_hp_empresas'),
    clientes: countOf('oficina_hp_clientes'),
    pecas: countOf('oficina_hp_pecas_catalogo'),
    pedidosPecas: countOf('oficina_hp_pedidos_pecas'),
    propostas: countOf('oficina_hp_propostas'),
    contratos: countOf('oficina_hp_contratos'),
    dataDir: DATA_DIR,
    timestamp: new Date().toISOString()
  };
}

function stripHeavyInlineFromFolhas(folhas) {
  if (!Array.isArray(folhas)) return folhas;
  return folhas.map(f => {
    if (!f || typeof f !== 'object') return f;
    let changed = false;
    const copy = { ...f };
    if ('_test' in copy) {
      delete copy._test;
      changed = true;
    }
    if (Array.isArray(copy.fotos) && copy.fotos.some(p => typeof p === 'string' && (p.startsWith('data:image/') || p.length > 60000))) {
      copy.fotos = copy.fotos.filter(p => typeof p === 'string' && !p.startsWith('data:image/') && p.length <= 60000);
      changed = true;
    }
    if (Array.isArray(copy.fotosCliente) && copy.fotosCliente.some(p => typeof p === 'string' && (p.startsWith('data:image/') || p.length > 60000))) {
      copy.fotosCliente = copy.fotosCliente.filter(p => typeof p === 'string' && !p.startsWith('data:image/') && p.length <= 60000);
      changed = true;
    }
    return changed ? copy : f;
  });
}

/**
 * Retorna todas as coleções principais (excluindo chaves dedicadas de fotos pesadas que são servidas via /api/data/:key)
 */
export function getAllServerData() {
  const result = {};
  for (const [k, v] of Object.entries(memoryStore)) {
    if (k.startsWith('folha_photos_') || k === '_tombstones') continue;
    if (k === 'oficina_hp_folhas_servico') {
      result[k] = stripHeavyInlineFromFolhas(v);
    } else {
      result[k] = v;
    }
  }
  return result;
}
