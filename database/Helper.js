// database/Helper.js
import * as SQLite from 'expo-sqlite';

import { isUnconvertedEnquiry } from '../utils/enquiries';
import { getItemLowStockThreshold } from '../utils/inventory';
import { parseSearchQuery, scoreAndRankResults } from '../utils/universalSearch';

let cachedDb = null;
let dbInitPromise = null;
let currentActor = 'local';
let localMutationListener = null;
let syncWriteDepth = 0;

export function setCurrentActor(actor) {
  currentActor = typeof actor === 'string' && actor.trim() ? actor.trim() : 'local';
}

export function getCurrentActor() {
  return currentActor;
}

export function setLocalMutationListener(listener) {
  localMutationListener = typeof listener === 'function' ? listener : null;
}

function generateSyncId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

async function recordSyncMutation(db, tableName, syncId, operation = 'upsert') {
  if (syncWriteDepth > 0 || !syncId) return;
  try {
    await db.runAsync(
      `INSERT INTO sync_outbox (table_name, sync_id, operation, created_at)
       VALUES (?, ?, ?, ?)`,
      [tableName, syncId, operation, new Date().toISOString()]
    );
  } catch (e) {
    // Ignore in mocked/minimal test environments
  }
}

function emitLocalMutation() {
  if (syncWriteDepth > 0) return;
  if (typeof localMutationListener === 'function') {
    try {
      localMutationListener();
    } catch (e) {
      // Never block local DB operations on sync listener errors
    }
  }
}

export async function getDatabase() {
  if (cachedDb) return cachedDb;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = (async () => {
    try {
      const db = await SQLite.openDatabaseAsync('cellventory.db');

      await db.execAsync(`
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT,
      name TEXT NOT NULL,
      brand TEXT,
      model TEXT,
      part_type TEXT,
      quantity INTEGER DEFAULT 0,
      cost_price REAL,
      selling_price REAL,
      added_on TEXT,
      notes TEXT,
      imei TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_items_imei ON items(imei);

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      alt_phone TEXT,
      email TEXT,
      address TEXT,
      notes TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      imei TEXT,
      brand TEXT,
      model TEXT NOT NULL,
      device_type TEXT,
      serial_number TEXT,
      notes TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_devices_imei ON devices(imei);
    CREATE INDEX IF NOT EXISTS idx_devices_customer_id ON devices(customer_id);

    CREATE TABLE IF NOT EXISTS enquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
      customer_name TEXT,
      customer_phone TEXT,
      alt_phone TEXT,
      device_model TEXT,
      imei TEXT,
      notes TEXT,
      status TEXT DEFAULT 'Open',
      estimated_cost REAL DEFAULT 0,
      closed_at TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status);
    CREATE INDEX IF NOT EXISTS idx_enquiries_phone ON enquiries(customer_phone);
    CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON enquiries(created_at);

    CREATE TABLE IF NOT EXISTS repairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
      enquiry_id INTEGER REFERENCES enquiries(id) ON DELETE SET NULL,
      device_model TEXT NOT NULL,
      imei TEXT,
      issue TEXT,
      status TEXT DEFAULT 'In Progress',
      delivery_date TEXT,
      estimated_cost REAL DEFAULT 0,
      advance_paid REAL DEFAULT 0,
      notes TEXT,
      passcode TEXT,
      passcode_disabled INTEGER DEFAULT 0,
      sim_returned INTEGER DEFAULT 1,
      sd_returned INTEGER DEFAULT 0,
      alt_phone TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_repairs_customer_id ON repairs(customer_id);
    CREATE INDEX IF NOT EXISTS idx_repairs_device_id ON repairs(device_id);
    CREATE INDEX IF NOT EXISTS idx_repairs_enquiry_id ON repairs(enquiry_id);
    CREATE INDEX IF NOT EXISTS idx_repairs_imei ON repairs(imei);
    CREATE INDEX IF NOT EXISTS idx_repairs_status ON repairs(status);
    CREATE INDEX IF NOT EXISTS idx_repairs_delivery_date ON repairs(delivery_date);

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      enquiry_id INTEGER REFERENCES enquiries(id) ON DELETE SET NULL,
      item_name TEXT NOT NULL,
      category TEXT,
      quantity INTEGER NOT NULL,
      cost_price REAL DEFAULT 0,
      sold_price REAL NOT NULL,
      payment_mode TEXT DEFAULT 'Cash',
      customer_name TEXT,
      customer_phone TEXT,
      notes TEXT,
      created_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sales_item_id ON sales(item_id);
    CREATE INDEX IF NOT EXISTS idx_sales_customer_id ON sales(customer_id);
    CREATE INDEX IF NOT EXISTS idx_sales_enquiry_id ON sales(enquiry_id);
    CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);

    CREATE TABLE IF NOT EXISTS inventory_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
      item_name TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      quantity_delta INTEGER NOT NULL,
      quantity_before INTEGER,
      quantity_after INTEGER,
      source_type TEXT,
      source_id INTEGER,
      created_at TEXT NOT NULL,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_movements_item_created
      ON inventory_movements(item_id, created_at DESC, id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movements_source
      ON inventory_movements(source_type, source_id)
      WHERE source_type IS NOT NULL AND source_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS sync_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL,
      sync_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_table_sync ON sync_outbox(table_name, sync_id);

    CREATE TABLE IF NOT EXISTS sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS customer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      repair_id INTEGER REFERENCES repairs(id) ON DELETE SET NULL,
      sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
      amount REAL NOT NULL DEFAULT 0,
      payment_mode TEXT DEFAULT 'Cash',
      notes TEXT,
      created_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_customer_payments_customer_id ON customer_payments(customer_id);
    CREATE INDEX IF NOT EXISTS idx_customer_payments_repair_id ON customer_payments(repair_id);

    CREATE TABLE IF NOT EXISTS repair_parts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      repair_id INTEGER NOT NULL REFERENCES repairs(id) ON DELETE CASCADE,
      item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
      item_name TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_cost REAL DEFAULT 0,
      unit_price REAL DEFAULT 0,
      created_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_repair_parts_repair_id ON repair_parts(repair_id);
    CREATE INDEX IF NOT EXISTS idx_repair_parts_item_id ON repair_parts(item_id);

    CREATE TABLE IF NOT EXISTS item_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      imei TEXT NOT NULL,
      status TEXT DEFAULT 'in_stock',
      purchase_source TEXT,
      sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
      created_at TEXT,
      sync_id TEXT,
      created_on TEXT,
      created_by TEXT,
      updated_on TEXT,
      updated_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_item_units_item_id ON item_units(item_id);
    CREATE INDEX IF NOT EXISTS idx_item_units_imei ON item_units(imei);
  `);

  const columnMigrations = [
    'ALTER TABLE items ADD COLUMN min_stock INTEGER DEFAULT 10;',
    "ALTER TABLE items ADD COLUMN supplier_name TEXT DEFAULT '';",
    "ALTER TABLE items ADD COLUMN supplier_phone TEXT DEFAULT '';",
    "ALTER TABLE enquiries ADD COLUMN follow_up_date TEXT DEFAULT '';",
    "ALTER TABLE enquiries ADD COLUMN closed_reason TEXT DEFAULT '';",
    "ALTER TABLE repairs ADD COLUMN assigned_to TEXT DEFAULT '';",
    "ALTER TABLE repairs ADD COLUMN intake_checklist TEXT DEFAULT '';",
    'ALTER TABLE repairs ADD COLUMN warranty_days INTEGER DEFAULT 0;',
    "ALTER TABLE repairs ADD COLUMN payment_mode TEXT DEFAULT 'Cash';",
    "ALTER TABLE sales ADD COLUMN bill_id TEXT DEFAULT '';",
    "ALTER TABLE sales ADD COLUMN status TEXT DEFAULT 'Completed';",
    'ALTER TABLE sales ADD COLUMN returned_at TEXT;',
  ];
  for (const sql of columnMigrations) {
    try {
      await db.execAsync(sql);
    } catch (e) {}
  }

  // Ensure unique sync_id indexes exist on all synced tables
  for (const tableName of [
    'items',
    'customers',
    'devices',
    'enquiries',
    'repairs',
    'sales',
    'inventory_movements',
    'customer_payments',
    'repair_parts',
    'item_units',
  ]) {
    try {
      await db.execAsync(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_${tableName}_sync_id ON ${tableName}(sync_id);`
      );
    } catch (e) {}
  }

  try {
    await db.execAsync('PRAGMA user_version = 2;');
  } catch (e) {}

  await db.withTransactionAsync(async () => {
    await db.execAsync(
      `INSERT INTO inventory_movements (
        item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
        source_type, source_id, created_at
      )
      SELECT id, name, 'opening', quantity, 0, quantity, 'opening_baseline', id,
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      FROM items
      WHERE NOT EXISTS (
        SELECT 1 FROM inventory_movements
        WHERE item_id = items.id
      );`
    );
    await db.execAsync(
      `INSERT INTO inventory_movements (
        item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
        source_type, source_id, created_at
      )
      SELECT item_id, item_name, 'sale', -quantity, NULL, NULL, 'sale', id,
        COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      FROM sales
      WHERE NOT EXISTS (
        SELECT 1 FROM inventory_movements
        WHERE source_type = 'sale' AND source_id = sales.id
      );`
    );
  });

    cachedDb = db;
    return db;
  } catch (err) {
    dbInitPromise = null;
    throw err;
  }
})();

  return dbInitPromise;
}

async function insertInventoryMovement(
  db,
  {
    itemId,
    itemName,
    movementType,
    quantityDelta,
    quantityBefore,
    quantityAfter,
    sourceType,
    sourceId,
    createdAt = new Date().toISOString(),
  }
) {
  const syncId = generateSyncId();
  const actor = getCurrentActor();
  await db.runAsync(
    `INSERT INTO inventory_movements (
      item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
      source_type, source_id, created_at, sync_id, created_on, created_by, updated_on, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      itemId ?? null,
      itemName,
      movementType,
      quantityDelta,
      quantityBefore ?? null,
      quantityAfter ?? null,
      sourceType ?? null,
      sourceId ?? null,
      createdAt,
      syncId,
      createdAt,
      actor,
      createdAt,
      actor,
    ]
  );
  await recordSyncMutation(db, 'inventory_movements', syncId, 'upsert');
}

export { getItemLowStockThreshold };

export async function addItem(form) {
  const {
    category,
    name,
    brand = '',
    model = '',
    part_type = '',
    quantity = 0,
    cost_price = 0,
    selling_price = 0,
    notes = '',
    imei = '',
    min_stock,
    supplier_name,
    supplier_phone,
    unit_imeis,
    purchase_source = '',
  } = form;

  if (!category || !name) {
    throw new Error('Category and Name are required');
  }

  const parsedQty = parseInt(quantity, 10);
  if (isNaN(parsedQty) || parsedQty <= 0) {
    throw new Error('Quantity must be a valid positive number');
  }

  const parsedCost = cost_price && !isNaN(cost_price) ? parseFloat(cost_price) : 0;
  const parsedSelling = selling_price && !isNaN(selling_price) ? parseFloat(selling_price) : 0;
  const hasMinStock = min_stock !== undefined && min_stock !== null && String(min_stock).trim() !== '';
  const parsedMinStock = hasMinStock ? Math.max(1, parseInt(min_stock, 10) || 10) : 10;
  const cleanSupplierName = String(supplier_name || '').trim();
  const cleanSupplierPhone = String(supplier_phone || '').trim();
  const added_on = new Date().toISOString();
  const syncId = generateSyncId();
  const actor = getCurrentActor();

  const db = await getDatabase();
  let itemId;
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      `INSERT INTO items (
        category, name, brand, model, part_type,
        quantity, cost_price, selling_price,
        added_on, notes, imei,
        sync_id, created_on, created_by, updated_on, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        category,
        name,
        brand || '',
        model || '',
        part_type || '',
        parsedQty,
        parsedCost,
        parsedSelling,
        added_on,
        notes || '',
        (imei || '').trim(),
        syncId,
        added_on,
        actor,
        added_on,
        actor,
      ]
    );
    itemId = result.lastInsertRowId;

    if (hasMinStock || cleanSupplierName || cleanSupplierPhone) {
      await db.runAsync(
        `UPDATE items SET min_stock = ?, supplier_name = ?, supplier_phone = ? WHERE id = ?`,
        [parsedMinStock, cleanSupplierName, cleanSupplierPhone, itemId]
      );
    }

    if (Array.isArray(unit_imeis) && unit_imeis.length > 0) {
      for (const rawUnitImei of unit_imeis) {
        const cleanUnitImei = String(rawUnitImei || '').trim();
        if (!cleanUnitImei) continue;
        const unitSyncId = generateSyncId();
        await db.runAsync(
          `INSERT INTO item_units (
            item_id, imei, status, purchase_source, created_at,
            sync_id, created_on, created_by, updated_on, updated_by
          ) VALUES (?, ?, 'in_stock', ?, ?, ?, ?, ?, ?, ?)`,
          [
            itemId,
            cleanUnitImei,
            String(purchase_source || cleanSupplierName || '').trim(),
            added_on,
            unitSyncId,
            added_on,
            actor,
            added_on,
            actor,
          ]
        );
        await recordSyncMutation(db, 'item_units', unitSyncId, 'upsert');
      }
    }

    await recordSyncMutation(db, 'items', syncId, 'upsert');
    await insertInventoryMovement(db, {
      itemId,
      itemName: name,
      movementType: 'opening',
      quantityDelta: parsedQty,
      quantityBefore: 0,
      quantityAfter: parsedQty,
      sourceType: 'opening',
      sourceId: itemId,
      createdAt: added_on,
    });
  });

  emitLocalMutation();
  return {
    id: itemId,
    ...form,
    min_stock: parsedMinStock,
    supplier_name: cleanSupplierName,
    supplier_phone: cleanSupplierPhone,
    added_on,
    sync_id: syncId,
    created_on: added_on,
    created_by: actor,
    updated_on: added_on,
    updated_by: actor,
  };
}

export async function getAllItems() {
  const db = await getDatabase();
  return await db.getAllAsync('SELECT * FROM items ORDER BY id DESC');
}

export async function getItemById(id) {
  const db = await getDatabase();
  return await db.getFirstAsync('SELECT * FROM items WHERE id = ?', [id]);
}

export async function getItemByIMEI(imei) {
  if (!imei || !imei.trim()) return null;
  const db = await getDatabase();
  const clean = imei.trim();
  return await db.getFirstAsync(
    'SELECT * FROM items WHERE imei = ? OR notes LIKE ? ORDER BY id DESC LIMIT 1',
    [clean, `%${clean}%`]
  );
}

export async function getItemByUnitIMEI(imei) {
  if (!imei || !imei.trim()) return null;
  const db = await getDatabase();
  const clean = imei.trim();
  const direct = await getItemByIMEI(clean);
  if (direct) return direct;
  return await db.getFirstAsync(
    `SELECT i.* FROM item_units u JOIN items i ON u.item_id = i.id WHERE u.imei = ? ORDER BY u.id DESC LIMIT 1`,
    [clean]
  );
}

export async function getItemUnits(itemId) {
  if (!itemId) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM item_units WHERE item_id = ? ORDER BY CASE WHEN status = 'in_stock' THEN 0 ELSE 1 END, id DESC`,
    [itemId]
  );
}

export async function addItemUnits(itemId, imeis = [], purchaseSource = '') {
  if (!itemId) throw new Error('Item ID is required');
  const cleanImeis = (Array.isArray(imeis) ? imeis : [imeis])
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  if (!cleanImeis.length) return [];

  const db = await getDatabase();
  const now = new Date().toISOString();
  const actor = getCurrentActor();
  const created = [];

  await db.withTransactionAsync(async () => {
    for (const unitImei of cleanImeis) {
      const existing = await db.getFirstAsync(
        `SELECT id FROM item_units WHERE item_id = ? AND imei = ?`,
        [itemId, unitImei]
      );
      if (existing) continue;
      const syncId = generateSyncId();
      const res = await db.runAsync(
        `INSERT INTO item_units (
          item_id, imei, status, purchase_source, created_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, 'in_stock', ?, ?, ?, ?, ?, ?, ?)`,
        [itemId, unitImei, String(purchaseSource || '').trim(), now, syncId, now, actor, now, actor]
      );
      await recordSyncMutation(db, 'item_units', syncId, 'upsert');
      created.push({
        id: res.lastInsertRowId,
        item_id: itemId,
        imei: unitImei,
        status: 'in_stock',
        purchase_source: String(purchaseSource || '').trim(),
        created_at: now,
        sync_id: syncId,
      });
    }
  });

  if (created.length > 0) emitLocalMutation();
  return created;
}

export async function deleteItemUnit(unitId) {
  if (!unitId) throw new Error('Unit ID is required');
  const db = await getDatabase();
  const existing = await db.getFirstAsync('SELECT sync_id FROM item_units WHERE id = ?', [unitId]);
  await db.runAsync('DELETE FROM item_units WHERE id = ?', [unitId]);
  await recordSyncMutation(db, 'item_units', existing?.sync_id, 'delete');
  emitLocalMutation();
  return true;
}

export async function updateItem(id, form) {
  const {
    category,
    name,
    brand = '',
    model = '',
    part_type = '',
    quantity = 0,
    cost_price = 0,
    selling_price = 0,
    notes = '',
    imei = '',
    min_stock,
    supplier_name,
    supplier_phone,
  } = form;

  if (!id) {
    throw new Error('Item ID is required for update');
  }

  if (!category || !name) {
    throw new Error('Category and Name are required');
  }

  const parsedQty = parseInt(quantity, 10);
  if (isNaN(parsedQty) || parsedQty <= 0) {
    throw new Error('Quantity must be a valid positive number');
  }

  const parsedCost = cost_price && !isNaN(cost_price) ? parseFloat(cost_price) : 0;
  const parsedSelling = selling_price && !isNaN(selling_price) ? parseFloat(selling_price) : 0;
  const hasMinStock = min_stock !== undefined && min_stock !== null && String(min_stock).trim() !== '';
  const hasSupplier = supplier_name !== undefined || supplier_phone !== undefined;

  const updated_on = new Date().toISOString();
  const actor = getCurrentActor();

  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync(
      'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
      [id]
    );
    await db.runAsync(
      `UPDATE items SET
        category = ?, name = ?, brand = ?, model = ?, part_type = ?,
        quantity = ?, cost_price = ?, selling_price = ?, notes = ?, imei = ?,
        updated_on = ?, updated_by = ?
      WHERE id = ?`,
      [
        category,
        name,
        brand || '',
        model || '',
        part_type || '',
        parsedQty,
        parsedCost,
        parsedSelling,
        notes || '',
        (imei || '').trim(),
        updated_on,
        actor,
        id,
      ]
    );

    if (hasMinStock || hasSupplier) {
      const parsedMinStock = hasMinStock ? Math.max(1, parseInt(min_stock, 10) || 10) : 10;
      await db.runAsync(
        `UPDATE items SET min_stock = ?, supplier_name = ?, supplier_phone = ? WHERE id = ?`,
        [
          parsedMinStock,
          String(supplier_name || '').trim(),
          String(supplier_phone || '').trim(),
          id,
        ]
      );
    }

    await recordSyncMutation(db, 'items', existing?.sync_id, 'upsert');

    if (existing && Number(existing.quantity) !== parsedQty) {
      const quantityBefore = Number(existing.quantity) || 0;
      await insertInventoryMovement(db, {
        itemId: id,
        itemName: name,
        movementType: 'adjustment',
        quantityDelta: parsedQty - quantityBefore,
        quantityBefore,
        quantityAfter: parsedQty,
        sourceType: 'edit',
      });
    }
  });

  emitLocalMutation();
  return { id, ...form, updated_on, updated_by: actor };
}

export async function deleteItem(id) {
  if (!id) throw new Error('Item ID is required');
  const db = await getDatabase();
  const res = await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync(
      'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
      [id]
    );
    if (existing) {
      const quantityBefore = Number(existing.quantity) || 0;
      await insertInventoryMovement(db, {
        itemId: id,
        itemName: existing.name,
        movementType: 'removed',
        quantityDelta: -quantityBefore,
        quantityBefore,
        quantityAfter: 0,
        sourceType: 'delete',
        sourceId: id,
      });
      await db.runAsync('UPDATE inventory_movements SET item_id = NULL WHERE item_id = ?', [id]);
      await recordSyncMutation(db, 'items', existing.sync_id, 'delete');
    }
    return await db.runAsync('DELETE FROM items WHERE id = ?', [id]);
  });
  emitLocalMutation();
  return res;
}

