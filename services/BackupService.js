// services/BackupService.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, setDoc, writeBatch } from 'firebase/firestore';

import { auth, firestore } from '../config/firebase';
import { getDatabase } from '../database/Helper';

const BACKUP_META_PREFIX = '@cellventory_backup_meta_';
export const BACKUP_CHUNK_CHAR_LIMIT = 200000;
const FIRESTORE_BATCH_WRITE_LIMIT = 400;

export const DEFAULT_AUTO_BACKUP_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

let activeAutoBackupPromise = null;

/**
 * Formats a Date into local YYYY-MM-DD for backup metadata.
 */
export function getLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns true if there is no successful backup or at least one hour has elapsed.
 */
export function shouldRunHourlyBackup(meta, now = new Date()) {
  if (!meta || !meta.timestamp) return true;

  const lastTimestampMs = new Date(meta.timestamp).getTime();
  if (isNaN(lastTimestampMs)) return true;

  const elapsedMs = now.getTime() - lastTimestampMs;
  return elapsedMs >= DEFAULT_AUTO_BACKUP_CHECK_INTERVAL_MS;
}

/**
 * Splits a string into fixed-size chunks so each Firestore document stays well below 1 MiB.
 */
function splitIntoChunks(text, chunkSize = BACKUP_CHUNK_CHAR_LIMIT) {
  if (!text) return [''];
  const chunks = [];
  for (let i = 0; i < text.length; i += chunkSize) {
    chunks.push(text.slice(i, i + chunkSize));
  }
  return chunks;
}

function isPermissionDeniedError(err) {
  const code = err?.code || '';
  return code === 'permission-denied' || code === 'firestore/permission-denied';
}

function mapCloudBackupError(err) {
  if (isPermissionDeniedError(err)) {
    return new Error(
      'Permission denied when accessing cloud backup. Please sign in again or check Firestore permissions.'
    );
  }
  return err;
}

/**
 * Creates a complete JSON snapshot of all SQLite tables.
 */
export async function createDatabaseSnapshot() {
  const db = await getDatabase();

  const [items, customers, devices, enquiries, repairs, sales, inventoryMovements] = await Promise.all([
    db.getAllAsync('SELECT * FROM items ORDER BY id ASC'),
    db.getAllAsync('SELECT * FROM customers ORDER BY id ASC'),
    db.getAllAsync('SELECT * FROM devices ORDER BY id ASC'),
    db.getAllAsync('SELECT * FROM enquiries ORDER BY id ASC'),
    db.getAllAsync('SELECT * FROM repairs ORDER BY id ASC'),
    db.getAllAsync('SELECT * FROM sales ORDER BY id ASC'),
    db.getAllAsync('SELECT * FROM inventory_movements ORDER BY id ASC'),
  ]);

  const safeOptionalAll = async (sql) => {
    try {
      const rows = await db.getAllAsync(sql);
      return Array.isArray(rows) ? rows : [];
    } catch (e) {
      return [];
    }
  };

  const [customerPayments, repairParts, itemUnits] = await Promise.all([
    safeOptionalAll('SELECT * FROM customer_payments ORDER BY id ASC'),
    safeOptionalAll('SELECT * FROM repair_parts ORDER BY id ASC'),
    safeOptionalAll('SELECT * FROM item_units ORDER BY id ASC'),
  ]);

  const timestamp = new Date().toISOString();
  const currentUser = auth.currentUser;

  return {
    version: '1.0.0',
    timestamp,
    shop_uid: currentUser ? currentUser.uid : null,
    shop_email: currentUser ? currentUser.email : null,
    data: {
      items,
      customers,
      devices,
      enquiries,
      repairs,
      sales,
      inventory_movements: inventoryMovements,
      customer_payments: customerPayments,
      repair_parts: repairParts,
      item_units: itemUnits,
    },
    stats: {
      items_count: items.length,
      customers_count: customers.length,
      devices_count: devices.length,
      enquiries_count: enquiries.length,
      repairs_count: repairs.length,
      sales_count: sales.length,
      inventory_movements_count: inventoryMovements.length,
      customer_payments_count: customerPayments.length,
      repair_parts_count: repairParts.length,
      item_units_count: itemUnits.length,
    },
  };
}

/**
 * Uploads snapshot JSON to Cloud Firestore under the authenticated store's backups collection.
 */
