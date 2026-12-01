// database/Helper.js
import * as SQLite from 'expo-sqlite';

import { isUnconvertedEnquiry } from '../utils/enquiries';

let cachedDb = null;
let dbInitPromise = null;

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
      imei TEXT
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
      updated_at TEXT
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
      updated_at TEXT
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
      updated_at TEXT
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
      updated_at TEXT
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
      created_at TEXT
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
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_movements_item_created
      ON inventory_movements(item_id, created_at DESC, id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movements_source
      ON inventory_movements(source_type, source_id)
      WHERE source_type IS NOT NULL AND source_id IS NOT NULL;
  `);

      // Migrate v1 -> v2 cleanly if legacy 'purpose' column exists on customers
      let hasLegacyCols = false;
      try {
        await db.execAsync('SELECT purpose FROM customers LIMIT 0;');
        hasLegacyCols = true;
      } catch (e) {
        hasLegacyCols = false;
      }
      if (hasLegacyCols) {
        try {
          await db.withTransactionAsync(async () => {
            await db.execAsync(`
              CREATE TABLE IF NOT EXISTS customers_v2 (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                phone TEXT NOT NULL,
                alt_phone TEXT,
                email TEXT,
                address TEXT,
                notes TEXT,
                created_at TEXT,
                updated_at TEXT
              );
              INSERT INTO customers_v2 (id, name, phone, alt_phone, email, address, notes, created_at, updated_at)
              SELECT id, name, phone, alt_phone, email, address, notes, created_at, created_at
              FROM customers
              WHERE (purpose IS NULL OR (purpose NOT LIKE '%Inquiry%' AND purpose NOT LIKE '%Enquiry%'));
              DROP TABLE customers;
              ALTER TABLE customers_v2 RENAME TO customers;
              CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
            `);
          });
        } catch (e) {
          // Ignore in mocked/fresh environments
        }
      }

      // Ensure v2 columns exist on pre-existing repairs/sales tables if upgrading
      for (const stmt of [
        'ALTER TABLE repairs ADD COLUMN device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL;',
        'ALTER TABLE repairs ADD COLUMN enquiry_id INTEGER REFERENCES enquiries(id) ON DELETE SET NULL;',
        'ALTER TABLE sales ADD COLUMN enquiry_id INTEGER REFERENCES enquiries(id) ON DELETE SET NULL;',
        'ALTER TABLE sales ADD COLUMN notes TEXT;',
        'ALTER TABLE enquiries DROP COLUMN enquiry_type;',
      ]) {
        try {
          await db.execAsync(stmt);
        } catch (e) {
          // Column already exists
        }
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
  await db.runAsync(
    `INSERT INTO inventory_movements (
      item_id, item_name, movement_type, quantity_delta, quantity_before, quantity_after,
      source_type, source_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    ]
  );
}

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
  const added_on = new Date().toISOString();

  const db = await getDatabase();
  let itemId;
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      `INSERT INTO items (
        category, name, brand, model, part_type,
        quantity, cost_price, selling_price,
        added_on, notes, imei
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      ]
    );
    itemId = result.lastInsertRowId;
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

  return { id: itemId, ...form, added_on };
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

  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync(
      'SELECT id, name, quantity FROM items WHERE id = ?',
      [id]
    );
    await db.runAsync(
      `UPDATE items SET
        category = ?, name = ?, brand = ?, model = ?, part_type = ?,
        quantity = ?, cost_price = ?, selling_price = ?, notes = ?, imei = ?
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
        id,
      ]
    );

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

  return { id, ...form };
}

export async function deleteItem(id) {
  if (!id) throw new Error('Item ID is required');
  const db = await getDatabase();
  return await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync(
      'SELECT id, name, quantity FROM items WHERE id = ?',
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
    }
    return await db.runAsync('DELETE FROM items WHERE id = ?', [id]);
  });
}