export async function adjustItemQuantity(id, delta) {
  if (!id) throw new Error('Item ID is required');
  const parsedDelta = parseInt(delta, 10);
  if (isNaN(parsedDelta) || parsedDelta === 0) {
    throw new Error('Valid non-zero delta is required');
  }

  const updated_on = new Date().toISOString();
  const actor = getCurrentActor();
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const item = await db.getFirstAsync(
      'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
      [id]
    );
    if (!item) throw new Error('Item not found');

    const quantityBefore = Number(item.quantity) || 0;
    const quantityAfter = Math.max(0, quantityBefore + parsedDelta);
    await db.runAsync(
      `UPDATE items SET quantity = MAX(0, quantity + ?), updated_on = ?, updated_by = ? WHERE id = ?`,
      [parsedDelta, updated_on, actor, id]
    );
    await recordSyncMutation(db, 'items', item.sync_id, 'upsert');
    if (quantityAfter !== quantityBefore) {
      await insertInventoryMovement(db, {
        itemId: id,
        itemName: item.name,
        movementType: 'adjustment',
        quantityDelta: quantityAfter - quantityBefore,
        quantityBefore,
        quantityAfter,
        sourceType: 'manual_adjustment',
      });
    }
  });
  emitLocalMutation();
  return await getItemById(id);
}

export async function searchItems(text) {
  if (!text || !text.trim()) return [];
  const db = await getDatabase();
  const keyword = `%${text.trim()}%`;
  return await db.getAllAsync(
    `SELECT * FROM items WHERE name LIKE ? OR brand LIKE ? OR model LIKE ? ORDER BY id DESC`,
    [keyword, keyword, keyword]
  );
}

export async function getInventoryStats() {
  const db = await getDatabase();
  const total = await db.getAllAsync('SELECT COUNT(*) as count FROM items');
  const lowStock = await db.getAllAsync(
    'SELECT COUNT(*) as count FROM items WHERE quantity < COALESCE(NULLIF(min_stock, 0), 10)'
  );
  const recent = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM items WHERE added_on >= date('now', '-7 days')`
  );

  return {
    total: total[0]?.count || 0,
    lowStock: lowStock[0]?.count || 0,
    recent: recent[0]?.count || 0,
  };
}

export async function getReorderItems() {
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM items
     WHERE quantity < COALESCE(NULLIF(min_stock, 0), 10)
     ORDER BY quantity ASC, id DESC`
  );
}

export async function recordSale({
  item_id,
  item_name,
  category = '',
  quantity = 1,
  cost_price = 0,
  sold_price,
  payment_mode = 'Cash',
  customer_name = '',
  customer_phone = '',
  customer_id = null,
  enquiry_id = null,
  convert_inquiry_id = null,
  notes = '',
}) {
  const parsedQty = parseInt(quantity, 10);
  if (isNaN(parsedQty) || parsedQty <= 0) {
    throw new Error('Quantity must be greater than zero');
  }
  const parsedSoldPrice = parseFloat(sold_price);
  if (isNaN(parsedSoldPrice) || parsedSoldPrice < 0) {
    throw new Error('Valid selling price is required');
  }

  const db = await getDatabase();
  const created_at = new Date().toISOString();
  const resolvedEnquiryId = enquiry_id ?? convert_inquiry_id ?? null;
  let saleId;
  let sourceEnquiry = null;
  let resolvedCustomerId = customer_id || null;
  let cleanPhone = String(customer_phone || '').trim();
  let cleanName = String(customer_name || '').trim();

  await db.withTransactionAsync(async () => {
    if (resolvedEnquiryId) {
      sourceEnquiry = await db.getFirstAsync(
        'SELECT * FROM enquiries WHERE id = ?',
        [resolvedEnquiryId]
      );
      if (!sourceEnquiry || !isUnconvertedEnquiry(sourceEnquiry)) {
        throw new Error('Enquiry is no longer available for conversion');
      }
      if (!resolvedCustomerId && sourceEnquiry.customer_id) {
        resolvedCustomerId = sourceEnquiry.customer_id;
      }
    }

    const actor = getCurrentActor();
    // Link or create customer if phone is provided and no customer_id yet
    cleanPhone = String(customer_phone || sourceEnquiry?.customer_phone || '').trim();
    cleanName = String(customer_name || sourceEnquiry?.customer_name || '').trim();
    if (!resolvedCustomerId && cleanPhone) {
      const existingCust = await db.getFirstAsync(
        'SELECT * FROM customers WHERE phone = ? ORDER BY id ASC LIMIT 1',
        [cleanPhone]
      );
      if (existingCust) {
        resolvedCustomerId = existingCust.id;
      } else if (cleanName) {
        const custSyncId = generateSyncId();
        const custRes = await db.runAsync(
          'INSERT INTO customers (name, phone, created_at, updated_at, sync_id, created_on, created_by, updated_on, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [cleanName, cleanPhone, created_at, created_at, custSyncId, created_at, actor, created_at, actor]
        );
        resolvedCustomerId = custRes.lastInsertRowId;
        await recordSyncMutation(db, 'customers', custSyncId, 'upsert');
      }
    }

    let currentItem = null;
    if (item_id) {
      currentItem = await db.getFirstAsync(
        'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
        [item_id]
      );
      if (!currentItem) throw new Error('Item not found');
      if (parsedQty > Number(currentItem.quantity)) {
        throw new Error(`Insufficient stock: only ${currentItem.quantity} unit(s) available.`);
      }
    }

    const saleSyncId = generateSyncId();
    const result = await db.runAsync(
      `INSERT INTO sales (
        item_id, customer_id, enquiry_id, item_name, category, quantity, cost_price, sold_price,
        payment_mode, customer_name, customer_phone, notes, created_at,
        sync_id, created_on, created_by, updated_on, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item_id || null,
        resolvedCustomerId,
        resolvedEnquiryId,
        item_name,
        category,
        parsedQty,
        parseFloat(cost_price) || 0,
        parsedSoldPrice,
        payment_mode,
        cleanName,
        cleanPhone,
        (notes || '').trim(),
        created_at,
        saleSyncId,
        created_at,
        actor,
        created_at,
        actor,
      ]
    );
    saleId = result.lastInsertRowId;
    await recordSyncMutation(db, 'sales', saleSyncId, 'upsert');

    if (currentItem) {
      const quantityBefore = Number(currentItem.quantity);
      const quantityAfter = quantityBefore - parsedQty;
      await db.runAsync(
        `UPDATE items SET quantity = quantity - ?, updated_on = ?, updated_by = ? WHERE id = ?`,
        [parsedQty, created_at, actor, item_id]
      );
      await recordSyncMutation(db, 'items', currentItem.sync_id, 'upsert');
      await insertInventoryMovement(db, {
        itemId: item_id,
        itemName: item_name,
        movementType: 'sale',
        quantityDelta: -parsedQty,
        quantityBefore,
        quantityAfter,
        sourceType: 'sale',
        sourceId: saleId,
        createdAt: created_at,
      });
    }

    if (resolvedEnquiryId) {
      const conversion = await db.runAsync(
        `UPDATE enquiries
         SET customer_id = COALESCE(customer_id, ?),
             customer_name = COALESCE(NULLIF(?, ''), customer_name),
             customer_phone = COALESCE(NULLIF(?, ''), customer_phone),
             status = 'Converted',
             closed_at = ?,
             updated_at = ?,
             updated_on = ?,
             updated_by = ?
         WHERE id = ?`,
        [resolvedCustomerId, cleanName, cleanPhone, created_at, created_at, created_at, actor, resolvedEnquiryId]
      );
      if (!conversion.changes) {
        throw new Error('Failed to convert enquiry after recording purchase');
      }
      const enqRow = await db.getFirstAsync('SELECT sync_id FROM enquiries WHERE id = ?', [resolvedEnquiryId]);
      await recordSyncMutation(db, 'enquiries', enqRow?.sync_id, 'upsert');
    }
  });

  emitLocalMutation();

  const updatedItem = item_id ? await getItemById(item_id) : null;

  return {
    sale: {
      id: saleId,
      item_id,
      customer_id: resolvedCustomerId,
      enquiry_id: resolvedEnquiryId,
      item_name,
      category,
      quantity: parsedQty,
      cost_price: parseFloat(cost_price) || 0,
      sold_price: parsedSoldPrice,
      payment_mode,
      customer_name: cleanName || customer_name,
      customer_phone: cleanPhone || customer_phone,
      notes: (notes || '').trim(),
      created_at,
    },
    updatedItem,
  };
}

export async function restockItem(itemId, addedQty, newCostPrice) {
  if (!itemId) throw new Error('Item ID is required');
  const parsedQty = parseInt(addedQty, 10);
  if (isNaN(parsedQty) || parsedQty <= 0) {
    throw new Error('Valid restock quantity is required');
  }

  const updated_on = new Date().toISOString();
  const actor = getCurrentActor();
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const item = await db.getFirstAsync(
      'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
      [itemId]
    );
    if (!item) throw new Error('Item not found');

    const quantityBefore = Number(item.quantity) || 0;
    const quantityAfter = quantityBefore + parsedQty;
    if (
      newCostPrice !== undefined &&
      newCostPrice !== null &&
      !isNaN(newCostPrice) &&
      parseFloat(newCostPrice) > 0
    ) {
      await db.runAsync(
        `UPDATE items SET quantity = quantity + ?, cost_price = ?, updated_on = ?, updated_by = ? WHERE id = ?`,
        [parsedQty, parseFloat(newCostPrice), updated_on, actor, itemId]
      );
    } else {
      await db.runAsync(
        `UPDATE items SET quantity = quantity + ?, updated_on = ?, updated_by = ? WHERE id = ?`,
        [parsedQty, updated_on, actor, itemId]
      );
    }
    await recordSyncMutation(db, 'items', item.sync_id, 'upsert');
    await insertInventoryMovement(db, {
      itemId,
      itemName: item.name,
      movementType: 'restock',
      quantityDelta: parsedQty,
      quantityBefore,
      quantityAfter,
      sourceType: 'restock',
      createdAt: updated_on,
    });
  });

  emitLocalMutation();
  return await getItemById(itemId);
}

export function computeFinancialSummary(items = []) {
  let totalUnits = 0;
  let totalCost = 0;
  let totalRetail = 0;
  let lowStock = 0;
  let outOfStock = 0;

  for (const item of items) {
    const q = Number(item.quantity) || 0;
    const cost = Number(item.cost_price) || 0;
    const sell = Number(item.selling_price) || 0;
    const threshold = getItemLowStockThreshold(item);
    totalUnits += q;
    totalCost += q * cost;
    totalRetail += q * sell;
    if (q === 0) {
      outOfStock++;
    } else if (q < threshold) {
      lowStock++;
    }
  }

  const potentialProfit = Math.max(0, totalRetail - totalCost);
  const marginPercent = totalRetail > 0 ? ((potentialProfit / totalRetail) * 100).toFixed(1) : '0';

  return {
    total_items: items.length,
    total_units: totalUnits,
    total_cost_value: totalCost,
    total_retail_value: totalRetail,
    potential_profit: potentialProfit,
    margin_percent: marginPercent,
    low_stock_count: lowStock,
    out_of_stock_count: outOfStock,
  };
}

export async function getInventoryFinancialSummary() {
  const items = await getAllItems();
  return computeFinancialSummary(items);
}

export async function getSalesByItemId(itemId) {
  if (!itemId) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM sales WHERE item_id = ? ORDER BY id DESC`,
    [itemId]
  );
}

export async function getStockMovementsByItemId(itemId, limit = 20, offset = 0) {
  if (!itemId) return [];
  const parsedLimit = Math.max(1, parseInt(limit, 10) || 20);
  const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM inventory_movements
     WHERE item_id = ?
     ORDER BY created_at DESC, id DESC
     LIMIT ? OFFSET ?`,
    [itemId, parsedLimit, parsedOffset]
  );
}

export async function getAllSales(limit = 50) {
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM sales ORDER BY id DESC LIMIT ?`,
    [limit]
  );
}

export async function recordMultiItemSale({
  cartItems = [],
  payment_mode = 'Cash',
  customer_name = '',
  customer_phone = '',
  customer_id = null,
  discount = 0,
  notes = '',
}) {
  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    throw new Error('At least one item is required in the bill.');
  }

  const parsedDiscount = Math.max(0, parseFloat(discount) || 0);
  const db = await getDatabase();
  const created_at = new Date().toISOString();
  const actor = getCurrentActor();
  const billId = `INV-${created_at.slice(0, 10).replace(/-/g, '')}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;

  let resolvedCustomerId = customer_id || null;
  const cleanPhone = String(customer_phone || '').trim();
  const cleanName = String(customer_name || '').trim();
  const createdSales = [];

  // Pre-compute gross subtotal to pro-rate bill discount fairly across line items
  const normalizedLines = cartItems.map((line) => {
    const qty = parseInt(line.quantity, 10);
    const unitPrice = parseFloat(line.sold_price ?? line.selling_price ?? 0);
    if (isNaN(qty) || qty <= 0) {
      throw new Error(`Invalid quantity for ${line.item_name || line.name || 'item'}`);
    }
    if (isNaN(unitPrice) || unitPrice < 0) {
      throw new Error(`Invalid price for ${line.item_name || line.name || 'item'}`);
    }
    return {
      item_id: line.item_id ?? line.id ?? null,
      item_name: line.item_name || line.name || 'Item',
      category: line.category || '',
      quantity: qty,
      cost_price: parseFloat(line.cost_price) || 0,
      unit_price: unitPrice,
      line_gross: unitPrice * qty,
      unit_imei: String(line.unit_imei || '').trim(),
    };
  });

  const grossSubtotal = normalizedLines.reduce((sum, l) => sum + l.line_gross, 0);
  const effectiveDiscount = Math.min(parsedDiscount, grossSubtotal);

  await db.withTransactionAsync(async () => {
    if (!resolvedCustomerId && cleanPhone) {
      const existingCust = await db.getFirstAsync(
        'SELECT * FROM customers WHERE phone = ? ORDER BY id ASC LIMIT 1',
        [cleanPhone]
      );
      if (existingCust) {
        resolvedCustomerId = existingCust.id;
      } else if (cleanName) {
        const custSyncId = generateSyncId();
        const custRes = await db.runAsync(
          'INSERT INTO customers (name, phone, created_at, updated_at, sync_id, created_on, created_by, updated_on, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [cleanName, cleanPhone, created_at, created_at, custSyncId, created_at, actor, created_at, actor]
        );
        resolvedCustomerId = custRes.lastInsertRowId;
        await recordSyncMutation(db, 'customers', custSyncId, 'upsert');
      }
    }

    let remainingDiscount = effectiveDiscount;
    for (let idx = 0; idx < normalizedLines.length; idx += 1) {
      const line = normalizedLines[idx];
      let currentItem = null;
      if (line.item_id) {
        currentItem = await db.getFirstAsync(
          'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
          [line.item_id]
        );
        if (!currentItem) {
          throw new Error(`Item not found: ${line.item_name}`);
        }
        if (line.quantity > Number(currentItem.quantity)) {
          throw new Error(
            `Insufficient stock for ${currentItem.name}: only ${currentItem.quantity} available.`
          );
        }
      }

      const isLast = idx === normalizedLines.length - 1;
      const lineDiscount =
        grossSubtotal > 0
          ? isLast
            ? remainingDiscount
            : Math.round((line.line_gross / grossSubtotal) * effectiveDiscount * 100) / 100
          : 0;
      remainingDiscount = Math.max(0, remainingDiscount - lineDiscount);
      const netLineTotal = Math.max(0, line.line_gross - lineDiscount);
      const netUnitSoldPrice = line.quantity > 0 ? Math.round((netLineTotal / line.quantity) * 100) / 100 : 0;

      const saleSyncId = generateSyncId();
      const saleNotes = [String(notes || '').trim(), lineDiscount > 0 ? `Discount: ₹${lineDiscount}` : '']
        .filter(Boolean)
        .join(' · ');

      const saleRes = await db.runAsync(
        `INSERT INTO sales (
          item_id, customer_id, enquiry_id, item_name, category, quantity, cost_price, sold_price,
          payment_mode, customer_name, customer_phone, notes, created_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          line.item_id,
          resolvedCustomerId,
          null,
          line.item_name,
          line.category,
          line.quantity,
          line.cost_price,
          netUnitSoldPrice,
          payment_mode,
          cleanName,
          cleanPhone,
          saleNotes,
          created_at,
          saleSyncId,
          created_at,
          actor,
          created_at,
          actor,
        ]
      );
      const saleId = saleRes.lastInsertRowId;
      await db.runAsync(`UPDATE sales SET bill_id = ?, status = 'Completed' WHERE id = ?`, [
        billId,
        saleId,
      ]);
      await recordSyncMutation(db, 'sales', saleSyncId, 'upsert');

      if (currentItem) {
        const quantityBefore = Number(currentItem.quantity);
        const quantityAfter = quantityBefore - line.quantity;
        await db.runAsync(
          `UPDATE items SET quantity = quantity - ?, updated_on = ?, updated_by = ? WHERE id = ?`,
          [line.quantity, created_at, actor, line.item_id]
        );
        await recordSyncMutation(db, 'items', currentItem.sync_id, 'upsert');
        await insertInventoryMovement(db, {
          itemId: line.item_id,
          itemName: line.item_name,
          movementType: 'sale',
          quantityDelta: -line.quantity,
          quantityBefore,
          quantityAfter,
          sourceType: 'sale',
          sourceId: saleId,
          createdAt: created_at,
        });

        if (line.unit_imei) {
          const unitRow = await db.getFirstAsync(
            `SELECT id, sync_id FROM item_units WHERE item_id = ? AND imei = ? AND status = 'in_stock' LIMIT 1`,
            [line.item_id, line.unit_imei]
          );
          if (unitRow) {
            await db.runAsync(
              `UPDATE item_units SET status = 'sold', sale_id = ?, updated_on = ?, updated_by = ? WHERE id = ?`,
              [saleId, created_at, actor, unitRow.id]
            );
            await recordSyncMutation(db, 'item_units', unitRow.sync_id, 'upsert');
          }
        }
      }

      createdSales.push({
        id: saleId,
        bill_id: billId,
        item_id: line.item_id,
        item_name: line.item_name,
        quantity: line.quantity,
        sold_price: netUnitSoldPrice,
        line_total: netLineTotal,
        payment_mode,
        customer_id: resolvedCustomerId,
        customer_name: cleanName,
        customer_phone: cleanPhone,
        created_at,
      });
    }
  });

  emitLocalMutation();
  return {
    billId,
    sales: createdSales,
    grossSubtotal,
    discount: effectiveDiscount,
    netTotal: Math.max(0, grossSubtotal - effectiveDiscount),
  };
}