export async function uploadBackupToCloud(snapshot, shopId = null) {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be logged in to back up data to the cloud.');
  }

  const targetId = shopId || currentUser.uid;
  const jsonString = JSON.stringify(snapshot, null, 2);
  const todayKey = getLocalDateKey(snapshot?.timestamp ? new Date(snapshot.timestamp) : new Date());
  const chunks = splitIntoChunks(jsonString, BACKUP_CHUNK_CHAR_LIMIT);
  const latestRef = doc(firestore, 'shops', targetId, 'backups', 'latest');

  const manifest = {
    version: snapshot?.version || '1.0.0',
    timestamp: snapshot.timestamp,
    shop_uid: snapshot?.shop_uid ?? currentUser.uid,
    shop_email: snapshot?.shop_email ?? currentUser.email ?? null,
    stats: snapshot?.stats || {},
    sizeBytes: jsonString.length,
    chunkCount: chunks.length,
    updatedAt: new Date().toISOString(),
    updatedBy: currentUser.uid,
  };

  try {
    if (chunks.length <= 1) {
      await setDoc(latestRef, {
        ...manifest,
        payload: chunks[0] ?? '',
      });
    } else {
      for (let start = 0; start < chunks.length; start += FIRESTORE_BATCH_WRITE_LIMIT) {
        const batch = writeBatch(firestore);
        const end = Math.min(start + FIRESTORE_BATCH_WRITE_LIMIT, chunks.length);
        for (let i = start; i < end; i += 1) {
          const chunkRef = doc(firestore, 'shops', targetId, 'backups', 'latest', 'chunks', String(i));
          batch.set(chunkRef, { index: i, data: chunks[i] });
        }
        // Commit manifest with the final chunk batch so readers never see a newer chunkCount before chunks exist.
        if (end === chunks.length) {
          batch.set(latestRef, { ...manifest, payload: null });
        }
        await batch.commit();
      }
    }

    const shopRef = doc(firestore, 'shops', targetId);
    await setDoc(
      shopRef,
      {
        backup: {
          path: `shops/${targetId}/backups/latest`,
          version: manifest.version,
          timestamp: manifest.timestamp,
          sizeBytes: manifest.sizeBytes,
          chunkCount: manifest.chunkCount,
          stats: manifest.stats,
          updatedAt: manifest.updatedAt,
          updatedBy: manifest.updatedBy,
        },
        updatedAt: manifest.updatedAt,
      },
      { merge: true }
    );
  } catch (err) {
    throw mapCloudBackupError(err);
  }

  // Cache metadata locally
  const meta = {
    timestamp: snapshot.timestamp,
    lastAttemptAt: snapshot.timestamp,
    lastError: null,
    dateKey: todayKey,
    stats: snapshot.stats,
    sizeBytes: jsonString.length,
  };

  await AsyncStorage.setItem(`${BACKUP_META_PREFIX}${targetId}`, JSON.stringify(meta)).catch(() => {});

  return meta;
}

/**
 * Returns true if the snapshot contains no rows across any backed-up table.
 */
export function isSnapshotEmpty(snapshot) {
  const data = snapshot?.data;
  if (!data || typeof data !== 'object') return true;
  const totalRows =
    (data.items?.length || 0) +
    (data.customers?.length || 0) +
    (data.devices?.length || 0) +
    (data.enquiries?.length || 0) +
    (data.repairs?.length || 0) +
    (data.sales?.length || 0) +
    (data.inventory_movements?.length || 0);
  return totalRows === 0;
}

/**
 * Fetches cached backup metadata for the active store user.
 */