export async function adjustItemQuantity(id, delta) {
  if (!id) throw new Error('Item ID is required');
  const parsedDelta = parseInt(delta, 10);
  if (isNaN(parsedDelta) || parsedDelta === 0) {
    throw new Error('Valid non-zero delta is required');
  }

  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const item = await db.getFirstAsync(
      'SELECT id, name, quantity FROM items WHERE id = ?',
      [id]
    );
    if (!item) throw new Error('Item not found');

    const quantityBefore = Number(item.quantity) || 0;
    const quantityAfter = Math.max(0, quantityBefore + parsedDelta);
    await db.runAsync(
      `UPDATE items SET quantity = MAX(0, quantity + ?) WHERE id = ?`,
      [parsedDelta, id]
    );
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
  const lowStock = await db.getAllAsync('SELECT COUNT(*) as count FROM items WHERE quantity < 10');
  const recent = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM items WHERE added_on >= date('now', '-7 days')`
  );

  return {
    total: total[0]?.count || 0,
    lowStock: lowStock[0]?.count || 0,
    recent: recent[0]?.count || 0,
  };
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
        const custRes = await db.runAsync(
          'INSERT INTO customers (name, phone, created_at, updated_at) VALUES (?, ?, ?, ?)',
          [cleanName, cleanPhone, created_at, created_at]
        );
        resolvedCustomerId = custRes.lastInsertRowId;
      }
    }

    let currentItem = null;
    if (item_id) {
      currentItem = await db.getFirstAsync(
        'SELECT id, name, quantity FROM items WHERE id = ?',
        [item_id]
      );
      if (!currentItem) throw new Error('Item not found');
      if (parsedQty > Number(currentItem.quantity)) {
        throw new Error(`Insufficient stock: only ${currentItem.quantity} unit(s) available.`);
      }
    }

    const result = await db.runAsync(
      `INSERT INTO sales (
        item_id, customer_id, enquiry_id, item_name, category, quantity, cost_price, sold_price,
        payment_mode, customer_name, customer_phone, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      ]
    );
    saleId = result.lastInsertRowId;

    if (currentItem) {
      const quantityBefore = Number(currentItem.quantity);
      const quantityAfter = quantityBefore - parsedQty;
      await db.runAsync(
        `UPDATE items SET quantity = quantity - ? WHERE id = ?`,
        [parsedQty, item_id]
      );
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
             updated_at = ?
         WHERE id = ?`,
        [resolvedCustomerId, cleanName, cleanPhone, created_at, created_at, resolvedEnquiryId]
      );
      if (!conversion.changes) {
        throw new Error('Failed to convert enquiry after recording purchase');
      }
    }
  });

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

  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const item = await db.getFirstAsync(
      'SELECT id, name, quantity FROM items WHERE id = ?',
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
        `UPDATE items SET quantity = quantity + ?, cost_price = ? WHERE id = ?`,
        [parsedQty, parseFloat(newCostPrice), itemId]
      );
    } else {
      await db.runAsync(
        `UPDATE items SET quantity = quantity + ? WHERE id = ?`,
        [parsedQty, itemId]
      );
    }
    await insertInventoryMovement(db, {
      itemId,
      itemName: item.name,
      movementType: 'restock',
      quantityDelta: parsedQty,
      quantityBefore,
      quantityAfter,
      sourceType: 'restock',
    });
  });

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
    totalUnits += q;
    totalCost += q * cost;
    totalRetail += q * sell;
    if (q === 0) {
      outOfStock++;
    } else if (q < 10) {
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


export async function getSalesByCustomerId(customerId) {
  if (!customerId) return [];
  const db = await getDatabase();
  return await db.getAllAsync(
    'SELECT * FROM sales WHERE customer_id = ? ORDER BY id DESC',
    [customerId]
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
      await db.runAsync('UPDATE customers SET name = ?, updated_at = ? WHERE id = ?', [
        cleanName,
        updated_at,
        existing.id,
      ]);
      return { ...existing, name: cleanName, updated_at };
    }
    return existing;
  }

  if (!cleanName) {
    throw new Error('Customer name is required');
  }

  const now = new Date().toISOString();
  const result = await db.runAsync(
    'INSERT INTO customers (name, phone, alt_phone, email, address, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      now,
      now,
    ]
  );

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
  const db = await getDatabase();
  const result = await db.runAsync(
    `INSERT INTO customers (
      name, phone, alt_phone, email, address, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      now,
      now,
    ]
  );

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
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE customers SET
      name = ?,
      phone = ?,
      alt_phone = ?,
      email = ?,
      address = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ?`,
    [
      cleanName,
      cleanPhone,
      (alt_phone || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      updated_at,
      id,
    ]
  );

  return await getCustomerById(id);
}

export async function deleteCustomer(id) {
  if (!id) throw new Error('Customer ID is required');
  const db = await getDatabase();
  await db.runAsync('DELETE FROM customers WHERE id = ?', [id]);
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
        await db.runAsync(
          'UPDATE devices SET customer_id = ?, model = ?, updated_at = ? WHERE id = ?',
          [nextCustomerId, nextModel, now, existing.id]
        );
        return { ...existing, customer_id: nextCustomerId, model: nextModel, updated_at: now };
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
  const result = await db.runAsync(
    `INSERT INTO devices (
      customer_id, imei, brand, model, device_type, serial_number, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    ]
  );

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
  const db = await getDatabase();
  const result = await db.runAsync(
    `INSERT INTO enquiries (
      customer_id, device_id, customer_name, customer_phone, alt_phone,
      device_model, imei, notes, status, estimated_cost,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    ]
  );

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
  } = form;

  const cleanPhone = String(customer_phone || phone || '').trim();
  const cleanName = String(customer_name || name || '').trim() || 'Walk-in Customer';
  const cleanCostStr = String(
    estimated_cost !== undefined && estimated_cost !== null ? estimated_cost : ''
  ).replace(/[^0-9.]/g, '');
  const parsedCost = cleanCostStr && !isNaN(cleanCostStr) ? parseFloat(cleanCostStr) : 0;
  const updated_at = new Date().toISOString();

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
      updated_at = ?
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
      id,
    ]
  );

  return await getEnquiryById(id);
}

export async function closeEnquiry(id) {
  if (!id) throw new Error('Enquiry ID is required');
  const db = await getDatabase();
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE enquiries SET status = 'Closed', closed_at = COALESCE(closed_at, ?), updated_at = ? WHERE id = ?`,
    [now, now, id]
  );
  return await getEnquiryById(id);
}