export async function returnOrVoidSale(saleId, reason = '') {
  if (!saleId) throw new Error('Sale ID is required');
  const db = await getDatabase();
  const now = new Date().toISOString();
  const actor = getCurrentActor();

  await db.withTransactionAsync(async () => {
    const sale = await db.getFirstAsync('SELECT * FROM sales WHERE id = ?', [saleId]);
    if (!sale) throw new Error('Sale record not found');
    if (String(sale.status || '').toLowerCase() === 'returned') {
      throw new Error('This sale has already been returned.');
    }

    const updatedNotes = [sale.notes, reason ? `Returned: ${reason}` : 'Returned']
      .filter(Boolean)
      .join(' · ');

    await db.runAsync(
      `UPDATE sales SET status = 'Returned', returned_at = ?, notes = ?, updated_on = ?, updated_by = ? WHERE id = ?`,
      [now, updatedNotes, now, actor, saleId]
    );
    await recordSyncMutation(db, 'sales', sale.sync_id, 'upsert');

    if (sale.item_id) {
      const item = await db.getFirstAsync(
        'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
        [sale.item_id]
      );
      if (item) {
        const qtyToRestore = Math.max(1, parseInt(sale.quantity, 10) || 1);
        const before = Number(item.quantity) || 0;
        const after = before + qtyToRestore;
        await db.runAsync(
          `UPDATE items SET quantity = quantity + ?, updated_on = ?, updated_by = ? WHERE id = ?`,
          [qtyToRestore, now, actor, item.id]
        );
        await recordSyncMutation(db, 'items', item.sync_id, 'upsert');
        await insertInventoryMovement(db, {
          itemId: item.id,
          itemName: item.name,
          movementType: 'return',
          quantityDelta: qtyToRestore,
          quantityBefore: before,
          quantityAfter: after,
          sourceType: 'sale_return',
          sourceId: saleId,
          createdAt: now,
        });
      }
    }

    const linkedUnit = await db.getFirstAsync(
      `SELECT id, sync_id FROM item_units WHERE sale_id = ?`,
      [saleId]
    );
    if (linkedUnit) {
      await db.runAsync(
        `UPDATE item_units SET status = 'in_stock', sale_id = NULL, updated_on = ?, updated_by = ? WHERE id = ?`,
        [now, actor, linkedUnit.id]
      );
      await recordSyncMutation(db, 'item_units', linkedUnit.sync_id, 'upsert');
    }
  });

  emitLocalMutation();
  return true;
}

export async function getSalesAndProfitReport({ startIso = '', endIso = '' } = {}) {
  const db = await getDatabase();
  const hasRange = Boolean(startIso && endIso);

  const sales = hasRange
    ? await db.getAllAsync(
        `SELECT * FROM sales WHERE created_at >= ? AND created_at <= ? ORDER BY id DESC`,
        [startIso, endIso]
      )
    : await db.getAllAsync(`SELECT * FROM sales ORDER BY id DESC LIMIT 200`);

  const repairPayments = hasRange
    ? await db.getAllAsync(
        `SELECT cp.*, c.name as customer_name, c.phone as customer_phone, r.device_model
         FROM customer_payments cp
         LEFT JOIN customers c ON cp.customer_id = c.id
         LEFT JOIN repairs r ON cp.repair_id = r.id
         WHERE cp.created_at >= ? AND cp.created_at <= ?
         ORDER BY cp.id DESC`,
        [startIso, endIso]
      )
    : await db.getAllAsync(
        `SELECT cp.*, c.name as customer_name, c.phone as customer_phone, r.device_model
         FROM customer_payments cp
         LEFT JOIN customers c ON cp.customer_id = c.id
         LEFT JOIN repairs r ON cp.repair_id = r.id
         ORDER BY cp.id DESC LIMIT 200`
      );

  const deliveredRepairs = hasRange
    ? await db.getAllAsync(
        `SELECT r.*, c.name as customer_name, c.phone as customer_phone
         FROM repairs r
         LEFT JOIN customers c ON r.customer_id = c.id
         WHERE r.status = 'Delivered' AND r.updated_at >= ? AND r.updated_at <= ?
         ORDER BY r.id DESC`,
        [startIso, endIso]
      )
    : await db.getAllAsync(
        `SELECT r.*, c.name as customer_name, c.phone as customer_phone
         FROM repairs r
         LEFT JOIN customers c ON r.customer_id = c.id
         WHERE r.status = 'Delivered'
         ORDER BY r.id DESC LIMIT 200`
      );

  const repairParts = hasRange
    ? await db.getAllAsync(
        `SELECT rp.* FROM repair_parts rp
         JOIN repairs r ON rp.repair_id = r.id
         WHERE r.status = 'Delivered' AND r.updated_at >= ? AND r.updated_at <= ?`,
        [startIso, endIso]
      )
    : await db.getAllAsync(
        `SELECT rp.* FROM repair_parts rp
         JOIN repairs r ON rp.repair_id = r.id
         WHERE r.status = 'Delivered'`
      );

  const byMode = { Cash: 0, UPI: 0, Card: 0, Khata: 0 };
  let salesRevenue = 0;
  let salesCost = 0;
  let activeSalesCount = 0;
  let returnedSalesCount = 0;

  for (const s of sales || []) {
    if (String(s.status || '').toLowerCase() === 'returned') {
      returnedSalesCount += 1;
      continue;
    }
    const qty = Number(s.quantity) || 1;
    const lineTotal = (Number(s.sold_price) || 0) * qty;
    const lineCost = (Number(s.cost_price) || 0) * qty;
    salesRevenue += lineTotal;
    salesCost += lineCost;
    activeSalesCount += 1;
    const mode = byMode[s.payment_mode] !== undefined ? s.payment_mode : 'Cash';
    byMode[mode] += lineTotal;
  }

  let repairCollections = 0;
  for (const p of repairPayments || []) {
    const amt = Number(p.amount) || 0;
    repairCollections += amt;
    const mode = byMode[p.payment_mode] !== undefined ? p.payment_mode : 'Cash';
    byMode[mode] += amt;
  }

  // Fallback for legacy delivered repairs that didn't insert into customer_payments
  const paymentRepairIds = new Set(
    (repairPayments || []).filter((p) => p.repair_id != null).map((p) => String(p.repair_id))
  );
  let legacyRepairRevenue = 0;
  for (const r of deliveredRepairs || []) {
    if (!paymentRepairIds.has(String(r.id))) {
      const amt = Number(r.advance_paid) || Number(r.estimated_cost) || 0;
      legacyRepairRevenue += amt;
      const mode = byMode[r.payment_mode] !== undefined ? r.payment_mode : 'Cash';
      byMode[mode] += amt;
    }
  }

  const totalPartsCost = (repairParts || []).reduce(
    (sum, p) => sum + (Number(p.unit_cost) || 0) * (Number(p.quantity) || 1),
    0
  );

  const totalRepairRevenue = repairCollections + legacyRepairRevenue;
  const totalRevenue = salesRevenue + totalRepairRevenue;
  const totalCost = salesCost + totalPartsCost;
  const grossProfit = totalRevenue - totalCost;

  return {
    sales: sales || [],
    repairPayments: repairPayments || [],
    deliveredRepairs: deliveredRepairs || [],
    summary: {
      totalRevenue,
      salesRevenue,
      totalRepairRevenue,
      salesCost,
      totalPartsCost,
      grossProfit,
      activeSalesCount,
      returnedSalesCount,
      deliveredRepairsCount: (deliveredRepairs || []).length,
      byMode,
    },
  };
}