export async function getLocalBackupMeta(shopId = null) {
  const currentUser = auth.currentUser;
  if (!currentUser) return null;

  const targetId = shopId || currentUser.uid;
  try {
    const raw = await AsyncStorage.getItem(`${BACKUP_META_PREFIX}${targetId}`);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export async function recordBackupFailure(error, shopId = null) {
  const currentUser = auth.currentUser;
  if (!currentUser) return null;

  const targetId = shopId || currentUser.uid;
  const previousMeta = await getLocalBackupMeta(targetId);
  const meta = {
    ...(previousMeta || {}),
    lastAttemptAt: new Date().toISOString(),
    lastError: error?.message || String(error),
  };

  try {
    await AsyncStorage.setItem(
      `${BACKUP_META_PREFIX}${targetId}`,
      JSON.stringify(meta)
    );
  } catch (storageError) {
    console.warn('Failed to store backup failure status:', storageError?.message || storageError);
  }

  return meta;
}

export async function recordRestoredBackupMeta(snapshot, shopId = null) {
  const currentUser = auth.currentUser;
  if (!currentUser || !snapshot) return null;

  const targetId = shopId || currentUser.uid;
  const timestamp = snapshot.timestamp || new Date().toISOString();
  const data = snapshot.data || {};
  const stats = snapshot.stats || {
    items_count: data.items?.length || 0,
    customers_count: data.customers?.length || 0,
    devices_count: data.devices?.length || 0,
    enquiries_count: data.enquiries?.length || 0,
    repairs_count: data.repairs?.length || 0,
    sales_count: data.sales?.length || 0,
    inventory_movements_count: data.inventory_movements?.length || 0,
  };

  const meta = {
    timestamp,
    lastAttemptAt: new Date().toISOString(),
    lastError: null,
    dateKey: getLocalDateKey(new Date(timestamp)),
    stats,
  };

  try {
    await AsyncStorage.setItem(
      `${BACKUP_META_PREFIX}${targetId}`,
      JSON.stringify(meta)
    );
  } catch (storageError) {
    console.warn('Failed to store restored backup status:', storageError?.message || storageError);
  }

  return meta;
}

/**
 * Downloads the latest backup snapshot from Cloud Firestore.
 */
export async function downloadLatestBackup(shopId = null) {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be logged in to restore from cloud.');
  }

  const targetId = shopId || currentUser.uid;
  const latestRef = doc(firestore, 'shops', targetId, 'backups', 'latest');

  let latestSnap;
  try {
    latestSnap = await getDoc(latestRef);
  } catch (err) {
    throw mapCloudBackupError(err);
  }

  if (!latestSnap.exists()) {
    throw new Error('No cloud backup found for this store account yet. Run "Back Up Now" first.');
  }

  const manifest = latestSnap.data();
  let jsonString = '';

  if (typeof manifest?.payload === 'string' && (manifest.chunkCount ?? 1) <= 1) {
    jsonString = manifest.payload;
  } else {
    const chunkCount = Number(manifest?.chunkCount) || 0;
    if (chunkCount <= 0) {
      throw new Error('Downloaded backup format is invalid or corrupt.');
    }

    let chunkSnaps;
    try {
      chunkSnaps = await Promise.all(
        Array.from({ length: chunkCount }, (_, i) =>
          getDoc(doc(firestore, 'shops', targetId, 'backups', 'latest', 'chunks', String(i)))
        )
      );
    } catch (err) {
      throw mapCloudBackupError(err);
    }

    for (const chunkSnap of chunkSnaps) {
      const chunkData = chunkSnap.exists() ? chunkSnap.data()?.data : null;
      if (typeof chunkData !== 'string') {
        throw new Error('Downloaded backup format is invalid or corrupt.');
      }
      jsonString += chunkData;
    }
  }

  let snapshot;
  try {
    snapshot = JSON.parse(jsonString);
  } catch (err) {
    throw new Error('Downloaded backup format is invalid or corrupt.');
  }

  if (!snapshot || !snapshot.data) {
    throw new Error('Downloaded backup format is invalid or corrupt.');
  }

  return snapshot;
}

/**
 * Safely restores SQLite database from a snapshot object, including all schema columns.
 */
export async function restoreDatabaseSnapshot(snapshot) {
  if (!snapshot || !snapshot.data || typeof snapshot.data !== 'object') {
    throw new Error('Invalid snapshot data.');
  }

  const tableNames = ['items', 'customers', 'devices', 'enquiries', 'repairs', 'sales', 'inventory_movements'];
  for (const tableName of tableNames) {
    if (!Array.isArray(snapshot.data[tableName])) {
      throw new Error(`Invalid snapshot data: ${tableName} must be an array.`);
    }
  }
  const {
    items,
    customers,
    devices,
    enquiries,
    repairs,
    sales,
    inventory_movements: inventoryMovements,
    customer_payments: customerPayments = [],
    repair_parts: repairParts = [],
    item_units: itemUnits = [],
  } = snapshot.data;
  const db = await getDatabase();
  for (const repair of repairs) {
    if (repair.customer_id === undefined || repair.customer_id === null) {
      throw new Error('Invalid snapshot data: repair record is missing customer_id.');
    }
  }
  const restoredAt = new Date().toISOString();

  // Perform restore inside transaction
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM item_units;').catch(() => {});
    await db.runAsync('DELETE FROM repair_parts;').catch(() => {});
    await db.runAsync('DELETE FROM customer_payments;').catch(() => {});
    await db.runAsync('DELETE FROM inventory_movements;');
    await db.runAsync('DELETE FROM sales;');
    await db.runAsync('DELETE FROM repairs;');
    await db.runAsync('DELETE FROM enquiries;');
    await db.runAsync('DELETE FROM devices;');
    await db.runAsync('DELETE FROM customers;');
    await db.runAsync('DELETE FROM items;');

    // 1. Items
    await db.runAsync('DELETE FROM sqlite_sequence WHERE name="items";').catch(() => {});
    for (const item of items) {
      await db.runAsync(
        `INSERT INTO items (id, category, name, brand, model, part_type, quantity, cost_price, selling_price, added_on, notes, imei, sync_id, created_on, created_by, updated_on, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          item.id ?? null,
          item.category ?? null,
          item.name ?? 'Item',
          item.brand ?? null,
          item.model ?? null,
          item.part_type ?? null,
          item.quantity ?? 0,
          item.cost_price ?? 0,
          item.selling_price ?? 0,
          item.added_on ?? null,
          item.notes ?? null,
          item.imei ?? null,
          item.sync_id ?? null,
          item.created_on ?? item.added_on ?? restoredAt,
          item.created_by ?? 'restore',
          item.updated_on ?? item.added_on ?? restoredAt,
          item.updated_by ?? 'restore',
        ]
      );
    }

    // 2. Customers
    await db.runAsync('DELETE FROM sqlite_sequence WHERE name="customers";').catch(() => {});
    for (const c of customers) {
      await db.runAsync(
        `INSERT INTO customers (
          id, name, phone, alt_phone, email, address, notes, created_at, updated_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          c.id ?? null,
          c.name ?? '',
          c.phone ?? '',
          c.alt_phone ?? null,
          c.email ?? null,
          c.address ?? null,
          c.notes ?? null,
          c.created_at ?? null,
          c.updated_at ?? c.created_at ?? null,
          c.sync_id ?? null,
          c.created_on ?? c.created_at ?? restoredAt,
          c.created_by ?? 'restore',
          c.updated_on ?? c.updated_at ?? c.created_at ?? restoredAt,
          c.updated_by ?? 'restore',
        ]
      );
    }

    // 3. Devices
    await db.runAsync('DELETE FROM sqlite_sequence WHERE name="devices";').catch(() => {});
    for (const d of devices) {
      await db.runAsync(
        `INSERT INTO devices (
          id, customer_id, imei, brand, model, device_type, serial_number, notes, created_at, updated_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          d.id ?? null,
          d.customer_id ?? null,
          d.imei ?? null,
          d.brand ?? null,
          d.model ?? 'Device',
          d.device_type ?? null,
          d.serial_number ?? null,
          d.notes ?? null,
          d.created_at ?? null,
          d.updated_at ?? null,
          d.sync_id ?? null,
          d.created_on ?? d.created_at ?? restoredAt,
          d.created_by ?? 'restore',
          d.updated_on ?? d.updated_at ?? d.created_at ?? restoredAt,
          d.updated_by ?? 'restore',
        ]
      );
    }

    // 4. Enquiries
    await db.runAsync('DELETE FROM sqlite_sequence WHERE name="enquiries";').catch(() => {});
    for (const e of enquiries) {
      await db.runAsync(
        `INSERT INTO enquiries (
          id, customer_id, device_id, customer_name, customer_phone, alt_phone,
          device_model, imei, notes, status, estimated_cost, closed_at, created_at, updated_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          e.id ?? null,
          e.customer_id ?? null,
          e.device_id ?? null,
          e.customer_name ?? e.name ?? '',
          e.customer_phone ?? e.phone ?? '',
          e.alt_phone ?? null,
          e.device_model ?? null,
          e.imei ?? null,
          e.notes ?? null,
          e.status ?? 'Open',
          e.estimated_cost ?? 0,
          e.closed_at ?? null,
          e.created_at ?? null,
          e.updated_at ?? null,
          e.sync_id ?? null,
          e.created_on ?? e.created_at ?? restoredAt,
          e.created_by ?? 'restore',
          e.updated_on ?? e.updated_at ?? e.created_at ?? restoredAt,
          e.updated_by ?? 'restore',
        ]
      );
    }

    // 5. Repairs
    await db.runAsync('DELETE FROM sqlite_sequence WHERE name="repairs";').catch(() => {});
    for (const r of repairs) {
      await db.runAsync(
        `INSERT INTO repairs (
          id, customer_id, device_id, enquiry_id, device_model, imei, issue, status, delivery_date,
          estimated_cost, advance_paid, notes, passcode, passcode_disabled, sim_returned, sd_returned, alt_phone,
          created_at, updated_at, sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          r.id ?? null,
          r.customer_id,
          r.device_id ?? null,
          r.enquiry_id ?? null,
          r.device_model ?? '',
          r.imei ?? null,
          r.issue ?? null,
          r.status ?? 'In Progress',
          r.delivery_date ?? null,
          r.estimated_cost ?? 0,
          r.advance_paid ?? 0,
          r.notes ?? null,
          r.passcode ?? null,
          r.passcode_disabled ?? 0,
          r.sim_returned !== undefined && r.sim_returned !== null ? r.sim_returned : 1,
          r.sd_returned ?? 0,
          r.alt_phone ?? null,
          r.created_at ?? null,
          r.updated_at ?? null,
          r.sync_id ?? null,
          r.created_on ?? r.created_at ?? restoredAt,
          r.created_by ?? 'restore',
          r.updated_on ?? r.updated_at ?? r.created_at ?? restoredAt,
          r.updated_by ?? 'restore',
        ]
      );
    }

    // 6. Sales
    await db.runAsync('DELETE FROM sqlite_sequence WHERE name="sales";').catch(() => {});
    for (const s of sales) {
      await db.runAsync(
        `INSERT INTO sales (id, item_id, customer_id, enquiry_id, item_name, category, quantity, cost_price, sold_price, payment_mode, customer_name, customer_phone, notes, created_at, sync_id, created_on, created_by, updated_on, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          s.id ?? null,
          s.item_id ?? null,
          s.customer_id ?? null,
          s.enquiry_id ?? null,
          s.item_name ?? 'Item',
          s.category ?? null,
          s.quantity ?? 1,
          s.cost_price ?? 0,
          s.sold_price ?? 0,
          s.payment_mode ?? 'Cash',
          s.customer_name ?? null,
          s.customer_phone ?? null,
          s.notes ?? null,
          s.created_at ?? null,
          s.sync_id ?? null,
          s.created_on ?? s.created_at ?? restoredAt,
          s.created_by ?? 'restore',
          s.updated_on ?? s.created_at ?? restoredAt,
          s.updated_by ?? 'restore',
        ]
      );
    }

    await db.runAsync('DELETE FROM sqlite_sequence WHERE name="inventory_movements";').catch(() => {});
    if (inventoryMovements) {
      for (const movement of inventoryMovements) {
        await db.runAsync(
          `INSERT INTO inventory_movements (
            id, item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
            source_type, source_id, created_at, sync_id, created_on, created_by, updated_on, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            movement.id ?? null,
            movement.item_id ?? null,
            movement.item_name ?? 'Item',
            movement.movement_type ?? 'adjustment',
            movement.quantity_delta ?? 0,
            movement.quantity_before ?? null,
            movement.quantity_after ?? null,
            movement.source_type ?? null,
            movement.source_id ?? null,
            movement.created_at ?? restoredAt,
            movement.sync_id ?? null,
            movement.created_on ?? movement.created_at ?? restoredAt,
            movement.created_by ?? 'restore',
            movement.updated_on ?? movement.created_at ?? restoredAt,
            movement.updated_by ?? 'restore',
          ]
        );
      }
    } else {
      for (const item of items) {
        const quantity = Number(item.quantity) || 0;
        await db.runAsync(
          `INSERT INTO inventory_movements (
            item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
            source_type, source_id, created_at
          ) VALUES (?, ?, 'opening', ?, 0, ?, 'opening_baseline', ?, ?);`,
          [item.id ?? null, item.name ?? 'Item', quantity, quantity, item.id ?? null, restoredAt]
        );
      }

      for (const sale of sales) {
        await db.runAsync(
          `INSERT INTO inventory_movements (
            item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
            source_type, source_id, created_at
          ) VALUES (?, ?, 'sale', ?, NULL, NULL, 'sale', ?, ?);`,
          [
            sale.item_id ?? null,
            sale.item_name ?? 'Item',
            -(Number(sale.quantity) || 0),
            sale.id ?? null,
            sale.created_at ?? restoredAt,
          ]
        );
      }
    }

    // 7. Customer Payments (optional in older backups)
    if (Array.isArray(customerPayments) && customerPayments.length > 0) {
      await db.runAsync('DELETE FROM sqlite_sequence WHERE name="customer_payments";').catch(() => {});
      for (const pay of customerPayments) {
        await db.runAsync(
          `INSERT INTO customer_payments (
            id, customer_id, repair_id, sale_id, amount, payment_mode, notes, created_at,
            sync_id, created_on, created_by, updated_on, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            pay.id ?? null,
            pay.customer_id,
            pay.repair_id ?? null,
            pay.sale_id ?? null,
            pay.amount ?? 0,
            pay.payment_mode ?? 'Cash',
            pay.notes ?? '',
            pay.created_at ?? restoredAt,
            pay.sync_id ?? null,
            pay.created_on ?? pay.created_at ?? restoredAt,
            pay.created_by ?? 'restore',
            pay.updated_on ?? pay.created_at ?? restoredAt,
            pay.updated_by ?? 'restore',
          ]
        );
      }
    }

    // 8. Repair Parts (optional in older backups)
    if (Array.isArray(repairParts) && repairParts.length > 0) {
      await db.runAsync('DELETE FROM sqlite_sequence WHERE name="repair_parts";').catch(() => {});
      for (const rp of repairParts) {
        await db.runAsync(
          `INSERT INTO repair_parts (
            id, repair_id, item_id, item_name, quantity, unit_cost, unit_price, created_at,
            sync_id, created_on, created_by, updated_on, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            rp.id ?? null,
            rp.repair_id,
            rp.item_id ?? null,
            rp.item_name ?? 'Part',
            rp.quantity ?? 1,
            rp.unit_cost ?? 0,
            rp.unit_price ?? 0,
            rp.created_at ?? restoredAt,
            rp.sync_id ?? null,
            rp.created_on ?? rp.created_at ?? restoredAt,
            rp.created_by ?? 'restore',
            rp.updated_on ?? rp.created_at ?? restoredAt,
            rp.updated_by ?? 'restore',
          ]
        );
      }
    }

    // 9. Item Units (optional in older backups)
    if (Array.isArray(itemUnits) && itemUnits.length > 0) {
      await db.runAsync('DELETE FROM sqlite_sequence WHERE name="item_units";').catch(() => {});
      for (const iu of itemUnits) {
        await db.runAsync(
          `INSERT INTO item_units (
            id, item_id, imei, status, purchase_source, sale_id, created_at,
            sync_id, created_on, created_by, updated_on, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            iu.id ?? null,
            iu.item_id,
            iu.imei ?? '',
            iu.status ?? 'in_stock',
            iu.purchase_source ?? '',
            iu.sale_id ?? null,
            iu.created_at ?? restoredAt,
            iu.sync_id ?? null,
            iu.created_on ?? iu.created_at ?? restoredAt,
            iu.created_by ?? 'restore',
            iu.updated_on ?? iu.created_at ?? restoredAt,
            iu.updated_by ?? 'restore',
          ]
        );
      }
    }
  });

  return {
    restored_items: items.length,
    restored_customers: customers.length,
    restored_devices: devices.length,
    restored_enquiries: enquiries.length,
    restored_repairs: repairs.length,
    restored_sales: sales.length,
    restored_movements: inventoryMovements?.length ?? items.length + sales.length,
  };
}