export async function deleteEnquiry(id) {
  if (!id) throw new Error('Enquiry ID is required');
  const db = await getDatabase();
  await db.runAsync('DELETE FROM enquiries WHERE id = ?', [id]);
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

  const db = await getDatabase();
  const result = await db.runAsync(
    `INSERT INTO repairs (
      customer_id, device_id, enquiry_id, device_model, imei, issue, status, delivery_date,
      estimated_cost, advance_paid, notes, passcode, passcode_disabled, sim_returned, sd_returned, alt_phone, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    ]
  );

  return {
    id: result.lastInsertRowId,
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

  const db = await getDatabase();
  await db.runAsync(
    `UPDATE repairs SET
      device_model = ?, imei = ?, issue = ?, status = ?,
      delivery_date = ?, estimated_cost = ?, advance_paid = ?, notes = ?,
      passcode = ?, passcode_disabled = ?, sim_returned = ?, sd_returned = ?, alt_phone = ?, updated_at = ?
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
      id,
    ]
  );

  return await getRepairById(id);
}

export async function updateRepairStatus(id, newStatus) {
  if (!id) throw new Error('Repair ID is required');
  const db = await getDatabase();
  const updated_at = new Date().toISOString();
  await db.runAsync('UPDATE repairs SET status = ?, updated_at = ? WHERE id = ?', [
    (newStatus || 'In Progress').trim(),
    updated_at,
    id,
  ]);
  return await getRepairById(id);
}

export async function deleteRepair(id) {
  if (!id) throw new Error('Repair ID is required');
  const db = await getDatabase();
  await db.runAsync('DELETE FROM repairs WHERE id = ?', [id]);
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
    const adv = parseFloat(r.advance_paid) || 0;
    totalEstimated += est;
    totalAdvance += adv;
    if (r.status !== 'Delivered') {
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
  const db = await getDatabase();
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
      updated_at = ?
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
      enquiryId,
    ]
  );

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

  const lowStock = await db.getAllAsync('SELECT COUNT(*) as count FROM items WHERE quantity < 10');

  return {
    dueToday: dueToday[0]?.count || 0,
    inProgress: inProgressRepairs[0]?.count || 0,
    lowStock: lowStock[0]?.count || 0,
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