export async function getSalesByCustomerId(customerId, phone = '') {
  const cleanDigits = String(phone || '').replace(/\D/g, '');
  if (!customerId && cleanDigits.length < 6) return [];
  const db = await getDatabase();
  if (customerId && cleanDigits.length >= 6) {
    return await db.getAllAsync(
      `SELECT * FROM sales
       WHERE customer_id = ?
          OR (customer_id IS NULL AND REPLACE(REPLACE(REPLACE(customer_phone, ' ', ''), '-', ''), '+', '') LIKE ?)
       ORDER BY id DESC`,
      [customerId, `%${cleanDigits.slice(-10)}`]
    );
  }
  if (customerId) {
    return await db.getAllAsync(
      'SELECT * FROM sales WHERE customer_id = ? ORDER BY id DESC',
      [customerId]
    );
  }
  return await db.getAllAsync(
    `SELECT * FROM sales
     WHERE REPLACE(REPLACE(REPLACE(customer_phone, ' ', ''), '-', ''), '+', '') LIKE ?
     ORDER BY id DESC`,
    [`%${cleanDigits.slice(-10)}`]
  );
}

// -------------------------------------------------------------
// Customer Directory Functions (Pure Customer Profiles)
// -------------------------------------------------------------

export async function findOrCreateCustomer({
  name,
  phone,
  alt_phone = '',
  email = '',
  address = '',
  notes = '',
}) {
  const cleanPhone = (phone || '').trim();
  const cleanName = (name || '').trim();

  if (!cleanPhone) {
    throw new Error('Mobile number is required');
  }

  const db = await getDatabase();
  const existing = await db.getFirstAsync(
    'SELECT * FROM customers WHERE phone = ? ORDER BY id ASC LIMIT 1',
    [cleanPhone]
  );

  if (existing) {
    if (cleanName && cleanName !== existing.name && cleanName !== 'Walk-in Customer') {
      const updated_at = new Date().toISOString();
      const actor = getCurrentActor();
      await db.runAsync('UPDATE customers SET name = ?, updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?', [
        cleanName,
        updated_at,
        updated_at,
        actor,
        existing.id,
      ]);
      await recordSyncMutation(db, 'customers', existing.sync_id, 'upsert');
      emitLocalMutation();
      return { ...existing, name: cleanName, updated_at, updated_on: updated_at, updated_by: actor };
    }
    return existing;
  }

  if (!cleanName) {
    throw new Error('Customer name is required');
  }

  const now = new Date().toISOString();
  const syncId = generateSyncId();
  const actor = getCurrentActor();
  const result = await db.runAsync(
    'INSERT INTO customers (name, phone, alt_phone, email, address, notes, created_at, updated_at, sync_id, created_on, created_by, updated_on, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      now,
      now,
      syncId,
      now,
      actor,
      now,
      actor,
    ]
  );
  await recordSyncMutation(db, 'customers', syncId, 'upsert');
  emitLocalMutation();

  return {
    id: result.lastInsertRowId,
    name: cleanName,
    phone: cleanPhone,
    alt_phone: (alt_phone || '').trim(),
    email: (email || '').trim(),
    address: (address || '').trim(),
    notes: (notes || '').trim(),
    created_at: now,
    updated_at: now,
    sync_id: syncId,
    created_on: now,
    created_by: actor,
    updated_on: now,
    updated_by: actor,
  };
}

export async function addCustomer(form) {
  const {
    name = '',
    phone = '',
    alt_phone = '',
    email = '',
    address = '',
    notes = '',
  } = form;

  const cleanPhone = (phone || '').trim();
  const cleanName = (name || '').trim();

  if (!cleanPhone) {
    throw new Error('Mobile number is required');
  }
  if (!cleanName) {
    throw new Error('Customer name is required');
  }

  const now = new Date().toISOString();
  const syncId = generateSyncId();
  const actor = getCurrentActor();
  const db = await getDatabase();
  const result = await db.runAsync(
    `INSERT INTO customers (
      name, phone, alt_phone, email, address, notes, created_at, updated_at,
      sync_id, created_on, created_by, updated_on, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      now,
      now,
      syncId,
      now,
      actor,
      now,
      actor,
    ]
  );
  await recordSyncMutation(db, 'customers', syncId, 'upsert');
  emitLocalMutation();

  return {
    id: result.lastInsertRowId,
    name: cleanName,
    phone: cleanPhone,
    alt_phone: (alt_phone || '').trim(),
    email: (email || '').trim(),
    address: (address || '').trim(),
    notes: (notes || '').trim(),
    created_at: now,
    updated_at: now,
    sync_id: syncId,
    created_on: now,
    created_by: actor,
    updated_on: now,
    updated_by: actor,
  };
}

export async function getAllCustomers() {
  const db = await getDatabase();
  return await db.getAllAsync('SELECT * FROM customers ORDER BY id DESC');
}

export async function getCustomerById(id) {
  if (!id) return null;
  const db = await getDatabase();
  return await db.getFirstAsync('SELECT * FROM customers WHERE id = ?', [id]);
}

export async function getCustomerByPhone(phone) {
  if (!phone || !phone.trim()) return null;
  const db = await getDatabase();
  return await db.getFirstAsync(
    'SELECT * FROM customers WHERE phone = ? ORDER BY id DESC LIMIT 1',
    [phone.trim()]
  );
}

export async function getCustomerHistoryByPhone(phone) {
  if (!phone || !phone.trim()) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    'SELECT * FROM customers WHERE phone = ? ORDER BY id DESC',
    [phone.trim()]
  );
}

export async function updateCustomer(id, form) {
  if (!id) throw new Error('Customer ID is required');

  const {
    name = '',
    phone = '',
    alt_phone = '',
    email = '',
    address = '',
    notes = '',
  } = form;

  const cleanPhone = (phone || '').trim();
  const cleanName = (name || '').trim();

  if (!cleanPhone) {
    throw new Error('Mobile number is required');
  }
  if (!cleanName) {
    throw new Error('Customer name is required');
  }

  const updated_at = new Date().toISOString();
  const actor = getCurrentActor();
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE customers SET
      name = ?,
      phone = ?,
      alt_phone = ?,
      email = ?,
      address = ?,
      notes = ?,
      updated_at = ?,
      updated_on = ?,
      updated_by = ?
    WHERE id = ?`,
    [
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      updated_at,
      updated_at,
      actor,
      id,
    ]
  );
  const updatedCustomer = await getCustomerById(id);
  await recordSyncMutation(db, 'customers', updatedCustomer?.sync_id, 'upsert');
  emitLocalMutation();

  return updatedCustomer;
}

export async function deleteCustomer(id) {
  if (!id) throw new Error('Customer ID is required');
  const db = await getDatabase();
  const existing = await db.getFirstAsync('SELECT sync_id FROM customers WHERE id = ?', [id]);
  await db.runAsync('DELETE FROM customers WHERE id = ?', [id]);
  await recordSyncMutation(db, 'customers', existing?.sync_id, 'delete');
  emitLocalMutation();
  return true;
}

export async function searchCustomers(text) {
  if (!text || !text.trim()) return await getAllCustomers();
  const db = await getDatabase();
  const keyword = `%${text.trim()}%`;
  return await db.getAllAsync(
    `SELECT * FROM customers
     WHERE name LIKE ? OR phone LIKE ? OR alt_phone LIKE ? OR email LIKE ?
     ORDER BY id DESC`,
    [keyword, keyword, keyword, keyword]
  );
}

export async function getCustomerStats() {
  const db = await getDatabase();
  const total = await db.getAllAsync('SELECT COUNT(*) as count FROM customers');
  const repairs = await db.getAllAsync('SELECT COUNT(*) as count FROM repairs');
  const purchases = await db.getAllAsync('SELECT COUNT(*) as count FROM sales');

  return {
    total: total[0]?.count || 0,
    repairs: repairs[0]?.count || 0,
    purchases: purchases[0]?.count || 0,
  };
}

export async function searchCustomersByPhonePrefix(digits, limit = 5) {
  if (!digits || !digits.trim()) return [];
  const db = await getDatabase();
  const keyword = `%${digits.trim()}%`;
  return await db.getAllAsync(
    'SELECT * FROM customers WHERE phone LIKE ? ORDER BY id DESC LIMIT ?',
    [keyword, limit]
  );
}

// -------------------------------------------------------------
// Device Registry Functions (Customer / Repair / Enquiry Devices)
// -------------------------------------------------------------

export async function findOrCreateDevice({
  customer_id = null,
  imei = '',
  brand = '',
  model = '',
  device_type = '',
  serial_number = '',
  notes = '',
}) {
  const cleanImei = (imei || '').trim();
  const cleanModel = (model || '').trim();

  if (!cleanImei && !cleanModel) {
    return null;
  }

  const db = await getDatabase();
  const now = new Date().toISOString();

  if (cleanImei) {
    const existing = await db.getFirstAsync(
      'SELECT * FROM devices WHERE imei = ? ORDER BY id DESC LIMIT 1',
      [cleanImei]
    );
    if (existing) {
      const nextCustomerId = customer_id || existing.customer_id || null;
      const nextModel = cleanModel || existing.model;
      if (nextCustomerId !== existing.customer_id || nextModel !== existing.model) {
        const actor = getCurrentActor();
        await db.runAsync(
          'UPDATE devices SET customer_id = ?, model = ?, updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?',
          [nextCustomerId, nextModel, now, now, actor, existing.id]
        );
        await recordSyncMutation(db, 'devices', existing.sync_id, 'upsert');
        emitLocalMutation();
        return { ...existing, customer_id: nextCustomerId, model: nextModel, updated_at: now, updated_on: now, updated_by: actor };
      }
      return existing;
    }
  }

  if (customer_id && cleanModel) {
    const existingByModel = await db.getFirstAsync(
      'SELECT * FROM devices WHERE customer_id = ? AND model = ? ORDER BY id DESC LIMIT 1',
      [customer_id, cleanModel]
    );
    if (existingByModel) {
      return existingByModel;
    }
  }

  const finalModel = cleanModel || 'Device';
  const syncId = generateSyncId();
  const actor = getCurrentActor();
  const result = await db.runAsync(
    `INSERT INTO devices (
      customer_id, imei, brand, model, device_type, serial_number, notes, created_at, updated_at,
      sync_id, created_on, created_by, updated_on, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      customer_id || null,
      cleanImei,
      (brand || '').trim(),
      finalModel,
      (device_type || '').trim(),
      (serial_number || '').trim(),
      (notes || '').trim(),
      now,
      now,
      syncId,
      now,
      actor,
      now,
      actor,
    ]
  );
  await recordSyncMutation(db, 'devices', syncId, 'upsert');
  emitLocalMutation();

  return {
    id: result.lastInsertRowId,
    customer_id: customer_id || null,
    imei: cleanImei,
    brand: (brand || '').trim(),
    model: finalModel,
    device_type: (device_type || '').trim(),
    serial_number: (serial_number || '').trim(),
    notes: (notes || '').trim(),
    created_at: now,
    updated_at: now,
    sync_id: syncId,
    created_on: now,
    created_by: actor,
    updated_on: now,
    updated_by: actor,
  };
}

export async function getDeviceById(id) {
  if (!id) return null;
  const db = await getDatabase();
  return await db.getFirstAsync('SELECT * FROM devices WHERE id = ?', [id]);
}

export async function getDeviceByIMEI(imei) {
  if (!imei || !imei.trim()) return null;
  const db = await getDatabase();
  return await db.getFirstAsync(
    `SELECT d.*, c.name as customer_name, c.phone as customer_phone
     FROM devices d
     LEFT JOIN customers c ON d.customer_id = c.id
     WHERE d.imei = ?
     ORDER BY d.id DESC LIMIT 1`,
    [imei.trim()]
  );
}

export async function getDevicesByCustomerId(customerId) {
  if (!customerId) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    'SELECT * FROM devices WHERE customer_id = ? ORDER BY id DESC',
    [customerId]
  );
}

export async function searchDevicesByIMEIPrefix(digits, limit = 5) {
  if (!digits || !digits.trim()) return [];
  const db = await getDatabase();
  const keyword = `%${digits.trim()}%`;
  return await db.getAllAsync(
    `SELECT d.*, c.name as customer_name, c.phone as customer_phone
     FROM devices d
     LEFT JOIN customers c ON d.customer_id = c.id
     WHERE d.imei LIKE ?
     ORDER BY d.id DESC LIMIT ?`,
    [keyword, limit]
  );
}

// -------------------------------------------------------------
// Enquiries Management Functions (Dedicated Enquiries Table)
// -------------------------------------------------------------

export async function addEnquiry(form) {
  const {
    customer_id = null,
    device_id = null,
    customer_name = '',
    customer_phone = '',
    name = '',
    phone = '',
    alt_phone = '',
    device_model = '',
    imei = '',
    notes = '',
    status = 'Open',
    estimated_cost = 0,
  } = form;

  const cleanPhone = String(customer_phone || phone || '').trim();
  const cleanName = String(customer_name || name || '').trim() || 'Walk-in Customer';
  const cleanModel = String(device_model || '').trim();
  const cleanImei = String(imei || '').trim();
  const cleanStatus = String(status || 'Open').trim();

  const cleanCostStr = String(
    estimated_cost !== undefined && estimated_cost !== null ? estimated_cost : ''
  ).replace(/[^0-9.]/g, '');
  const parsedCost = cleanCostStr && !isNaN(cleanCostStr) ? parseFloat(cleanCostStr) : 0;

  let resolvedCustomerId = customer_id || null;
  if (!resolvedCustomerId && cleanPhone) {
    const cust = await findOrCreateCustomer({
      name: cleanName,
      phone: cleanPhone,
      alt_phone: (alt_phone || '').trim(),
    });
    if (cust) resolvedCustomerId = cust.id;
  }

  let resolvedDeviceId = device_id || null;
  if (!resolvedDeviceId && cleanImei) {
    const dev = await findOrCreateDevice({
      customer_id: resolvedCustomerId,
      imei: cleanImei,
      model: cleanModel,
    });
    if (dev) resolvedDeviceId = dev.id;
  }

  if (!resolvedCustomerId && !resolvedDeviceId) {
    throw new Error('Enquiry must reference a customer or a device.');
  }

  const now = new Date().toISOString();
  const syncId = generateSyncId();
  const actor = getCurrentActor();
  const db = await getDatabase();
  const result = await db.runAsync(
    `INSERT INTO enquiries (
      customer_id, device_id, customer_name, customer_phone, alt_phone,
      device_model, imei, notes, status, estimated_cost,
      created_at, updated_at, sync_id, created_on, created_by, updated_on, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      resolvedCustomerId,
      resolvedDeviceId,
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      cleanModel,
      cleanImei,
      (notes || '').trim(),
      cleanStatus,
      parsedCost,
      now,
      now,
      syncId,
      now,
      actor,
      now,
      actor,
    ]
  );
  await recordSyncMutation(db, 'enquiries', syncId, 'upsert');
  emitLocalMutation();

  return {
    id: result.lastInsertRowId,
    customer_id: resolvedCustomerId,
    device_id: resolvedDeviceId,
    customer_name: cleanName,
    customer_phone: cleanPhone,
    alt_phone: (alt_phone || '').trim(),
    device_model: cleanModel,
    imei: cleanImei,
    notes: (notes || '').trim(),
    status: cleanStatus,
    estimated_cost: parsedCost,
    closed_at: null,
    created_at: now,
    updated_at: now,
    sync_id: syncId,
    created_on: now,
    created_by: actor,
    updated_on: now,
    updated_by: actor,
  };
}

export async function getAllEnquiries() {
  const db = await getDatabase();
  return await db.getAllAsync('SELECT * FROM enquiries ORDER BY id DESC');
}