/**
 * Checks whether an hourly cloud backup is due and runs it in the background.
 * Deduplicates concurrent triggers from startup, foreground resume, and periodic timers.
 */
export async function checkAndRunHourlyAutoBackup(shopId = null) {
  const currentUser = auth.currentUser;
  if (!currentUser) return { status: 'no-user' };

  if (activeAutoBackupPromise) {
    return activeAutoBackupPromise;
  }

  activeAutoBackupPromise = (async () => {
    try {
      const meta = await getLocalBackupMeta(shopId);
      if (!shouldRunHourlyBackup(meta, new Date())) {
        return { status: 'skipped', timestamp: meta?.timestamp };
      }

      const snapshot = await createDatabaseSnapshot();
      if (!meta?.timestamp && isSnapshotEmpty(snapshot)) {
        return { status: 'skipped-empty' };
      }

      const uploadedMeta = await uploadBackupToCloud(snapshot, shopId);
      return { status: 'uploaded', meta: uploadedMeta };
    } catch (err) {
      // Preserve local access; surface the failure in the backup settings and retry later.
      const msg = err?.message || String(err);
      const failureMeta = await recordBackupFailure(err, shopId);
      console.warn('Hourly auto-backup warning:', msg);
      return { status: 'error', message: msg, meta: failureMeta };
    } finally {
      activeAutoBackupPromise = null;
    }
  })();

  return activeAutoBackupPromise;
}
