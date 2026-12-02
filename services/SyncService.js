import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  writeBatch,
} from 'firebase/firestore';

import { firestore } from '../config/firebase';
import {
  applyRemoteSyncBatch,
  clearShopLocalData,
  getAllLocalRecordsForSync,
  getCurrentActor,
  getPendingSyncOutbox,
  getRecordForSync,
  getSyncMeta,
  markSyncOutboxDone,
  setLocalMutationListener,
  setSyncMeta,
  SYNC_TABLES_ORDER,
} from '../database/Helper';

let activeShopId = null;
let unsubscribers = [];
let flushPromise = null;
let statusCallback = null;
let remoteUpdateCallback = null;
let currentSyncStatus = 'idle';
let lastSyncedAt = null;

function emitStatus(status, error = null) {
  currentSyncStatus = status;
  if (status === 'synced') {
    lastSyncedAt = new Date().toISOString();
  }
  if (typeof statusCallback === 'function') {
    statusCallback({ status, lastSyncedAt, error });
  }
}

function sanitizeForFirestore(record) {
  const clean = {};
  for (const [key, value] of Object.entries(record || {})) {
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  return clean;
}

async function seedFirestoreIfNeeded(shopId) {
  const itemsSnap = await getDocs(query(collection(firestore, 'shops', shopId, 'items'), limit(1)));
  if (!itemsSnap.empty) {
    return;
  }

  for (const tableName of SYNC_TABLES_ORDER) {
    const rows = await getAllLocalRecordsForSync(tableName);
    if (!rows.length) continue;

    for (let i = 0; i < rows.length; i += 400) {
      const chunk = rows.slice(i, i + 400);
      const batch = writeBatch(firestore);
      for (const row of chunk) {
        if (!row.sync_id) continue;
        const ref = doc(firestore, 'shops', shopId, tableName, row.sync_id);
        batch.set(ref, sanitizeForFirestore(row), { merge: true });
      }
      await batch.commit();
    }
  }
}

export async function flushSyncOutbox(shopId = activeShopId) {
  if (!shopId) return { flushed: 0 };
  if (flushPromise) return flushPromise;

  flushPromise = (async () => {
    try {
      const entries = await getPendingSyncOutbox();
      if (!entries.length) {
        return { flushed: 0 };
      }

      emitStatus('syncing');

      // Deduplicate by table_name + sync_id, keeping latest operation
      const latestByKey = new Map();
      const processedIds = [];
      for (const entry of entries) {
        processedIds.push(entry.id);
        latestByKey.set(`${entry.table_name}:${entry.sync_id}`, entry);
      }

      const now = new Date().toISOString();
      const actor = getCurrentActor();

      for (const entry of latestByKey.values()) {
        const ref = doc(firestore, 'shops', shopId, entry.table_name, entry.sync_id);
        if (entry.operation === 'delete') {
          await setDoc(
            ref,
            {
              sync_id: entry.sync_id,
              deleted: true,
              updated_on: now,
              updated_by: actor,
            },
            { merge: true }
          );
        } else {
          const record = await getRecordForSync(entry.table_name, entry.sync_id);
          if (record) {
            await setDoc(ref, sanitizeForFirestore({ ...record, deleted: false }), { merge: true });
          }
        }
      }

      await markSyncOutboxDone(processedIds);
      emitStatus('synced');
      return { flushed: latestByKey.size };
    } catch (error) {
      const isOffline =
        error?.code === 'unavailable' ||
        error?.code === 'network-request-failed' ||
        String(error?.message || '').toLowerCase().includes('network');
      emitStatus(isOffline ? 'offline' : 'error', error?.message || String(error));
      return { flushed: 0, error };
    } finally {
      flushPromise = null;
    }
  })();

  return flushPromise;
}

export async function startShopSync({ shopId, onRemoteUpdate, onStatusChange } = {}) {
  if (!shopId) return;

  statusCallback = onStatusChange || null;
  remoteUpdateCallback = onRemoteUpdate || null;

  if (activeShopId === shopId && unsubscribers.length > 0) {
    emitStatus(currentSyncStatus);
    return;
  }

  stopShopSync();
  activeShopId = shopId;
  emitStatus('syncing');

  try {
    const previousShopId = await getSyncMeta('synced_shop_id');
    if (previousShopId && previousShopId !== shopId) {
      await clearShopLocalData();
    }
    await setSyncMeta('synced_shop_id', shopId);

    if (!previousShopId) {
      await seedFirestoreIfNeeded(shopId);
    }

    await flushSyncOutbox(shopId);

    setLocalMutationListener(() => {
      flushSyncOutbox(shopId).catch(() => {});
    });

    for (const tableName of SYNC_TABLES_ORDER) {
      const colRef = collection(firestore, 'shops', shopId, tableName);
      const unsub = onSnapshot(
        colRef,
        async (snapshot) => {
          const changes = snapshot.docChanges();
          if (!changes.length) {
            emitStatus('synced');
            return;
          }

          const docsToApply = [];
          for (const change of changes) {
            const data = change.doc.data();
            if (!data) continue;
            if (change.type === 'removed') {
              docsToApply.push({ ...data, sync_id: data.sync_id || change.doc.id, deleted: true });
            } else {
              docsToApply.push({ ...data, sync_id: data.sync_id || change.doc.id });
            }
          }

          if (docsToApply.length > 0) {
            const applied = await applyRemoteSyncBatch({ [tableName]: docsToApply });
            if (applied > 0 && typeof remoteUpdateCallback === 'function') {
              remoteUpdateCallback();
            }
          }
          emitStatus('synced');
        },
        (error) => {
          const isOffline = error?.code === 'unavailable';
          emitStatus(isOffline ? 'offline' : 'error', error?.message || String(error));
        }
      );
      unsubscribers.push(unsub);
    }
  } catch (error) {
    emitStatus('error', error?.message || String(error));
  }
}

export function stopShopSync() {
  setLocalMutationListener(null);
  for (const unsub of unsubscribers) {
    try {
      unsub();
    } catch (e) {}
  }
  unsubscribers = [];
  activeShopId = null;
  currentSyncStatus = 'idle';
}

export async function syncNow() {
  if (!activeShopId) return { flushed: 0 };
  return await flushSyncOutbox(activeShopId);
}

export function getSyncState() {
  return {
    shopId: activeShopId,
    status: currentSyncStatus,
    lastSyncedAt,
  };
}