export async function getOpenEnquiries() {
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM enquiries
     WHERE status NOT IN ('Converted', 'converted', 'Closed', 'closed')
       AND (closed_at IS NULL OR closed_at = '')
     ORDER BY id DESC`
  );
}

export async function getEnquiriesByCustomerId(customerId, phone = '', altPhone = '') {
  const phones = [phone, altPhone]
    .map((p) => String(p || '').replace(/\D/g, ''))
    .filter((d) => d.length >= 6)
    .map((d) => d.slice(-10));
  if (!customerId && phones.length === 0) return [];

  const clauses = [];
  const params = [];
  if (customerId) {
    clauses.push('customer_id = ?');
    params.push(customerId);
  }
  for (const p of phones) {
    clauses.push(
      "REPLACE(REPLACE(REPLACE(customer_phone, ' ', ''), '-', ''), '+', '') LIKE ?",
      "REPLACE(REPLACE(REPLACE(alt_phone, ' ', ''), '-', ''), '+', '') LIKE ?"
    );
    params.push(`%${p}`, `%${p}`);
  }

  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM enquiries WHERE (${clauses.join(' OR ')}) ORDER BY id DESC`,
    params
  );
}

export async function findOpenEnquiriesByIdentifier({ phone = '', imei = '' } = {}) {
  const cleanPhone = String(phone || '').replace(/[^0-9]/g, '').trim();
  const cleanImei = String(imei || '').replace(/[^0-9]/g, '').trim();

  const clauses = [];
  const params = [];

  if (cleanPhone.length >= 10) {
    clauses.push('(customer_phone = ? OR alt_phone = ?)');
    params.push(cleanPhone, cleanPhone);
  }
  if (cleanImei.length >= 14) {
    clauses.push('imei = ?');
    params.push(cleanImei);
  }

  if (clauses.length === 0) return [];

  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM enquiries
     WHERE status NOT IN ('Converted', 'converted', 'Closed', 'closed')
       AND (closed_at IS NULL OR closed_at = '')
       AND (${clauses.join(' OR ')})
     ORDER BY id DESC`,
    params
  );
}

export async function getEnquiryById(id) {
  if (!id) return null;
  const db = await getDatabase();
  return await db.getFirstAsync('SELECT * FROM enquiries WHERE id = ?', [id]);
}

export async function updateEnquiry(id, form) {
  if (!id) throw new Error('Enquiry ID is required');
  const {
    customer_name = '',
    customer_phone = '',
    name = '',
    phone = '',
    alt_phone = '',
    device_model = '',
    imei = '',
    notes = '',
    status = 'Open',
    estimated_cost = 0,
    follow_up_date,
    closed_reason,
  } = form;

  const cleanPhone = String(customer_phone || phone || '').trim();
  const cleanName = String(customer_name || name || '').trim() || 'Walk-in Customer';
  const cleanCostStr = String(
    estimated_cost !== undefined && estimated_cost !== null ? estimated_cost : ''
  ).replace(/[^0-9.]/g, '');
  const parsedCost = cleanCostStr && !isNaN(cleanCostStr) ? parseFloat(cleanCostStr) : 0;
  const updated_at = new Date().toISOString();
  const actor = getCurrentActor();

  const db = await getDatabase();
  await db.runAsync(
    `UPDATE enquiries SET
      customer_name = ?,
      customer_phone = ?,
      alt_phone = ?,
      device_model = ?,
      imei = ?,
      notes = ?,
      status = ?,
      estimated_cost = ?,
      updated_at = ?,
      updated_on = ?,
      updated_by = ?
    WHERE id = ?`,
    [
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      (device_model || '').trim(),
      (imei || '').trim(),
      (notes || '').trim(),
      (status || 'Open').trim(),
      parsedCost,
      updated_at,
      updated_at,
      actor,
      id,
    ]
  );

  if (follow_up_date !== undefined || closed_reason !== undefined) {
    await db.runAsync(
      `UPDATE enquiries SET follow_up_date = COALESCE(?, follow_up_date), closed_reason = COALESCE(?, closed_reason) WHERE id = ?`,
      [
        follow_up_date !== undefined ? String(follow_up_date || '').trim() : null,
        closed_reason !== undefined ? String(closed_reason || '').trim() : null,
        id,
      ]
    );
  }

  const updatedEnquiry = await getEnquiryById(id);
  await recordSyncMutation(db, 'enquiries', updatedEnquiry?.sync_id, 'upsert');
  emitLocalMutation();

  return updatedEnquiry;
}

export async function closeEnquiry(id, reason = '') {
  if (!id) throw new Error('Enquiry ID is required');
  const db = await getDatabase();
  const now = new Date().toISOString();
  const actor = getCurrentActor();
  await db.runAsync(
    `UPDATE enquiries SET status = 'Closed', closed_at = COALESCE(closed_at, ?), closed_reason = COALESCE(NULLIF(?, ''), closed_reason), updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?`,
    [now, String(reason || '').trim(), now, now, actor, id]
  );
  const closedEnquiry = await getEnquiryById(id);
  await recordSyncMutation(db, 'enquiries', closedEnquiry?.sync_id, 'upsert');
  emitLocalMutation();
  return closedEnquiry;
}

export async function deleteEnquiry(id) {
  if (!id) throw new Error('Enquiry ID is required');
  const db = await getDatabase();
  const existing = await db.getFirstAsync('SELECT sync_id FROM enquiries WHERE id = ?', [id]);
  await db.runAsync('DELETE FROM enquiries WHERE id = ?', [id]);
  await recordSyncMutation(db, 'enquiries', existing?.sync_id, 'delete');
  emitLocalMutation();
  return true;
}

// -------------------------------------------------------------
// Repair Orders / Multi-Device Jobs Management Functions
// -------------------------------------------------------------

export function formatTokenNumber(id) {
  if (!id) return 'TK-0001';
  return `TK-${String(id).padStart(4, '0')}`;
}

export async function addRepair(form) {
  const {
    customer_id,
    device_id = null,
    enquiry_id = null,
    device_model,
    imei = '',
    issue = '',
    status = 'In Progress',
    delivery_date = '',
    estimated_cost = 0,
    advance_paid = 0,
    notes = '',
    passcode = '',
    passcode_disabled = 0,
    sim_returned = 1,
    sd_returned = 0,
    alt_phone = '',
    assigned_to,
    intake_checklist,
    warranty_days,
    payment_mode,
  } = form;

  if (!customer_id) {
    throw new Error('Customer ID is required');
  }
  if (!device_model || !device_model.trim()) {
    throw new Error('Device model is required');
  }

  const cleanModel = device_model.trim();
  const cleanImei = (imei || '').trim();
  let resolvedDeviceId = device_id || null;
  if (!resolvedDeviceId && cleanImei) {
    const dev = await findOrCreateDevice({
      customer_id,
      imei: cleanImei,
      model: cleanModel,
    });
    if (dev) resolvedDeviceId = dev.id;
  }

  const parsedCost =
    estimated_cost !== undefined && estimated_cost !== '' && !isNaN(estimated_cost)
      ? parseFloat(estimated_cost)
      : 0;
  const parsedAdvance =
    advance_paid !== undefined && advance_paid !== '' && !isNaN(advance_paid)
      ? parseFloat(advance_paid)
      : 0;
  const created_at = new Date().toISOString();
  const syncId = generateSyncId();
  const actor = getCurrentActor();

  const db = await getDatabase();
  const result = await db.runAsync(
    `INSERT INTO repairs (
      customer_id, device_id, enquiry_id, device_model, imei, issue, status, delivery_date,
      estimated_cost, advance_paid, notes, passcode, passcode_disabled, sim_returned, sd_returned, alt_phone, created_at, updated_at,
      sync_id, created_on, created_by, updated_on, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      customer_id,
      resolvedDeviceId,
      enquiry_id || null,
      cleanModel,
      cleanImei,
      (issue || notes || '').trim(),
      (status || 'In Progress').trim(),
      (delivery_date || '').trim(),
      parsedCost,
      parsedAdvance,
      (notes || '').trim(),
      (passcode || '').trim(),
      passcode_disabled ? 1 : 0,
      sim_returned !== undefined && sim_returned !== null ? (sim_returned ? 1 : 0) : 1,
      sd_returned ? 1 : 0,
      (alt_phone || '').trim(),
      created_at,
      created_at,
      syncId,
      created_at,
      actor,
      created_at,
      actor,
    ]
  );
  const repairId = result.lastInsertRowId;

  const hasRepairExtensions =
    assigned_to !== undefined ||
    intake_checklist !== undefined ||
    warranty_days !== undefined ||
    payment_mode !== undefined;
  const serializedChecklist =
    typeof intake_checklist === 'string'
      ? intake_checklist
      : intake_checklist
      ? JSON.stringify(intake_checklist)
      : '';
  const parsedWarrantyDays = warranty_days != null ? Math.max(0, parseInt(warranty_days, 10) || 0) : 0;
  if (hasRepairExtensions) {
    await db.runAsync(
      `UPDATE repairs SET assigned_to = ?, intake_checklist = ?, warranty_days = ?, payment_mode = ? WHERE id = ?`,
      [
        String(assigned_to || '').trim(),
        serializedChecklist,
        parsedWarrantyDays,
        String(payment_mode || 'Cash').trim(),
        repairId,
      ]
    );
  }

  await recordSyncMutation(db, 'repairs', syncId, 'upsert');
  emitLocalMutation();

  return {
    id: repairId,
    customer_id,
    device_id: resolvedDeviceId,
    enquiry_id: enquiry_id || null,
    device_model: cleanModel,
    imei: cleanImei,
    issue: (issue || notes || '').trim(),
    status: (status || 'In Progress').trim(),
    delivery_date: (delivery_date || '').trim(),
    estimated_cost: parsedCost,
    advance_paid: parsedAdvance,
    notes: (notes || '').trim(),
    passcode: (passcode || '').trim(),
    passcode_disabled: passcode_disabled ? 1 : 0,
    sim_returned: sim_returned !== undefined && sim_returned !== null ? (sim_returned ? 1 : 0) : 1,
    sd_returned: sd_returned ? 1 : 0,
    alt_phone: (alt_phone || '').trim(),
    created_at,
    updated_at: created_at,
    sync_id: syncId,
    created_on: created_at,
    created_by: actor,
    updated_on: created_at,
    updated_by: actor,
  };
}

export async function getRepairsByCustomerId(customerId) {
  if (!customerId) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    'SELECT * FROM repairs WHERE customer_id = ? ORDER BY id DESC',
    [customerId]
  );
}

export async function getRepairById(id) {
  if (!id) return null;
  const db = await getDatabase();
  return await db.getFirstAsync(
    `SELECT r.*, c.name as customer_name, c.phone as customer_phone
     FROM repairs r
     JOIN customers c ON r.customer_id = c.id
     WHERE r.id = ?`,
    [id]
  );
}

export async function updateRepair(id, form) {
  if (!id) throw new Error('Repair ID is required');

  const {
    device_model,
    imei = '',
    issue = '',
    status = 'In Progress',
    delivery_date = '',
    estimated_cost = 0,
    advance_paid = 0,
    notes = '',
    passcode = '',
    passcode_disabled = 0,
    sim_returned = 1,
    sd_returned = 0,
    alt_phone = '',
    assigned_to,
    intake_checklist,
    warranty_days,
    payment_mode,
  } = form;

  const parsedCost =
    estimated_cost !== undefined && estimated_cost !== '' && !isNaN(estimated_cost)
      ? parseFloat(estimated_cost)
      : 0;
  const parsedAdvance =
    advance_paid !== undefined && advance_paid !== '' && !isNaN(advance_paid)
      ? parseFloat(advance_paid)
      : 0;
  const updated_at = new Date().toISOString();
  const actor = getCurrentActor();

  const db = await getDatabase();
  await db.runAsync(
    `UPDATE repairs SET
      device_model = ?, imei = ?, issue = ?, status = ?,
      delivery_date = ?, estimated_cost = ?, advance_paid = ?, notes = ?,
      passcode = ?, passcode_disabled = ?, sim_returned = ?, sd_returned = ?, alt_phone = ?, updated_at = ?,
      updated_on = ?, updated_by = ?
     WHERE id = ?`,
    [
      (device_model || '').trim(),
      (imei || '').trim(),
      (issue || notes || '').trim(),
      (status || 'In Progress').trim(),
      (delivery_date || '').trim(),
      parsedCost,
      parsedAdvance,
      (notes || '').trim(),
      (passcode || '').trim(),
      passcode_disabled ? 1 : 0,
      sim_returned !== undefined && sim_returned !== null ? (sim_returned ? 1 : 0) : 1,
      sd_returned ? 1 : 0,
      (alt_phone || '').trim(),
      updated_at,
      updated_at,
      actor,
      id,
    ]
  );

  if (
    assigned_to !== undefined ||
    intake_checklist !== undefined ||
    warranty_days !== undefined ||
    payment_mode !== undefined
  ) {
    const serializedChecklist =
      typeof intake_checklist === 'string'
        ? intake_checklist
        : intake_checklist
        ? JSON.stringify(intake_checklist)
        : null;
    await db.runAsync(
      `UPDATE repairs SET
        assigned_to = COALESCE(?, assigned_to),
        intake_checklist = COALESCE(?, intake_checklist),
        warranty_days = COALESCE(?, warranty_days),
        payment_mode = COALESCE(?, payment_mode)
       WHERE id = ?`,
      [
        assigned_to !== undefined ? String(assigned_to || '').trim() : null,
        serializedChecklist,
        warranty_days !== undefined ? Math.max(0, parseInt(warranty_days, 10) || 0) : null,
        payment_mode !== undefined ? String(payment_mode || 'Cash').trim() : null,
        id,
      ]
    );
  }

  const updatedRepair = await getRepairById(id);
  await recordSyncMutation(db, 'repairs', updatedRepair?.sync_id, 'upsert');
  emitLocalMutation();

  return updatedRepair;
}

