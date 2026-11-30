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

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL,
      purpose TEXT NOT NULL,
      name TEXT NOT NULL,
      device_model TEXT,
      imei TEXT,
      email TEXT,
      address TEXT,
      notes TEXT,
      created_at TEXT,
      status TEXT DEFAULT 'In Progress',
      delivery_date TEXT,
      estimated_cost REAL DEFAULT 0,
      advance_paid REAL DEFAULT 0,
      closed_at TEXT,
      converted_repair_id INTEGER,
      alt_phone TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

    CREATE TABLE IF NOT EXISTS repairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      device_model TEXT NOT NULL,
      imei TEXT,
      issue TEXT,
      purpose TEXT DEFAULT 'Repair',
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
    CREATE INDEX IF NOT EXISTS idx_repairs_imei ON repairs(imei);
    CREATE INDEX IF NOT EXISTS idx_repairs_status ON repairs(status);
    CREATE INDEX IF NOT EXISTS idx_repairs_delivery_date ON repairs(delivery_date);

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
      item_name TEXT NOT NULL,
      category TEXT,
      quantity INTEGER NOT NULL,
      cost_price REAL DEFAULT 0,
      sold_price REAL NOT NULL,
      payment_mode TEXT DEFAULT 'Cash',
      customer_name TEXT,
      customer_phone TEXT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      created_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sales_item_id ON sales(item_id);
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

  // Migrate: link sales to customer records when available
  try {
    await db.execAsync(
      'ALTER TABLE sales ADD COLUMN customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL;'
    );
  } catch (e) {
    // Column already exists or table was created with customer_id
  }
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_sales_customer_id ON sales(customer_id);');

  // Migrate: ensure 'imei' column exists for customers
  try {
    await db.execAsync('ALTER TABLE customers ADD COLUMN imei TEXT;');
  } catch (e) {
    // Column already exists or table was created with imei column
  }

  // Create customer IMEI index only after column is guaranteed to exist
  try {
    await db.execAsync('CREATE INDEX IF NOT EXISTS idx_customers_imei ON customers(imei);');
  } catch (e) {
    // Suppress index creation error if not supported
  }

  // Migrate: ensure 'status' and 'delivery_date' exist on customers
  try {
    await db.execAsync("ALTER TABLE customers ADD COLUMN status TEXT DEFAULT 'In Progress';");
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE customers ADD COLUMN delivery_date TEXT;');
  } catch (e) {}

  // Migrate: ensure 'estimated_cost' and 'advance_paid' exist on customers
  try {
    await db.execAsync('ALTER TABLE customers ADD COLUMN estimated_cost REAL DEFAULT 0;');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE customers ADD COLUMN advance_paid REAL DEFAULT 0;');
  } catch (e) {}

  // Migrate: ensure 'imei' column exists for items
  try {
    await db.execAsync('ALTER TABLE items ADD COLUMN imei TEXT;');
  } catch (e) {
    // Column already exists or table was created with imei column
  }

  // Create item IMEI index only after column is guaranteed to exist
  try {
    await db.execAsync('CREATE INDEX IF NOT EXISTS idx_items_imei ON items(imei);');
  } catch (e) {}

  // Cleanup: ensure inquiries never reside in repairs table
  try {
    await db.execAsync("DELETE FROM repairs WHERE purpose LIKE '%Inquiry%' OR purpose LIKE '%Enquiry%' OR status = 'Inquiry' OR status = 'Enquiry';");
  } catch (e) {}

  // Migrate: ensure 'closed_at' and 'converted_repair_id' exist on customers
  try {
    await db.execAsync('ALTER TABLE customers ADD COLUMN closed_at TEXT;');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE customers ADD COLUMN converted_repair_id INTEGER;');
  } catch (e) {}

  // Migrate: ensure 'alt_phone' exists on customers
  try {
    await db.execAsync('ALTER TABLE customers ADD COLUMN alt_phone TEXT;');
  } catch (e) {}

  // Migrate: ensure 'alt_phone', 'passcode', 'passcode_disabled', 'sim_returned', 'sd_returned' exist on repairs
  try {
    await db.execAsync('ALTER TABLE repairs ADD COLUMN alt_phone TEXT;');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE repairs ADD COLUMN passcode TEXT;');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE repairs ADD COLUMN passcode_disabled INTEGER DEFAULT 0;');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE repairs ADD COLUMN sim_returned INTEGER DEFAULT 1;');
  } catch (e) {}

  try {
    await db.execAsync('ALTER TABLE repairs ADD COLUMN sd_returned INTEGER DEFAULT 0;');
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
  convert_inquiry_id = null,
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
  let saleId;
  let sourceEnquiry = null;
  const saleCustomerId = convert_inquiry_id || customer_id || null;

  if (
    convert_inquiry_id &&
    customer_id &&
    String(convert_inquiry_id) !== String(customer_id)
  ) {
    throw new Error('Sale customer must match the enquiry being converted');
  }

  await db.withTransactionAsync(async () => {
    if (convert_inquiry_id) {
      sourceEnquiry = await db.getFirstAsync(
        'SELECT * FROM customers WHERE id = ?',
        [convert_inquiry_id]
      );
      if (!sourceEnquiry || !isUnconvertedEnquiry(sourceEnquiry)) {
        throw new Error('Enquiry is no longer available for conversion');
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
        item_id, item_name, category, quantity, cost_price, sold_price,
        payment_mode, customer_name, customer_phone, customer_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item_id || null,
        item_name,
        category,
        parsedQty,
        parseFloat(cost_price) || 0,
        parsedSoldPrice,
        payment_mode,
        customer_name ? customer_name.trim() : '',
        customer_phone ? customer_phone.trim() : '',
        saleCustomerId,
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

    if (convert_inquiry_id) {
      const convertedName =
        String(customer_name || '').trim() || sourceEnquiry.name || 'Walk-in Customer';
      const convertedPhone =
        String(customer_phone || '').trim() || sourceEnquiry.phone || '';
      const conversion = await db.runAsync(
        `UPDATE customers
         SET name = ?, phone = ?, purpose = 'Purchase', status = 'Converted', closed_at = ?
         WHERE id = ?`,
        [convertedName, convertedPhone, created_at, convert_inquiry_id]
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
      item_name,
      category,
      quantity: parsedQty,
      cost_price: parseFloat(cost_price) || 0,
      sold_price: parsedSoldPrice,
      payment_mode,
      customer_name,
      customer_phone,
      customer_id: saleCustomerId,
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

// -------------------------------------------------------------
// Customer Management Functions (Streamlined: Name & Phone)
// -------------------------------------------------------------

export async function findOrCreateCustomer({ name, phone, purpose = 'Repair / Service' }) {
  const cleanPhone = (phone || '').trim();
  const cleanName = (name || '').trim();
  const isAnInquiry =
    (purpose || '').toLowerCase().includes('inquiry') ||
    (purpose || '').toLowerCase().includes('enquiry');

  if (!cleanPhone && !isAnInquiry) {
    throw new Error('Mobile number is required');
  }

  const db = await getDatabase();

  if (cleanPhone) {
    const existing = await db.getFirstAsync(
      'SELECT * FROM customers WHERE phone = ? ORDER BY id ASC LIMIT 1',
      [cleanPhone]
    );

    if (existing) {
      if (cleanName && cleanName !== existing.name && cleanName !== 'Walk-in Customer') {
        await db.runAsync('UPDATE customers SET name = ? WHERE id = ?', [cleanName, existing.id]);
        return { ...existing, name: cleanName };
      }
      return existing;
    }
  }

  const finalName = cleanName || (isAnInquiry ? 'Walk-in Customer' : '');
  if (!finalName) {
    throw new Error('Customer name is required');
  }

  const created_at = new Date().toISOString();
  const result = await db.runAsync(
    'INSERT INTO customers (name, phone, created_at, purpose) VALUES (?, ?, ?, ?)',
    [finalName, cleanPhone, created_at, purpose]
  );

  return {
    id: result.lastInsertRowId,
    name: finalName,
    phone: cleanPhone,
    created_at,
    purpose,
  };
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
    device_model,
    imei = '',
    issue = '',
    purpose = 'Repair / Service',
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
      customer_id, device_model, imei, issue, purpose, status, delivery_date,
      estimated_cost, advance_paid, notes, passcode, passcode_disabled, sim_returned, sd_returned, alt_phone, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      customer_id,
      device_model.trim(),
      (imei || '').trim(),
      (issue || notes || '').trim(),
      (purpose || 'Repair / Service').trim(),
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
    device_model: device_model.trim(),
    imei: (imei || '').trim(),
    issue: (issue || notes || '').trim(),
    purpose: (purpose || 'Repair / Service').trim(),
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
    purpose = 'Repair / Service',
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
      device_model = ?, imei = ?, issue = ?, purpose = ?, status = ?,
      delivery_date = ?, estimated_cost = ?, advance_paid = ?, notes = ?,
      passcode = ?, passcode_disabled = ?, sim_returned = ?, sd_returned = ?, alt_phone = ?, updated_at = ?
     WHERE id = ?`,
    [
      (device_model || '').trim(),
      (imei || '').trim(),
      (issue || notes || '').trim(),
      (purpose || 'Repair / Service').trim(),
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
     WHERE (r.purpose IS NULL OR (r.purpose NOT LIKE '%Inquiry%' AND r.purpose NOT LIKE '%Enquiry%'))
       AND (r.status IS NULL OR (r.status != 'Inquiry' AND r.status != 'Enquiry'))
     ORDER BY r.id DESC`
  );
}

export async function getCustomerWithRepairs(customerId) {
  if (!customerId) return null;
  const customer = await getCustomerById(customerId);
  if (!customer) return null;

  const repairs = await getRepairsByCustomerId(customerId);
  let totalEstimated = 0;
  let totalAdvance = 0;
  let activeRepairsCount = 0;

  for (const r of repairs) {
    const isRInquiry =
      r.status === 'Inquiry' ||
      r.status === 'Enquiry' ||
      (r.purpose &&
        (r.purpose.toLowerCase().includes('inquiry') ||
          r.purpose.toLowerCase().includes('enquiry')));
    if (!isRInquiry) {
      const est = parseFloat(r.estimated_cost) || 0;
      const adv = parseFloat(r.advance_paid) || 0;
      totalEstimated += est;
      totalAdvance += adv;
      if (r.status !== 'Delivered') {
        activeRepairsCount++;
      }
    }
  }

  const totalBalanceDue = Math.max(0, totalEstimated - totalAdvance);

  return {
    ...customer,
    repairs,
    stats: {
      totalEstimated,
      totalAdvance,
      totalBalanceDue,
      activeRepairsCount,
      totalDevicesCount: repairs.length,
    },
  };
}

export async function addCustomer(form) {
  const {
    phone = '',
    purpose = 'Repair / Service',
    name = '',
    device_model = '',
    imei = '',
    email = '',
    address = '',
    notes = '',
    status = '',
    delivery_date = '',
    estimated_cost = 0,
    advance_paid = 0,
    alt_phone = '',
    passcode = '',
    passcode_disabled = 0,
    sim_returned = 1,
    sd_returned = 0,
  } = form;

  const isAnInquiry =
    (purpose || '').toLowerCase().includes('inquiry') ||
    (purpose || '').toLowerCase().includes('enquiry') ||
    (status || '').toLowerCase().includes('inquiry') ||
    (status || '').toLowerCase().includes('enquiry');

  const cleanPhone = (phone || '').trim();
  const cleanAltPhone = (alt_phone || '').trim();
  const cleanImei = (imei || '').trim();

  if (!isAnInquiry) {
    if (!cleanPhone && !cleanImei) {
      throw new Error('Mobile number is required');
    }
    if (!name || !name.trim()) {
      throw new Error('Customer name is required');
    }
  }
  if (!purpose || !purpose.trim()) {
    throw new Error('Purpose of visit is required');
  }

  const cleanName = (name || '').trim() || (isAnInquiry ? 'Walk-in Customer' : '');
  const created_at = new Date().toISOString();
  const defaultStatus = status
    ? status.trim()
    : isAnInquiry
    ? 'Inquiry'
    : 'In Progress';
  const defaultDelivery = delivery_date ? delivery_date.trim() : '';
  const cleanCostStr = String(estimated_cost !== undefined && estimated_cost !== null ? estimated_cost : '').replace(/[^0-9.]/g, '');
  const parsedCost = cleanCostStr && !isNaN(cleanCostStr) ? parseFloat(cleanCostStr) : 0;
  const cleanAdvStr = String(advance_paid !== undefined && advance_paid !== null ? advance_paid : '').replace(/[^0-9.]/g, '');
  const parsedAdvance = cleanAdvStr && !isNaN(cleanAdvStr) ? parseFloat(cleanAdvStr) : 0;

  const db = await getDatabase();

  const result = await db.runAsync(
    `INSERT INTO customers (
      phone, purpose, name, device_model, imei, email, address, notes, created_at, status, delivery_date, estimated_cost, advance_paid, alt_phone
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cleanPhone,
      purpose.trim(),
      cleanName,
      (device_model || '').trim(),
      (imei || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      created_at,
      defaultStatus,
      defaultDelivery,
      parsedCost,
      parsedAdvance,
      cleanAltPhone,
    ]
  );

  const customerId = result.lastInsertRowId;

  // Also create a repair ticket only if NOT an inquiry and device/repair details are provided
  let repairId = null;
  if (!isAnInquiry && (device_model || imei || (purpose && purpose.toLowerCase().includes('repair')) || parsedCost > 0 || parsedAdvance > 0)) {
    try {
      const rep = await addRepair({
        customer_id: customerId,
        device_model: device_model || 'Device',
        imei: imei || '',
        issue: notes || '',
        purpose: purpose.trim(),
        status: defaultStatus,
        delivery_date: defaultDelivery,
        estimated_cost: parsedCost,
        advance_paid: parsedAdvance,
        notes: notes || '',
        passcode,
        passcode_disabled,
        sim_returned,
        sd_returned,
        alt_phone: cleanAltPhone,
      });
      repairId = rep.id;
    } catch (e) {
      // Fallback
    }
  }

  return {
    id: customerId,
    ...form,
    repair_id: repairId,
    phone: cleanPhone,
    alt_phone: cleanAltPhone,
    name: cleanName,
    created_at,
    status: defaultStatus,
    delivery_date: defaultDelivery,
    estimated_cost: parsedCost,
    advance_paid: parsedAdvance,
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
  return await db.getFirstAsync('SELECT * FROM customers WHERE phone = ? ORDER BY id DESC LIMIT 1', [
    phone.trim(),
  ]);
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
    phone,
    purpose,
    name,
    device_model = '',
    imei = '',
    email = '',
    address = '',
    notes = '',
    status = '',
    delivery_date = '',
    estimated_cost = 0,
    advance_paid = 0,
    alt_phone = '',
  } = form;

  const isAnInquiry =
    (purpose || '').toLowerCase().includes('inquiry') ||
    (purpose || '').toLowerCase().includes('enquiry') ||
    (status || '').toLowerCase().includes('inquiry') ||
    (status || '').toLowerCase().includes('enquiry');

  const cleanPhone = (phone || '').trim();
  const cleanImei = (imei || '').trim();

  if (!isAnInquiry) {
    if (!cleanPhone && !cleanImei) {
      throw new Error('Mobile number is required');
    }
    if (!name || !name.trim()) {
      throw new Error('Customer name is required');
    }
  }
  if (!purpose || !purpose.trim()) {
    throw new Error('Purpose of visit is required');
  }

  const parsedCost =
    estimated_cost !== undefined && estimated_cost !== '' && !isNaN(estimated_cost)
      ? parseFloat(estimated_cost)
      : 0;
  const parsedAdvance =
    advance_paid !== undefined && advance_paid !== '' && !isNaN(advance_paid)
      ? parseFloat(advance_paid)
      : 0;
  const rawStatusLower = String(status || '').trim().toLowerCase();
  const normalizedStatus = !isAnInquiry && (rawStatusLower === 'inquiry' || rawStatusLower === 'enquiry')
    ? (purpose || '').toLowerCase().includes('purchase')
      ? 'Converted'
      : 'In Progress'
    : (status || 'In Progress').trim();

  const db = await getDatabase();
  await db.runAsync(
    `UPDATE customers SET
      phone = ?,
      purpose = ?,
      name = ?,
      device_model = ?,
      imei = ?,
      email = ?,
      address = ?,
      notes = ?,
      status = ?,
      delivery_date = ?,
      estimated_cost = ?,
      advance_paid = ?,
      alt_phone = ?
    WHERE id = ?`,
    [
      cleanPhone,
      purpose.trim(),
      name.trim(),
      (device_model || '').trim(),
      (imei || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      normalizedStatus,
      (delivery_date || '').trim(),
      parsedCost,
      parsedAdvance,
      (alt_phone || '').trim(),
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
     WHERE name LIKE ? OR phone LIKE ? OR device_model LIKE ? OR purpose LIKE ? OR imei LIKE ? 
     ORDER BY id DESC`,
    [keyword, keyword, keyword, keyword, keyword]
  );
}

export async function getCustomerStats() {
  const db = await getDatabase();
  const total = await db.getAllAsync('SELECT COUNT(*) as count FROM customers');
  const repairs = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM customers WHERE purpose LIKE '%Repair%'`
  );
  const purchases = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM customers WHERE purpose LIKE '%Purchase%'`
  );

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
    `SELECT * FROM customers WHERE phone LIKE ? ORDER BY id DESC LIMIT ?`,
    [keyword, limit]
  );
}

export async function convertCustomerPurpose(id, newPurpose, appendNote = '') {
  if (!id) throw new Error('Customer ID is required');
  if (!newPurpose || !newPurpose.trim()) throw new Error('New purpose is required');

  const customer = await getCustomerById(id);
  if (!customer) throw new Error('Customer record not found');

  const currentNotes = customer.notes || '';
  const timestamp = new Date().toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const conversionLog = `\n[Converted from "${customer.purpose}" to "${newPurpose.trim()}" on ${timestamp}]${
    appendNote ? ' ' + appendNote.trim() : ''
  }`;
  const updatedNotes = (currentNotes + conversionLog).trim();

  const cleanNewPurpose = newPurpose.trim();
  const lowerNewPurpose = cleanNewPurpose.toLowerCase();
  const isTargetEnquiry = lowerNewPurpose.includes('inquiry') || lowerNewPurpose.includes('enquiry');

  const db = await getDatabase();
  if (isTargetEnquiry) {
    await db.runAsync(
      `UPDATE customers SET purpose = ?, notes = ? WHERE id = ?`,
      [cleanNewPurpose, updatedNotes, id]
    );
  } else {
    const nextStatus = lowerNewPurpose.includes('purchase') ? 'Converted' : 'In Progress';
    const closedAt = new Date().toISOString();
    await db.runAsync(
      `UPDATE customers SET purpose = ?, notes = ?, status = ?, closed_at = COALESCE(closed_at, ?) WHERE id = ?`,
      [cleanNewPurpose, updatedNotes, nextStatus, closedAt, id]
    );
  }

  return await getCustomerById(id);
}

export async function convertInquiryToRepair(customerId, form) {
  if (!customerId) throw new Error('Customer ID is required');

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
    purpose = 'Repair / Service',
    alt_phone = '',
    passcode = '',
    passcode_disabled = 0,
    sim_returned = 1,
    sd_returned = 0,
  } = form;

  const cleanPhone = (phone || '').trim();
  const cleanAltPhone = (alt_phone || '').trim();
  const cleanName = (name || '').trim() || 'Walk-in Customer';
  const cleanPurpose = (purpose || 'Repair / Service').trim();
  const cleanStatus = status && status !== 'Inquiry' ? status.trim() : 'In Progress';
  const cleanCostStr = String(estimated_cost !== undefined && estimated_cost !== null ? estimated_cost : '').replace(/[^0-9.]/g, '');
  const parsedCost = cleanCostStr && !isNaN(cleanCostStr) ? parseFloat(cleanCostStr) : 0;
  const cleanAdvStr = String(advance_paid !== undefined && advance_paid !== null ? advance_paid : '').replace(/[^0-9.]/g, '');
  const parsedAdvance = cleanAdvStr && !isNaN(cleanAdvStr) ? parseFloat(cleanAdvStr) : 0;

  const db = await getDatabase();

  // 1. Sync or create repair record
  const existingRepairs = await getRepairsByCustomerId(customerId);
  let repairRecord = null;
  if (existingRepairs && existingRepairs.length > 0) {
    const rId = existingRepairs[0].id;
    repairRecord = await updateRepair(rId, {
      customer_id: customerId,
      device_model: device_model || existingRepairs[0].device_model || 'Device',
      imei: imei || existingRepairs[0].imei || '',
      issue: notes || existingRepairs[0].issue || '',
      purpose: cleanPurpose,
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
  } else {
    repairRecord = await addRepair({
      customer_id: customerId,
      device_model: device_model || 'Device',
      imei: imei || '',
      issue: notes || '',
      purpose: cleanPurpose,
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
  }

  const closedAtTimestamp = new Date().toISOString();

  // 2. Update customer record: atomically close the source enquiry and link repair ID
  await db.runAsync(
    `UPDATE customers SET
      phone = ?,
      purpose = ?,
      name = ?,
      device_model = ?,
      imei = ?,
      email = ?,
      address = ?,
      notes = ?,
      status = ?,
      delivery_date = ?,
      estimated_cost = ?,
      advance_paid = ?,
      closed_at = ?,
      converted_repair_id = ?,
      alt_phone = ?
    WHERE id = ?`,
    [
      cleanPhone,
      cleanPurpose,
      cleanName,
      (device_model || '').trim(),
      (imei || '').trim(),
      (email || '').trim(),
      (address || '').trim(),
      (notes || '').trim(),
      'converted',
      (delivery_date || '').trim(),
      parsedCost,
      parsedAdvance,
      closedAtTimestamp,
      repairRecord.id,
      cleanAltPhone,
      customerId,
    ]
  );

  return {
    customer: await getCustomerById(customerId),
    repair: repairRecord,
    closedCustomerId: customerId,
  };
}

export async function getCustomerByIMEI(imei) {
  if (!imei || !imei.trim()) return null;
  const db = await getDatabase();
  const clean = imei.trim();

  const direct = await db.getFirstAsync(
    'SELECT * FROM customers WHERE imei = ? ORDER BY id DESC LIMIT 1',
    [clean]
  );
  if (direct) return direct;

  try {
    const rep = await db.getFirstAsync(
      `SELECT r.*, c.name, c.phone, c.email, c.address 
       FROM repairs r 
       JOIN customers c ON r.customer_id = c.id 
       WHERE r.imei = ? 
       ORDER BY r.id DESC LIMIT 1`,
      [clean]
    );
    if (rep) {
      return {
        ...rep,
        device_model: rep.device_model,
        purpose: rep.purpose,
        status: rep.status,
        notes: rep.notes || rep.issue,
        customer_id: rep.customer_id,
      };
    }
  } catch (e) {
    // fallback
  }

  return null;
}

export async function getDeviceHistoryByIMEI(imei) {
  if (!imei || !imei.trim()) return [];
  const db = await getDatabase();
  const clean = imei.trim();

  const customerHistory = await db.getAllAsync(
    'SELECT * FROM customers WHERE imei = ? ORDER BY id DESC',
    [clean]
  );
  if (customerHistory && customerHistory.length > 0) {
    return customerHistory;
  }

  try {
    const repairHistory = await db.getAllAsync(
      `SELECT r.*, c.name as customer_name, c.phone as customer_phone 
       FROM repairs r 
       JOIN customers c ON r.customer_id = c.id 
       WHERE r.imei = ? 
       ORDER BY r.id DESC`,
      [clean]
    );
    if (repairHistory && repairHistory.length > 0) {
      return repairHistory;
    }
  } catch (e) {
    // fallback
  }

  return [];
}

export async function searchCustomersByIMEIPrefix(digits, limit = 5) {
  if (!digits || !digits.trim()) return [];
  const db = await getDatabase();
  const keyword = `%${digits.trim()}%`;
  return await db.getAllAsync(
    'SELECT * FROM customers WHERE imei LIKE ? ORDER BY id DESC LIMIT ?',
    [keyword, limit]
  );
}

export async function lookupIMEI(rawImei) {
  const clean = rawImei ? rawImei.trim() : '';
  if (!clean) return { type: 'empty' };

  // 1. Check Shop Inventory
  const inventoryItem = await getItemByIMEI(clean);
  if (inventoryItem) {
    return { type: 'inventory', item: inventoryItem };
  }

  // 2. Check Customer Records
  const customer = await getCustomerByIMEI(clean);
  if (customer) {
    const history = await getDeviceHistoryByIMEI(clean);
    return { type: 'customer', customer, history };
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
    `SELECT * FROM customers 
     WHERE purpose LIKE '%Repair%' 
       AND (status IS NULL OR status != 'Delivered')
       AND (
         delivery_date = date('now', 'localtime') 
         OR status = 'Ready for Delivery'
         OR (delivery_date IS NULL AND date(created_at) = date('now', 'localtime'))
       )
     ORDER BY 
       CASE WHEN status = 'Ready for Delivery' THEN 0 ELSE 1 END,
       id DESC`
  );
}

export async function getNextActionSuggestions() {
  const db = await getDatabase();

  // 1. Pending Enquiries needing follow-up (created in last 7 days, excluding closed/converted)
  const pendingInquiries = await db.getAllAsync(
    `SELECT * FROM customers 
     WHERE (purpose LIKE '%Inquiry%' OR purpose LIKE '%Enquiry%') 
       AND (status IS NULL OR status = 'Inquiry' OR status = 'Enquiry')
       AND status NOT IN ('converted', 'Converted', 'closed', 'Closed')
       AND (converted_repair_id IS NULL OR converted_repair_id = 0)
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
    `SELECT * FROM customers 
     WHERE purpose LIKE '%Repair%' 
       AND delivery_date < date('now', 'localtime')
       AND delivery_date != ''
       AND (status IS NULL OR status != 'Delivered')
     ORDER BY delivery_date ASC LIMIT 5`
  );

  return {
    pendingInquiries: pendingInquiries || [],
    criticalStock: criticalStock || [],
    overdueRepairs: overdueRepairs || [],
  };
}

export async function updateCustomerStatus(id, newStatus) {
  if (!id) throw new Error('Customer ID is required');
  const db = await getDatabase();
  await db.runAsync('UPDATE customers SET status = ? WHERE id = ?', [newStatus, id]);
  try {
    // Only update repairs that belong to this customer, not unrelated rows with same id
    await db.runAsync('UPDATE repairs SET status = ? WHERE customer_id = ?', [newStatus, id]);
  } catch (e) {}
  return await getCustomerById(id);
}

export async function getHomeDashboardStats() {
  const db = await getDatabase();

  const dueToday = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM customers 
     WHERE purpose LIKE '%Repair%' 
       AND (status IS NULL OR status != 'Delivered')
       AND (
         delivery_date = date('now', 'localtime') 
         OR status = 'Ready for Delivery'
         OR (delivery_date IS NULL AND date(created_at) = date('now', 'localtime'))
       )`
  );

  const inProgressRepairs = await db.getAllAsync(
    `SELECT COUNT(*) as count FROM customers 
     WHERE purpose LIKE '%Repair%' 
       AND (status IS NULL OR status = 'In Progress')`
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