export async function deliverRepairWithPayment(
  repairId,
  { collectedAmount = 0, paymentMode = 'Cash', notes = '' } = {}
) {
  if (!repairId) throw new Error('Repair ID is required');
  const db = await getDatabase();
  const now = new Date().toISOString();
  const actor = getCurrentActor();
  const mode = String(paymentMode || 'Cash').trim();
  const parsedAmount = Math.max(0, parseFloat(collectedAmount) || 0);

  await db.withTransactionAsync(async () => {
    const repair = await db.getFirstAsync('SELECT * FROM repairs WHERE id = ?', [repairId]);
    if (!repair) throw new Error('Repair not found');

    const currentAdv = Number(repair.advance_paid) || 0;
    const nextAdvance = mode === 'Khata' ? currentAdv : currentAdv + parsedAmount;

    await db.runAsync(
      `UPDATE repairs SET status = 'Delivered', advance_paid = ?, payment_mode = ?, updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?`,
      [nextAdvance, mode, now, now, actor, repairId]
    );
    await recordSyncMutation(db, 'repairs', repair.sync_id, 'upsert');

    if (mode !== 'Khata' && parsedAmount > 0) {
      const paySyncId = generateSyncId();
      await db.runAsync(
        `INSERT INTO customer_payments (
          customer_id, repair_id, sale_id, amount, payment_mode, notes, created_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          repair.customer_id,
          repairId,
          parsedAmount,
          mode,
          String(notes || `Delivery payment (${repair.device_model || 'Device'})`).trim(),
          now,
          paySyncId,
          now,
          actor,
          now,
          actor,
        ]
      );
      await recordSyncMutation(db, 'customer_payments', paySyncId, 'upsert');
    }
  });

  emitLocalMutation();
  return await getRepairById(repairId);
}

export async function recordCustomerPayment({
  customer_id,
  repair_id = null,
  sale_id = null,
  amount,
  payment_mode = 'Cash',
  notes = '',
}) {
  if (!customer_id) throw new Error('Customer ID is required');
  const parsedAmount = parseFloat(amount);
  if (isNaN(parsedAmount) || parsedAmount <= 0) {
    throw new Error('Payment amount must be greater than zero');
  }

  const db = await getDatabase();
  const now = new Date().toISOString();
  const actor = getCurrentActor();
  const paySyncId = generateSyncId();
  let paymentId;

  await db.withTransactionAsync(async () => {
    const res = await db.runAsync(
      `INSERT INTO customer_payments (
        customer_id, repair_id, sale_id, amount, payment_mode, notes, created_at,
        sync_id, created_on, created_by, updated_on, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customer_id,
        repair_id || null,
        sale_id || null,
        parsedAmount,
        String(payment_mode || 'Cash').trim(),
        String(notes || '').trim(),
        now,
        paySyncId,
        now,
        actor,
        now,
        actor,
      ]
    );
    paymentId = res.lastInsertRowId;
    await recordSyncMutation(db, 'customer_payments', paySyncId, 'upsert');

    if (repair_id) {
      const rep = await db.getFirstAsync('SELECT sync_id FROM repairs WHERE id = ?', [repair_id]);
      await db.runAsync(
        `UPDATE repairs SET advance_paid = COALESCE(advance_paid, 0) + ?, updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?`,
        [parsedAmount, now, now, actor, repair_id]
      );
      await recordSyncMutation(db, 'repairs', rep?.sync_id, 'upsert');
    }
  });

  emitLocalMutation();
  return {
    id: paymentId,
    customer_id,
    repair_id: repair_id || null,
    sale_id: sale_id || null,
    amount: parsedAmount,
    payment_mode: String(payment_mode || 'Cash').trim(),
    notes: String(notes || '').trim(),
    created_at: now,
    sync_id: paySyncId,
  };
}

export async function getPaymentsByCustomerId(customerId) {
  if (!customerId) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM customer_payments WHERE customer_id = ? ORDER BY created_at DESC, id DESC`,
    [customerId]
  );
}

export async function getAllCustomerPayments() {
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM customer_payments ORDER BY created_at DESC, id DESC`
  );
}

export async function getPartsByRepairId(repairId) {
  if (!repairId) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT * FROM repair_parts WHERE repair_id = ? ORDER BY id DESC`,
    [repairId]
  );
}

export async function addRepairPart({
  repair_id,
  item_id,
  quantity = 1,
  unit_price,
  addToEstimate = false,
}) {
  if (!repair_id) throw new Error('Repair ID is required');
  if (!item_id) throw new Error('Inventory item is required');
  const parsedQty = parseInt(quantity, 10);
  if (isNaN(parsedQty) || parsedQty <= 0) {
    throw new Error('Part quantity must be at least 1');
  }

  const db = await getDatabase();
  const now = new Date().toISOString();
  const actor = getCurrentActor();
  const partSyncId = generateSyncId();
  let createdPart = null;

  await db.withTransactionAsync(async () => {
    const item = await db.getFirstAsync('SELECT * FROM items WHERE id = ?', [item_id]);
    if (!item) throw new Error('Inventory item not found');
    if (Number(item.quantity) < parsedQty) {
      throw new Error(`Insufficient stock for ${item.name}: only ${item.quantity} left.`);
    }

    const repair = await db.getFirstAsync('SELECT id, sync_id FROM repairs WHERE id = ?', [
      repair_id,
    ]);
    if (!repair) throw new Error('Repair job not found');

    const resolvedPrice =
      unit_price !== undefined && unit_price !== '' && !isNaN(unit_price)
        ? parseFloat(unit_price)
        : parseFloat(item.selling_price) || 0;
    const resolvedCost = parseFloat(item.cost_price) || 0;

    const res = await db.runAsync(
      `INSERT INTO repair_parts (
        repair_id, item_id, item_name, quantity, unit_cost, unit_price, created_at,
        sync_id, created_on, created_by, updated_on, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        repair_id,
        item_id,
        item.name,
        parsedQty,
        resolvedCost,
        resolvedPrice,
        now,
        partSyncId,
        now,
        actor,
        now,
        actor,
      ]
    );
    const partId = res.lastInsertRowId;
    await recordSyncMutation(db, 'repair_parts', partSyncId, 'upsert');

    const before = Number(item.quantity) || 0;
    const after = before - parsedQty;
    await db.runAsync(
      `UPDATE items SET quantity = quantity - ?, updated_on = ?, updated_by = ? WHERE id = ?`,
      [parsedQty, now, actor, item_id]
    );
    await recordSyncMutation(db, 'items', item.sync_id, 'upsert');

    await insertInventoryMovement(db, {
      itemId: item_id,
      itemName: item.name,
      movementType: 'repair_part',
      quantityDelta: -parsedQty,
      quantityBefore: before,
      quantityAfter: after,
      sourceType: 'repair_part',
      sourceId: partId,
      createdAt: now,
    });

    if (addToEstimate && resolvedPrice > 0) {
      await db.runAsync(
        `UPDATE repairs SET estimated_cost = COALESCE(estimated_cost, 0) + ?, updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?`,
        [resolvedPrice * parsedQty, now, now, actor, repair_id]
      );
      await recordSyncMutation(db, 'repairs', repair.sync_id, 'upsert');
    }

    createdPart = {
      id: partId,
      repair_id,
      item_id,
      item_name: item.name,
      quantity: parsedQty,
      unit_cost: resolvedCost,
      unit_price: resolvedPrice,
      created_at: now,
      sync_id: partSyncId,
    };
  });

  emitLocalMutation();
  return createdPart;
}

export async function removeRepairPart(partId) {
  if (!partId) throw new Error('Repair part ID is required');
  const db = await getDatabase();
  const now = new Date().toISOString();
  const actor = getCurrentActor();

  await db.withTransactionAsync(async () => {
    const part = await db.getFirstAsync('SELECT * FROM repair_parts WHERE id = ?', [partId]);
    if (!part) return;

    if (part.item_id) {
      const item = await db.getFirstAsync(
        'SELECT id, name, quantity, sync_id FROM items WHERE id = ?',
        [part.item_id]
      );
      if (item) {
        const qty = Number(part.quantity) || 1;
        const before = Number(item.quantity) || 0;
        const after = before + qty;
        await db.runAsync(
          `UPDATE items SET quantity = quantity + ?, updated_on = ?, updated_by = ? WHERE id = ?`,
          [qty, now, actor, item.id]
        );
        await recordSyncMutation(db, 'items', item.sync_id, 'upsert');
        await insertInventoryMovement(db, {
          itemId: item.id,
          itemName: item.name,
          movementType: 'repair_part_return',
          quantityDelta: qty,
          quantityBefore: before,
          quantityAfter: after,
          sourceType: 'repair_part_return',
          sourceId: partId,
          createdAt: now,
        });
      }
    }

    await db.runAsync('DELETE FROM repair_parts WHERE id = ?', [partId]);
    await recordSyncMutation(db, 'repair_parts', part.sync_id, 'delete');
  });

  emitLocalMutation();
  return true;
}

export async function updateRepairStatus(id, newStatus) {
  if (!id) throw new Error('Repair ID is required');
  const db = await getDatabase();
  const updated_at = new Date().toISOString();
  const actor = getCurrentActor();
  const normalizedStatus = (newStatus || 'In Progress').trim();

  if (normalizedStatus === 'Delivered') {
    await db.runAsync(
      'UPDATE repairs SET status = ?, advance_paid = MAX(COALESCE(estimated_cost, 0), COALESCE(advance_paid, 0)), updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?',
      [normalizedStatus, updated_at, updated_at, actor, id]
    );
  } else {
    await db.runAsync('UPDATE repairs SET status = ?, updated_at = ?, updated_on = ?, updated_by = ? WHERE id = ?', [
      normalizedStatus,
      updated_at,
      updated_at,
      actor,
      id,
    ]);
  }
  const updatedRepair = await getRepairById(id);
  await recordSyncMutation(db, 'repairs', updatedRepair?.sync_id, 'upsert');
  emitLocalMutation();
  return updatedRepair;
}

export async function deleteRepair(id) {
  if (!id) throw new Error('Repair ID is required');
  const db = await getDatabase();
  const existing = await db.getFirstAsync('SELECT sync_id FROM repairs WHERE id = ?', [id]);
  await db.runAsync('DELETE FROM repairs WHERE id = ?', [id]);
  await recordSyncMutation(db, 'repairs', existing?.sync_id, 'delete');
  emitLocalMutation();
  return true;
}

export async function getAllRepairs() {
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT r.*, c.name as customer_name, c.phone as customer_phone
     FROM repairs r
     JOIN customers c ON r.customer_id = c.id
     ORDER BY r.id DESC`
  );
}

export async function getCustomerWithRepairs(customerId) {
  if (!customerId) return null;
  const customer = await getCustomerById(customerId);
  if (!customer) return null;

  const [repairs, devices, sales] = await Promise.all([
    getRepairsByCustomerId(customerId),
    getDevicesByCustomerId(customerId),
    getSalesByCustomerId(customerId),
  ]);

  let totalEstimated = 0;
  let totalAdvance = 0;
  let activeRepairsCount = 0;

  for (const r of repairs) {
    const est = parseFloat(r.estimated_cost) || 0;
    const rawAdv = parseFloat(r.advance_paid) || 0;
    const isDelivered = r.status === 'Delivered';
    const adv = isDelivered ? Math.max(est, rawAdv) : rawAdv;
    totalEstimated += est;
    totalAdvance += adv;
    if (!isDelivered) {
      activeRepairsCount++;
    }
  }

  const totalBalanceDue = Math.max(0, totalEstimated - totalAdvance);

  return {
    ...customer,
    repairs,
    devices,
    sales,
    stats: {
      totalEstimated,
      totalAdvance,
      totalBalanceDue,
      activeRepairsCount,
      totalDevicesCount: devices.length || repairs.length,
    },
  };
}

export async function convertEnquiryToRepair(enquiryId, form) {
  if (!enquiryId) throw new Error('Enquiry ID is required');

  const {
    phone = '',
    name = '',
    device_model = '',
    imei = '',
    email = '',
    address = '',
    notes = '',
    delivery_date = '',
    estimated_cost = 0,
    advance_paid = 0,
    status = 'In Progress',
    alt_phone = '',
    passcode = '',
    passcode_disabled = 0,
    sim_returned = 1,
    sd_returned = 0,
  } = form;

  const cleanPhone = (phone || '').trim();
  const cleanAltPhone = (alt_phone || '').trim();
  const cleanName = (name || '').trim() || 'Walk-in Customer';
  const cleanStatus =
    status && status !== 'Inquiry' && status !== 'Enquiry' ? status.trim() : 'In Progress';
  const cleanCostStr = String(
    estimated_cost !== undefined && estimated_cost !== null ? estimated_cost : ''
  ).replace(/[^0-9.]/g, '');
  const parsedCost = cleanCostStr && !isNaN(cleanCostStr) ? parseFloat(cleanCostStr) : 0;
  const cleanAdvStr = String(
    advance_paid !== undefined && advance_paid !== null ? advance_paid : ''
  ).replace(/[^0-9.]/g, '');
  const parsedAdvance = cleanAdvStr && !isNaN(cleanAdvStr) ? parseFloat(cleanAdvStr) : 0;

  // 1. Find or create customer record
  const customer = await findOrCreateCustomer({
    name: cleanName,
    phone: cleanPhone,
    alt_phone: cleanAltPhone,
    email,
    address,
    notes,
  });

  // 2. Find or create device record only if IMEI is available
  const cleanImei = (imei || '').trim();
  const device = cleanImei
    ? await findOrCreateDevice({
        customer_id: customer.id,
        imei: cleanImei,
        model: device_model || 'Device',
      })
    : null;

  // 3. Create repair linked to customer, device, and enquiry_id
  const repairRecord = await addRepair({
    customer_id: customer.id,
    device_id: device ? device.id : null,
    enquiry_id: enquiryId,
    device_model: device_model || 'Device',
    imei: imei || '',
    issue: notes || '',
    status: cleanStatus,
    delivery_date: delivery_date || '',
    estimated_cost: parsedCost,
    advance_paid: parsedAdvance,
    notes: notes || '',
    passcode,
    passcode_disabled,
    sim_returned,
    sd_returned,
    alt_phone: cleanAltPhone,
  });

  // 4. Mark source enquiry as Converted
  const closedAtTimestamp = new Date().toISOString();
  const actor = getCurrentActor();
  const db = await getDatabase();
  const existingEnquiry = await db.getFirstAsync('SELECT sync_id FROM enquiries WHERE id = ?', [enquiryId]);
  await db.runAsync(
    `UPDATE enquiries SET
      customer_id = ?,
      device_id = COALESCE(device_id, ?),
      customer_name = ?,
      customer_phone = ?,
      alt_phone = ?,
      device_model = ?,
      imei = ?,
      status = 'Converted',
      estimated_cost = ?,
      closed_at = ?,
      updated_at = ?,
      updated_on = ?,
      updated_by = ?
    WHERE id = ?`,
    [
      customer.id,
      device ? device.id : null,
      cleanName,
      cleanPhone,
      cleanAltPhone,
      (device_model || '').trim(),
      (imei || '').trim(),
      parsedCost,
      closedAtTimestamp,
      closedAtTimestamp,
      closedAtTimestamp,
      actor,
      enquiryId,
    ]
  );
  await recordSyncMutation(db, 'enquiries', existingEnquiry?.sync_id, 'upsert');
  emitLocalMutation();

  return {
    customer: await getCustomerById(customer.id),
    device,
    repair: repairRecord,
    closedEnquiryId: enquiryId,
  };
}

export const convertInquiryToRepair = convertEnquiryToRepair;

// -------------------------------------------------------------
// IMEI & Device Lookup Engine
// -------------------------------------------------------------

export async function getDeviceHistoryByIMEI(imei) {
  if (!imei || !imei.trim()) return [];
  const db = await getDatabase();
  const clean = imei.trim();

  const repairHistory = await db.getAllAsync(
    `SELECT r.*, c.name as customer_name, c.phone as customer_phone, 'repair' as record_type
     FROM repairs r
     JOIN customers c ON r.customer_id = c.id
     WHERE r.imei = ?
     ORDER BY r.id DESC`,
    [clean]
  );

  const enquiryHistory = await db.getAllAsync(
    `SELECT e.*, e.customer_name, e.customer_phone, 'enquiry' as record_type
     FROM enquiries e
     WHERE e.imei = ?
     ORDER BY e.id DESC`,
    [clean]
  );

  return [...(repairHistory || []), ...(enquiryHistory || [])];
}

export async function lookupIMEI(rawImei) {
  const clean = rawImei ? rawImei.trim() : '';
  if (!clean) return { type: 'empty' };

  // 1. Check Shop Inventory
  const inventoryItem = await getItemByIMEI(clean);
  if (inventoryItem) {
    return { type: 'inventory', item: inventoryItem };
  }

  // 2. Check Customer / Repair / Enquiry Devices
  const device = await getDeviceByIMEI(clean);
  const history = await getDeviceHistoryByIMEI(clean);
  if (device || history.length > 0) {
    let customer = null;
    if (device?.customer_id) {
      customer = await getCustomerById(device.customer_id);
    } else if (history[0]?.customer_id) {
      customer = await getCustomerById(history[0].customer_id);
    }
    return { type: 'customer', customer, device, history };
  }

  // 3. Brand New Device
  return { type: 'new', imei: clean };
}

// -------------------------------------------------------------
// Daily Operations & Next Actions Engine
// -------------------------------------------------------------

export async function getDeliveriesDueToday() {
  const db = await getDatabase();
  return await db.getAllAsync(
    `SELECT r.*, c.name as name, c.phone as phone, c.name as customer_name, c.phone as customer_phone
     FROM repairs r
     JOIN customers c ON r.customer_id = c.id
     WHERE (r.status IS NULL OR r.status != 'Delivered')
       AND (
         r.delivery_date = date('now', 'localtime')
         OR r.status = 'Ready for Delivery'
         OR (r.delivery_date IS NULL AND date(r.created_at) = date('now', 'localtime'))
       )
     ORDER BY
       CASE WHEN r.status = 'Ready for Delivery' THEN 0 ELSE 1 END,
       r.id DESC`
  );
}

export async function getNextActionSuggestions() {
  const db = await getDatabase();

  // 1. Pending Enquiries needing follow-up (created in last 7 days, excluding closed/converted)
  const pendingInquiries = await db.getAllAsync(
    `SELECT *,
            COALESCE(NULLIF(customer_name, ''), 'Walk-in Enquiry') AS name,
            customer_phone AS phone
     FROM enquiries
     WHERE status NOT IN ('converted', 'Converted', 'closed', 'Closed')
       AND (closed_at IS NULL OR closed_at = '')
       AND created_at >= date('now', '-7 days')
     ORDER BY id DESC LIMIT 5`
  );

  // 2. Critical Low Stock items (quantity <= 3)
  const criticalStock = await db.getAllAsync(
    `SELECT * FROM items
     WHERE quantity <= 3
     ORDER BY quantity ASC, id DESC LIMIT 5`
  );

  // 3. Overdue Repairs (promised date past, not delivered)
  const overdueRepairs = await db.getAllAsync(
    `SELECT r.*, c.name as name, c.phone as phone, c.name as customer_name, c.phone as customer_phone
     FROM repairs r
     JOIN customers c ON r.customer_id = c.id
     WHERE r.delivery_date < date('now', 'localtime')
       AND r.delivery_date != ''
       AND (r.status IS NULL OR r.status != 'Delivered')
     ORDER BY r.delivery_date ASC LIMIT 5`
  );

  return {
    pendingInquiries: pendingInquiries || [],
    criticalStock: criticalStock || [],
    overdueRepairs: overdueRepairs || [],
  };
}

export async function getHomeDashboardStats() {
  const db = await getDatabase();

  const dueToday = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM repairs
     WHERE (status IS NULL OR status != 'Delivered')
       AND (
         delivery_date = date('now', 'localtime')
         OR status = 'Ready for Delivery'
         OR (delivery_date IS NULL AND date(created_at) = date('now', 'localtime'))
       )`
  );

  const inProgressRepairs = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM repairs
     WHERE (status IS NULL OR status = 'In Progress')`
  );

  const lowStock = await db.getAllAsync(
    'SELECT COUNT(*) as count FROM items WHERE quantity < COALESCE(NULLIF(min_stock, 0), 10)'
  );

  return {
    dueToday: dueToday[0]?.count || 0,
    inProgress: inProgressRepairs[0]?.count || 0,
    lowStock: lowStock[0]?.count || 0,
  };
}

function buildTokenWhere(columns, parsed) {
  const { tokens, digitsOnly, tokenId } = parsed;
  const clauses = [];
  const params = [];

  if (tokenId !== null && columns.includes('id_col')) {
    // Handled explicitly by caller if needed
  }

  const textCols = columns.filter((c) => c !== 'id_col');
  if (tokens.length > 0 && textCols.length > 0) {
    // Filter broadly in SQL using the first non-empty token; exact multi-token ANDing is done in scoreAndRankResults
    const anchor = `%${tokens[0]}%`;
    clauses.push(`(${textCols.map((col) => `COALESCE(${col}, '') LIKE ?`).join(' OR ')})`);
    textCols.forEach(() => params.push(anchor));
  }

  if (digitsOnly.length >= 3 && textCols.length > 0) {
    const digitLike = `%${digitsOnly.slice(-Math.min(digitsOnly.length, 10))}%`;
    clauses.push(`(${textCols.map((col) => `REPLACE(REPLACE(REPLACE(COALESCE(${col}, ''), ' ', ''), '-', ''), '+', '') LIKE ?`).join(' OR ')})`);
    textCols.forEach(() => params.push(digitLike));
  }

  if (clauses.length === 0) {
    return { whereSql: '1=1', params: [] };
  }
  return { whereSql: `(${clauses.join(' OR ')})`, params };
}

export async function universalSearch(rawQuery, { scope = 'all', limitPerTable = 60 } = {}) {
  const parsed = parseSearchQuery(rawQuery);
  const emptyCounts = { all: 0, repairs: 0, enquiries: 0, customers: 0, items: 0, devices: 0, sales: 0 };
  const emptyGrouped = { repairs: [], enquiries: [], customers: [], items: [], devices: [], sales: [] };

  if (!parsed.raw) {
    return {
      query: '',
      effectiveScope: scope || 'all',
      parsed,
      counts: emptyCounts,
      results: [],
      grouped: emptyGrouped,
    };
  }

  const db = await getDatabase();
  const effectiveScope = parsed.inferredScope || scope || 'all';

  const repairFilter = buildTokenWhere(
    ['r.device_model', 'r.imei', 'r.issue', 'r.status', 'r.notes', 'r.alt_phone', 'c.name', 'c.phone'],
    parsed
  );
  const repairSql =
    parsed.tokenId !== null
      ? `SELECT r.*, c.name as customer_name, c.phone as customer_phone
         FROM repairs r LEFT JOIN customers c ON r.customer_id = c.id
         WHERE r.id = ? LIMIT ?`
      : parsed.statusIntent === 'open_repairs' || parsed.statusIntent === 'ready_repairs'
      ? `SELECT r.*, c.name as customer_name, c.phone as customer_phone
         FROM repairs r LEFT JOIN customers c ON r.customer_id = c.id
         WHERE COALESCE(r.status, 'In Progress') NOT IN ('Delivered', 'Cancelled')
         ORDER BY r.id DESC LIMIT ?`
      : `SELECT r.*, c.name as customer_name, c.phone as customer_phone
         FROM repairs r LEFT JOIN customers c ON r.customer_id = c.id
         WHERE ${repairFilter.whereSql}
         ORDER BY r.id DESC LIMIT ?`;
  const repairParams =
    parsed.tokenId !== null
      ? [parsed.tokenId, limitPerTable]
      : parsed.statusIntent === 'open_repairs' || parsed.statusIntent === 'ready_repairs'
      ? [limitPerTable]
      : [...repairFilter.params, limitPerTable];

  const enquiryFilter = buildTokenWhere(
    ['customer_name', 'customer_phone', 'alt_phone', 'device_model', 'imei', 'notes', 'status'],
    parsed
  );
  const enquirySql =
    parsed.statusIntent === 'open_enquiries'
      ? `SELECT * FROM enquiries WHERE COALESCE(status, 'Open') = 'Open' AND closed_at IS NULL ORDER BY id DESC LIMIT ?`
      : `SELECT * FROM enquiries WHERE ${enquiryFilter.whereSql} ORDER BY id DESC LIMIT ?`;
  const enquiryParams =
    parsed.statusIntent === 'open_enquiries'
      ? [limitPerTable]
      : [...enquiryFilter.params, limitPerTable];

  const customerFilter = buildTokenWhere(['name', 'phone', 'alt_phone', 'email', 'address', 'notes'], parsed);
  const itemFilter = buildTokenWhere(['name', 'brand', 'model', 'category', 'part_type', 'imei', 'notes'], parsed);
  const itemSql =
    parsed.statusIntent === 'low_stock'
      ? `SELECT * FROM items WHERE quantity > 0 AND quantity < COALESCE(NULLIF(min_stock, 0), 10) ORDER BY quantity ASC, id DESC LIMIT ?`
      : parsed.statusIntent === 'out_of_stock'
      ? `SELECT * FROM items WHERE COALESCE(quantity, 0) = 0 ORDER BY id DESC LIMIT ?`
      : `SELECT * FROM items WHERE ${itemFilter.whereSql} ORDER BY id DESC LIMIT ?`;
  const itemParams =
    parsed.statusIntent === 'low_stock' || parsed.statusIntent === 'out_of_stock'
      ? [limitPerTable]
      : [...itemFilter.params, limitPerTable];

  const deviceFilter = buildTokenWhere(
    ['d.imei', 'd.brand', 'd.model', 'd.device_type', 'd.serial_number', 'd.notes', 'c.name', 'c.phone'],
    parsed
  );
  const saleFilter = buildTokenWhere(
    ['item_name', 'category', 'customer_name', 'customer_phone', 'payment_mode', 'notes'],
    parsed
  );

  const [repairs, enquiries, customers, items, devices, sales] = await Promise.all([
    db.getAllAsync(repairSql, repairParams),
    db.getAllAsync(enquirySql, enquiryParams),
    db.getAllAsync(
      `SELECT * FROM customers WHERE ${customerFilter.whereSql} ORDER BY id DESC LIMIT ?`,
      [...customerFilter.params, limitPerTable]
    ),
    db.getAllAsync(itemSql, itemParams),
    db.getAllAsync(
      `SELECT d.*, c.name as customer_name, c.phone as customer_phone
       FROM devices d LEFT JOIN customers c ON d.customer_id = c.id
       WHERE ${deviceFilter.whereSql}
       ORDER BY d.id DESC LIMIT ?`,
      [...deviceFilter.params, limitPerTable]
    ),
    db.getAllAsync(
      `SELECT * FROM sales WHERE ${saleFilter.whereSql} ORDER BY id DESC LIMIT ?`,
      [...saleFilter.params, limitPerTable]
    ),
  ]);

  const rankedAll = scoreAndRankResults(
    { repairs, enquiries, customers, items, devices, sales },
    parsed
  );

  const grouped = { repairs: [], enquiries: [], customers: [], items: [], devices: [], sales: [] };
  for (const entry of rankedAll) {
    if (grouped[entry.entityType]) {
      grouped[entry.entityType].push(entry);
    }
  }

  const counts = {
    all: rankedAll.length,
    repairs: grouped.repairs.length,
    enquiries: grouped.enquiries.length,
    customers: grouped.customers.length,
    items: grouped.items.length,
    devices: grouped.devices.length,
    sales: grouped.sales.length,
  };

  const results =
    effectiveScope === 'all' ? rankedAll : grouped[effectiveScope] || rankedAll;

  return {
    query: parsed.raw,
    effectiveScope,
    parsed,
    counts,
    results,
    grouped,
  };
}

export function validateEntryIdentifier({ phone, imei }) {
  const cleanPhoneDigits = String(phone || '').replace(/[^0-9]/g, '');
  const cleanImeiDigits = String(imei || '').replace(/[^0-9]/g, '');

  const hasValidPhone = cleanPhoneDigits.length >= 10;
  const hasValidImei = cleanImeiDigits.length >= 14;

  if (!hasValidPhone && !hasValidImei) {
    return {
      valid: false,
      error: 'Please enter a valid 10-digit Mobile Number or 15-digit IMEI Number. At least one of Phone Number or IMEI Number is required.',
      hasPhone: false,
      hasImei: false,
    };
  }

  const identifierType = (hasValidPhone && hasValidImei) ? 'both' : hasValidPhone ? 'phone' : 'imei';

  return {
    valid: true,
    hasPhone: hasValidPhone,
    hasImei: hasValidImei,
    identifierType,
    phone: cleanPhoneDigits,
    imei: cleanImeiDigits,
  };
}

export const ACTION_TYPES = [
  { id: 'Enquiry', label: 'Enquiry' },
  { id: 'Repair', label: 'Repair' },
  { id: 'Purchase', label: 'Purchase' },
];

export const PURPOSE_OPTIONS = [
  'Enquiry',
  'Repair',
  'Purchase',
];


// -------------------------------------------------------------
// Multi-User Sync & Audit Helpers
// -------------------------------------------------------------

export const SYNC_TABLES_ORDER = [
  'items',
  'customers',
  'devices',
  'enquiries',
  'repairs',
  'sales',
  'inventory_movements',
  'customer_payments',
  'repair_parts',
  'item_units',
];

export async function getSyncMeta(key) {
  const db = await getDatabase();
  const row = await db.getFirstAsync('SELECT value FROM sync_meta WHERE key = ?', [key]);
  return row ? row.value : null;
}

export async function setSyncMeta(key, value) {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value == null ? null : String(value)]
  );
}

export async function getPendingSyncOutbox() {
  const db = await getDatabase();
  return await db.getAllAsync(
    'SELECT id, table_name, sync_id, operation, created_at FROM sync_outbox ORDER BY id ASC'
  );
}

export async function markSyncOutboxDone(ids = []) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const db = await getDatabase();
  const placeholders = ids.map(() => '?').join(', ');
  await db.runAsync(`DELETE FROM sync_outbox WHERE id IN (${placeholders})`, ids);
}

async function resolveSyncIdByLocalId(db, tableName, localId) {
  if (!localId) return null;
  const row = await db.getFirstAsync(`SELECT sync_id FROM ${tableName} WHERE id = ?`, [localId]);
  return row?.sync_id || null;
}

async function resolveLocalIdBySyncId(db, tableName, syncId) {
  if (!syncId) return null;
  const row = await db.getFirstAsync(`SELECT id FROM ${tableName} WHERE sync_id = ?`, [syncId]);
  return row?.id || null;
}

async function enrichRecordForSync(db, tableName, row) {
  if (!row) return null;
  const enriched = { ...row };
  if (tableName === 'devices') {
    enriched.customer_sync_id = await resolveSyncIdByLocalId(db, 'customers', row.customer_id);
  } else if (tableName === 'enquiries') {
    enriched.customer_sync_id = await resolveSyncIdByLocalId(db, 'customers', row.customer_id);
    enriched.device_sync_id = await resolveSyncIdByLocalId(db, 'devices', row.device_id);
  } else if (tableName === 'repairs') {
    enriched.customer_sync_id = await resolveSyncIdByLocalId(db, 'customers', row.customer_id);
    enriched.device_sync_id = await resolveSyncIdByLocalId(db, 'devices', row.device_id);
    enriched.enquiry_sync_id = await resolveSyncIdByLocalId(db, 'enquiries', row.enquiry_id);
  } else if (tableName === 'sales') {
    enriched.item_sync_id = await resolveSyncIdByLocalId(db, 'items', row.item_id);
    enriched.customer_sync_id = await resolveSyncIdByLocalId(db, 'customers', row.customer_id);
    enriched.enquiry_sync_id = await resolveSyncIdByLocalId(db, 'enquiries', row.enquiry_id);
  } else if (tableName === 'inventory_movements') {
    enriched.item_sync_id = await resolveSyncIdByLocalId(db, 'items', row.item_id);
  } else if (tableName === 'customer_payments') {
    enriched.customer_sync_id = await resolveSyncIdByLocalId(db, 'customers', row.customer_id);
    enriched.repair_sync_id = await resolveSyncIdByLocalId(db, 'repairs', row.repair_id);
    enriched.sale_sync_id = await resolveSyncIdByLocalId(db, 'sales', row.sale_id);
  } else if (tableName === 'repair_parts') {
    enriched.repair_sync_id = await resolveSyncIdByLocalId(db, 'repairs', row.repair_id);
    enriched.item_sync_id = await resolveSyncIdByLocalId(db, 'items', row.item_id);
  } else if (tableName === 'item_units') {
    enriched.item_sync_id = await resolveSyncIdByLocalId(db, 'items', row.item_id);
    enriched.sale_sync_id = await resolveSyncIdByLocalId(db, 'sales', row.sale_id);
  }
  return enriched;
}

export async function getRecordForSync(tableName, syncId) {
  if (!SYNC_TABLES_ORDER.includes(tableName) || !syncId) return null;
  const db = await getDatabase();
  const row = await db.getFirstAsync(`SELECT * FROM ${tableName} WHERE sync_id = ?`, [syncId]);
  return enrichRecordForSync(db, tableName, row);
}

export async function getAllLocalRecordsForSync(tableName) {
  if (!SYNC_TABLES_ORDER.includes(tableName)) return [];
  const db = await getDatabase();
  const rows = await db.getAllAsync(`SELECT * FROM ${tableName} ORDER BY id ASC`);
  const results = [];
  for (const row of rows) {
    results.push(await enrichRecordForSync(db, tableName, row));
  }
  return results;
}

export async function clearShopLocalData() {
  const db = await getDatabase();
  syncWriteDepth += 1;
  try {
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM sync_outbox;');
      await db.runAsync('DELETE FROM item_units;');
      await db.runAsync('DELETE FROM repair_parts;');
      await db.runAsync('DELETE FROM customer_payments;');
      await db.runAsync('DELETE FROM inventory_movements;');
      await db.runAsync('DELETE FROM sales;');
      await db.runAsync('DELETE FROM repairs;');
      await db.runAsync('DELETE FROM enquiries;');
      await db.runAsync('DELETE FROM devices;');
      await db.runAsync('DELETE FROM customers;');
      await db.runAsync('DELETE FROM items;');
    });
  } finally {
    syncWriteDepth = Math.max(0, syncWriteDepth - 1);
  }
}

async function applyRemoteRow(db, tableName, doc) {
  const syncId = doc?.sync_id;
  if (!syncId) return;

  if (doc.deleted === true) {
    await db.runAsync(`DELETE FROM ${tableName} WHERE sync_id = ?`, [syncId]);
    return;
  }

  const existing = await db.getFirstAsync(
    `SELECT id, updated_on FROM ${tableName} WHERE sync_id = ?`,
    [syncId]
  );

  // Skip if local copy is strictly newer than incoming remote snapshot
  if (
    existing?.updated_on &&
    doc.updated_on &&
    existing.updated_on > doc.updated_on
  ) {
    return;
  }

  const now = new Date().toISOString();
  const createdOn = doc.created_on || doc.created_at || doc.added_on || now;
  const createdBy = doc.created_by || 'remote';
  const updatedOn = doc.updated_on || doc.updated_at || createdOn;
  const updatedBy = doc.updated_by || createdBy;

  if (tableName === 'items') {
    if (existing) {
      await db.runAsync(
        `UPDATE items SET
          category = ?, name = ?, brand = ?, model = ?, part_type = ?,
          quantity = ?, cost_price = ?, selling_price = ?, added_on = ?, notes = ?, imei = ?,
          min_stock = ?, supplier_name = ?, supplier_phone = ?,
          created_on = ?, created_by = ?, updated_on = ?, updated_by = ?
         WHERE sync_id = ?`,
        [
          doc.category ?? null,
          doc.name ?? 'Item',
          doc.brand ?? '',
          doc.model ?? '',
          doc.part_type ?? '',
          doc.quantity ?? 0,
          doc.cost_price ?? 0,
          doc.selling_price ?? 0,
          doc.added_on ?? createdOn,
          doc.notes ?? '',
          doc.imei ?? '',
          doc.min_stock ?? 10,
          doc.supplier_name ?? '',
          doc.supplier_phone ?? '',
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
          syncId,
        ]
      );
    } else {
      await db.runAsync(
        `INSERT INTO items (
          category, name, brand, model, part_type, quantity, cost_price, selling_price,
          added_on, notes, imei, min_stock, supplier_name, supplier_phone,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          doc.category ?? null,
          doc.name ?? 'Item',
          doc.brand ?? '',
          doc.model ?? '',
          doc.part_type ?? '',
          doc.quantity ?? 0,
          doc.cost_price ?? 0,
          doc.selling_price ?? 0,
          doc.added_on ?? createdOn,
          doc.notes ?? '',
          doc.imei ?? '',
          doc.min_stock ?? 10,
          doc.supplier_name ?? '',
          doc.supplier_phone ?? '',
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'customers') {
    if (existing) {
      await db.runAsync(
        `UPDATE customers SET
          name = ?, phone = ?, alt_phone = ?, email = ?, address = ?, notes = ?,
          created_at = ?, updated_at = ?, created_on = ?, created_by = ?, updated_on = ?, updated_by = ?
         WHERE sync_id = ?`,
        [
          doc.name ?? '',
          doc.phone ?? '',
          doc.alt_phone ?? '',
          doc.email ?? '',
          doc.address ?? '',
          doc.notes ?? '',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
          syncId,
        ]
      );
    } else {
      await db.runAsync(
        `INSERT INTO customers (
          name, phone, alt_phone, email, address, notes, created_at, updated_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          doc.name ?? '',
          doc.phone ?? '',
          doc.alt_phone ?? '',
          doc.email ?? '',
          doc.address ?? '',
          doc.notes ?? '',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'devices') {
    const customerId = await resolveLocalIdBySyncId(db, 'customers', doc.customer_sync_id);
    if (existing) {
      await db.runAsync(
        `UPDATE devices SET
          customer_id = ?, imei = ?, brand = ?, model = ?, device_type = ?, serial_number = ?, notes = ?,
          created_at = ?, updated_at = ?, created_on = ?, created_by = ?, updated_on = ?, updated_by = ?
         WHERE sync_id = ?`,
        [
          customerId,
          doc.imei ?? '',
          doc.brand ?? '',
          doc.model ?? 'Device',
          doc.device_type ?? '',
          doc.serial_number ?? '',
          doc.notes ?? '',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
          syncId,
        ]
      );
    } else {
      await db.runAsync(
        `INSERT INTO devices (
          customer_id, imei, brand, model, device_type, serial_number, notes, created_at, updated_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          customerId,
          doc.imei ?? '',
          doc.brand ?? '',
          doc.model ?? 'Device',
          doc.device_type ?? '',
          doc.serial_number ?? '',
          doc.notes ?? '',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'enquiries') {
    const customerId = await resolveLocalIdBySyncId(db, 'customers', doc.customer_sync_id);
    const deviceId = await resolveLocalIdBySyncId(db, 'devices', doc.device_sync_id);
    if (existing) {
      await db.runAsync(
        `UPDATE enquiries SET
          customer_id = ?, device_id = ?, customer_name = ?, customer_phone = ?, alt_phone = ?,
          device_model = ?, imei = ?, notes = ?, status = ?, estimated_cost = ?, closed_at = ?,
          follow_up_date = ?, closed_reason = ?,
          created_at = ?, updated_at = ?, created_on = ?, created_by = ?, updated_on = ?, updated_by = ?
         WHERE sync_id = ?`,
        [
          customerId,
          deviceId,
          doc.customer_name ?? '',
          doc.customer_phone ?? '',
          doc.alt_phone ?? '',
          doc.device_model ?? '',
          doc.imei ?? '',
          doc.notes ?? '',
          doc.status ?? 'Open',
          doc.estimated_cost ?? 0,
          doc.closed_at ?? null,
          doc.follow_up_date ?? '',
          doc.closed_reason ?? '',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
          syncId,
        ]
      );
    } else {
      await db.runAsync(
        `INSERT INTO enquiries (
          customer_id, device_id, customer_name, customer_phone, alt_phone,
          device_model, imei, notes, status, estimated_cost, closed_at, follow_up_date, closed_reason,
          created_at, updated_at, sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          customerId,
          deviceId,
          doc.customer_name ?? '',
          doc.customer_phone ?? '',
          doc.alt_phone ?? '',
          doc.device_model ?? '',
          doc.imei ?? '',
          doc.notes ?? '',
          doc.status ?? 'Open',
          doc.estimated_cost ?? 0,
          doc.closed_at ?? null,
          doc.follow_up_date ?? '',
          doc.closed_reason ?? '',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'repairs') {
    const customerId = await resolveLocalIdBySyncId(db, 'customers', doc.customer_sync_id);
    if (!customerId) return; // Wait until parent customer is synced
    const deviceId = await resolveLocalIdBySyncId(db, 'devices', doc.device_sync_id);
    const enquiryId = await resolveLocalIdBySyncId(db, 'enquiries', doc.enquiry_sync_id);
    if (existing) {
      await db.runAsync(
        `UPDATE repairs SET
          customer_id = ?, device_id = ?, enquiry_id = ?, device_model = ?, imei = ?, issue = ?,
          status = ?, delivery_date = ?, estimated_cost = ?, advance_paid = ?, notes = ?,
          passcode = ?, passcode_disabled = ?, sim_returned = ?, sd_returned = ?, alt_phone = ?,
          assigned_to = ?, intake_checklist = ?, warranty_days = ?, payment_mode = ?,
          created_at = ?, updated_at = ?, created_on = ?, created_by = ?, updated_on = ?, updated_by = ?
         WHERE sync_id = ?`,
        [
          customerId,
          deviceId,
          enquiryId,
          doc.device_model ?? '',
          doc.imei ?? '',
          doc.issue ?? '',
          doc.status ?? 'In Progress',
          doc.delivery_date ?? '',
          doc.estimated_cost ?? 0,
          doc.advance_paid ?? 0,
          doc.notes ?? '',
          doc.passcode ?? '',
          doc.passcode_disabled ?? 0,
          doc.sim_returned !== undefined && doc.sim_returned !== null ? doc.sim_returned : 1,
          doc.sd_returned ?? 0,
          doc.alt_phone ?? '',
          doc.assigned_to ?? '',
          doc.intake_checklist ?? '',
          doc.warranty_days ?? 0,
          doc.payment_mode ?? 'Cash',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
          syncId,
        ]
      );
    } else {
      await db.runAsync(
        `INSERT INTO repairs (
          customer_id, device_id, enquiry_id, device_model, imei, issue, status, delivery_date,
          estimated_cost, advance_paid, notes, passcode, passcode_disabled, sim_returned, sd_returned, alt_phone,
          assigned_to, intake_checklist, warranty_days, payment_mode,
          created_at, updated_at, sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          customerId,
          deviceId,
          enquiryId,
          doc.device_model ?? '',
          doc.imei ?? '',
          doc.issue ?? '',
          doc.status ?? 'In Progress',
          doc.delivery_date ?? '',
          doc.estimated_cost ?? 0,
          doc.advance_paid ?? 0,
          doc.notes ?? '',
          doc.passcode ?? '',
          doc.passcode_disabled ?? 0,
          doc.sim_returned !== undefined && doc.sim_returned !== null ? doc.sim_returned : 1,
          doc.sd_returned ?? 0,
          doc.alt_phone ?? '',
          doc.assigned_to ?? '',
          doc.intake_checklist ?? '',
          doc.warranty_days ?? 0,
          doc.payment_mode ?? 'Cash',
          doc.created_at ?? createdOn,
          doc.updated_at ?? updatedOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'sales') {
    const itemId = await resolveLocalIdBySyncId(db, 'items', doc.item_sync_id);
    const customerId = await resolveLocalIdBySyncId(db, 'customers', doc.customer_sync_id);
    const enquiryId = await resolveLocalIdBySyncId(db, 'enquiries', doc.enquiry_sync_id);
    if (existing) {
      await db.runAsync(
        `UPDATE sales SET
          status = ?, returned_at = ?, notes = ?, bill_id = ?,
          updated_on = ?, updated_by = ?
         WHERE sync_id = ?`,
        [
          doc.status ?? 'Completed',
          doc.returned_at ?? null,
          doc.notes ?? '',
          doc.bill_id ?? '',
          updatedOn,
          updatedBy,
          syncId,
        ]
      );
    } else {
      await db.runAsync(
        `INSERT INTO sales (
          item_id, customer_id, enquiry_id, item_name, category, quantity, cost_price, sold_price,
          payment_mode, customer_name, customer_phone, notes, bill_id, status, returned_at, created_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          customerId,
          enquiryId,
          doc.item_name ?? 'Item',
          doc.category ?? null,
          doc.quantity ?? 1,
          doc.cost_price ?? 0,
          doc.sold_price ?? 0,
          doc.payment_mode ?? 'Cash',
          doc.customer_name ?? '',
          doc.customer_phone ?? '',
          doc.notes ?? '',
          doc.bill_id ?? '',
          doc.status ?? 'Completed',
          doc.returned_at ?? null,
          doc.created_at ?? createdOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'inventory_movements') {
    const itemId = await resolveLocalIdBySyncId(db, 'items', doc.item_sync_id);
    if (!existing) {
      await db.runAsync(
        `INSERT INTO inventory_movements (
          item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
          source_type, source_id, created_at, sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          doc.item_name ?? 'Item',
          doc.movement_type ?? 'adjustment',
          doc.quantity_delta ?? 0,
          doc.quantity_before ?? null,
          doc.quantity_after ?? null,
          doc.source_type ?? null,
          doc.source_id ?? null,
          doc.created_at ?? createdOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'customer_payments') {
    const customerId = await resolveLocalIdBySyncId(db, 'customers', doc.customer_sync_id);
    if (!customerId) return;
    const repairId = await resolveLocalIdBySyncId(db, 'repairs', doc.repair_sync_id);
    const saleId = await resolveLocalIdBySyncId(db, 'sales', doc.sale_sync_id);
    if (!existing) {
      await db.runAsync(
        `INSERT INTO customer_payments (
          customer_id, repair_id, sale_id, amount, payment_mode, notes, created_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          customerId,
          repairId,
          saleId,
          doc.amount ?? 0,
          doc.payment_mode ?? 'Cash',
          doc.notes ?? '',
          doc.created_at ?? createdOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'repair_parts') {
    const repairId = await resolveLocalIdBySyncId(db, 'repairs', doc.repair_sync_id);
    if (!repairId) return;
    const itemId = await resolveLocalIdBySyncId(db, 'items', doc.item_sync_id);
    if (!existing) {
      await db.runAsync(
        `INSERT INTO repair_parts (
          repair_id, item_id, item_name, quantity, unit_cost, unit_price, created_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          repairId,
          itemId,
          doc.item_name ?? 'Part',
          doc.quantity ?? 1,
          doc.unit_cost ?? 0,
          doc.unit_price ?? 0,
          doc.created_at ?? createdOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
    return;
  }

  if (tableName === 'item_units') {
    const itemId = await resolveLocalIdBySyncId(db, 'items', doc.item_sync_id);
    if (!itemId) return;
    const saleId = await resolveLocalIdBySyncId(db, 'sales', doc.sale_sync_id);
    if (existing) {
      await db.runAsync(
        `UPDATE item_units SET status = ?, sale_id = ?, updated_on = ?, updated_by = ? WHERE sync_id = ?`,
        [doc.status ?? 'in_stock', saleId, updatedOn, updatedBy, syncId]
      );
    } else {
      await db.runAsync(
        `INSERT INTO item_units (
          item_id, imei, status, purchase_source, sale_id, created_at,
          sync_id, created_on, created_by, updated_on, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          doc.imei ?? '',
          doc.status ?? 'in_stock',
          doc.purchase_source ?? '',
          saleId,
          doc.created_at ?? createdOn,
          syncId,
          createdOn,
          createdBy,
          updatedOn,
          updatedBy,
        ]
      );
    }
  }
}

export async function applyRemoteSyncBatch(changesByTable = {}) {
  const db = await getDatabase();
  let appliedCount = 0;
  syncWriteDepth += 1;
  try {
    await db.withTransactionAsync(async () => {
      for (const tableName of SYNC_TABLES_ORDER) {
        const docs = changesByTable[tableName];
        if (!Array.isArray(docs) || docs.length === 0) continue;
        for (const doc of docs) {
          await applyRemoteRow(db, tableName, doc);
          appliedCount += 1;
        }
      }
    });
  } finally {
    syncWriteDepth = Math.max(0, syncWriteDepth - 1);
  }
  return appliedCount;
}
