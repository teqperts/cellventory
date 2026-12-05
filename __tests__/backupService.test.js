// __tests__/backupService.test.js

const mockRunAsync = jest.fn().mockResolvedValue({ changes: 1 });
const mockGetAllAsync = jest.fn();
const mockWithTransactionAsync = jest.fn(async (callback) => {
  await callback();
});

jest.mock('../database/Helper', () => ({
  getDatabase: jest.fn(() =>
    Promise.resolve({
      runAsync: (...args) => mockRunAsync(...args),
      getAllAsync: (...args) => mockGetAllAsync(...args),
      withTransactionAsync: (...args) => mockWithTransactionAsync(...args),
    })
  ),
}));

jest.mock('../config/firebase', () => ({
  auth: {
    currentUser: {
      uid: 'user_test_123',
      email: 'owner@cellventory.com',
    },
  },
  firestore: { __mockFirestore: true },
}));

const mockDoc = jest.fn((...segments) => ({ path: segments.slice(1).join('/') }));
const mockGetDoc = jest.fn();
const mockSetDoc = jest.fn().mockResolvedValue(undefined);
const mockBatchSet = jest.fn();
const mockBatchCommit = jest.fn().mockResolvedValue(undefined);
const mockWriteBatch = jest.fn(() => ({
  set: mockBatchSet,
  commit: mockBatchCommit,
}));

jest.mock('firebase/firestore', () => ({
  doc: (...args) => mockDoc(...args),
  getDoc: (...args) => mockGetDoc(...args),
  setDoc: (...args) => mockSetDoc(...args),
  writeBatch: (...args) => mockWriteBatch(...args),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  BACKUP_CHUNK_CHAR_LIMIT,
  checkAndRunHourlyAutoBackup,
  createDatabaseSnapshot,
  downloadLatestBackup,
  getLocalDateKey,
  isSnapshotEmpty,
  recordRestoredBackupMeta,
  restoreDatabaseSnapshot,
  shouldRunHourlyBackup,
  uploadBackupToCloud,
} from '../services/BackupService';

describe('BackupService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSetDoc.mockResolvedValue(undefined);
    mockBatchCommit.mockResolvedValue(undefined);
  });

  describe('createDatabaseSnapshot()', () => {
    it('creates a formatted snapshot containing all tables and metadata', async () => {
      mockGetAllAsync
        .mockResolvedValueOnce([{ id: 1, name: 'iPhone 13 Screen', quantity: 4 }]) // items
        .mockResolvedValueOnce([{ id: 1, phone: '9876543210', name: 'Ravi' }]) // customers
        .mockResolvedValueOnce([{ id: 1, customer_id: 1, model: 'iPhone 13' }]) // devices
        .mockResolvedValueOnce([{ id: 1, customer_name: 'Amit', status: 'Open' }]) // enquiries
        .mockResolvedValueOnce([{ id: 1, customer_id: 1, issue: 'Broken display' }]) // repairs
        .mockResolvedValueOnce([{ id: 1, item_name: 'Back Cover', sold_price: 250 }]) // sales
        .mockResolvedValueOnce([{ id: 1, movement_type: 'restock' }]); // inventory movements

      const snapshot = await createDatabaseSnapshot();

      expect(snapshot.version).toBe('1.0.0');
      expect(snapshot.shop_uid).toBe('user_test_123');
      expect(snapshot.shop_email).toBe('owner@cellventory.com');
      expect(snapshot.stats).toMatchObject({
        items_count: 1,
        customers_count: 1,
        devices_count: 1,
        enquiries_count: 1,
        repairs_count: 1,
        sales_count: 1,
        inventory_movements_count: 1,
      });
      expect(snapshot.data.items).toHaveLength(1);
      expect(snapshot.data.customers).toHaveLength(1);
      expect(snapshot.data.devices).toHaveLength(1);
      expect(snapshot.data.enquiries).toHaveLength(1);
      expect(snapshot.data.repairs).toHaveLength(1);
      expect(snapshot.data.sales).toHaveLength(1);
      expect(snapshot.data.inventory_movements).toHaveLength(1);
    });
  });

  describe('uploadBackupToCloud()', () => {
    it('uploads JSON to Firestore and caches metadata with dateKey', async () => {
      const sampleSnapshot = {
        version: '1.0.0',
        timestamp: '2026-11-28T10:00:00.000Z',
        shop_uid: 'user_test_123',
        stats: { items_count: 5, customers_count: 10, repairs_count: 2, sales_count: 8 },
        data: { items: [], customers: [], repairs: [], sales: [] },
      };

      const expectedDateKey = getLocalDateKey(new Date(sampleSnapshot.timestamp));
      const meta = await uploadBackupToCloud(sampleSnapshot);

      expect(mockDoc).toHaveBeenCalledWith(
        expect.anything(),
        'shops',
        'user_test_123',
        'backups',
        'latest'
      );
      expect(mockSetDoc).toHaveBeenCalledWith(
        { path: 'shops/user_test_123/backups/latest' },
        expect.objectContaining({
          version: '1.0.0',
          timestamp: '2026-11-28T10:00:00.000Z',
          chunkCount: 1,
          payload: expect.any(String),
        })
      );
      expect(mockWriteBatch).not.toHaveBeenCalled();

      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        '@cellventory_backup_meta_user_test_123',
        expect.stringContaining(`"dateKey":"${expectedDateKey}"`)
      );
      expect(meta.stats.items_count).toBe(5);
      expect(meta.dateKey).toBe(expectedDateKey);
    });

    it('chunks large snapshots across Firestore subcollection documents', async () => {
      const largeNote = 'x'.repeat(BACKUP_CHUNK_CHAR_LIMIT + 50);
      const largeSnapshot = {
        version: '1.0.0',
        timestamp: '2026-11-28T10:00:00.000Z',
        shop_uid: 'user_test_123',
        stats: { items_count: 1 },
        data: { items: [{ id: 1, notes: largeNote }], customers: [], repairs: [], sales: [] },
      };

      await uploadBackupToCloud(largeSnapshot, 'shop_abc');

      expect(mockWriteBatch).toHaveBeenCalledTimes(1);
      expect(mockBatchSet).toHaveBeenCalledWith(
        { path: 'shops/shop_abc/backups/latest/chunks/0' },
        expect.objectContaining({ index: 0, data: expect.any(String) })
      );
      expect(mockBatchSet).toHaveBeenCalledWith(
        { path: 'shops/shop_abc/backups/latest/chunks/1' },
        expect.objectContaining({ index: 1, data: expect.any(String) })
      );
      expect(mockBatchSet).toHaveBeenCalledWith(
        { path: 'shops/shop_abc/backups/latest' },
        expect.objectContaining({ chunkCount: 2, payload: null })
      );
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
      expect(mockSetDoc).toHaveBeenCalledWith(
        { path: 'shops/shop_abc' },
        expect.objectContaining({
          backup: expect.objectContaining({
            path: 'shops/shop_abc/backups/latest',
            chunkCount: 2,
          }),
        }),
        { merge: true }
      );
    });
  });

  describe('shouldRunHourlyBackup() & checkAndRunHourlyAutoBackup()', () => {
    it('returns true when no previous backup metadata exists', () => {
      expect(shouldRunHourlyBackup(null, new Date('2026-11-28T10:00:00'))).toBe(true);
    });

    it('returns false before 24 hours have elapsed since the last successful backup', () => {
      const now = new Date('2026-11-29T09:59:59.000Z');
      const earlier = new Date('2026-11-28T10:00:00.000Z');
      const meta = {
        timestamp: earlier.toISOString(),
      };
      expect(shouldRunHourlyBackup(meta, now)).toBe(false);
    });

    it('returns true once 24 hours have elapsed, including across a date boundary', () => {
      const previousNight = new Date('2026-11-26T23:00:00.000Z');
      const thisMorning = new Date('2026-11-28T00:00:00.000Z');
      const meta = {
        timestamp: previousNight.toISOString(),
      };
      expect(shouldRunHourlyBackup(meta, thisMorning)).toBe(true);
    });

    it('skips upload when a backup was recorded less than an hour ago', async () => {
      const now = new Date();
      AsyncStorage.getItem.mockResolvedValueOnce(
        JSON.stringify({
          timestamp: now.toISOString(),
        })
      );

      const res = await checkAndRunHourlyAutoBackup();
      expect(res.status).toBe('skipped');
      expect(res.timestamp).toBe(now.toISOString());
      expect(mockSetDoc).not.toHaveBeenCalled();
    });

    it('skips auto-backup when local database is empty and no prior backup metadata exists', async () => {
      AsyncStorage.getItem.mockResolvedValueOnce(null);
      mockGetAllAsync
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const res = await checkAndRunHourlyAutoBackup();
      expect(res.status).toBe('skipped-empty');
      expect(mockSetDoc).not.toHaveBeenCalled();
    });

    it('runs backup automatically when the last successful upload is at least an hour old', async () => {
      AsyncStorage.getItem.mockResolvedValueOnce(null);
      mockGetAllAsync
        .mockResolvedValueOnce([{ id: 1, name: 'Test Item' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const res = await checkAndRunHourlyAutoBackup();
      expect(res.status).toBe('uploaded');
      expect(mockSetDoc).toHaveBeenCalled();
    });

    it('records a visible failure status and does not upload when a table read fails', async () => {
      AsyncStorage.getItem.mockResolvedValueOnce(null);
      const readError = new Error('Repairs table unavailable');
      mockGetAllAsync.mockRejectedValueOnce(readError);

      const result = await checkAndRunHourlyAutoBackup();

      expect(result.status).toBe('error');
      expect(result.message).toBe(readError.message);
      expect(mockSetDoc).not.toHaveBeenCalled();
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        '@cellventory_backup_meta_user_test_123',
        expect.stringContaining('"lastError":"Repairs table unavailable"')
      );
    });

    it('retries a failed backup at the next trigger because only successful uploads satisfy the interval', async () => {
      AsyncStorage.getItem.mockResolvedValue(null);
      mockSetDoc
        .mockRejectedValueOnce(new Error('Network unavailable'))
        .mockResolvedValueOnce(undefined);
      mockGetAllAsync
        .mockResolvedValueOnce([{ id: 1, name: 'Test Item' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 1, name: 'Test Item' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const firstAttempt = await checkAndRunHourlyAutoBackup();
      const retry = await checkAndRunHourlyAutoBackup();

      expect(firstAttempt.status).toBe('error');
      expect(retry.status).toBe('uploaded');
      expect(mockSetDoc).toHaveBeenCalledTimes(3);
    });
  });

  describe('restoreDatabaseSnapshot()', () => {
    it('restores all tables including alt_phone, passcode, and SIM/SD checklist inside a transaction', async () => {
      const sampleSnapshot = {
        data: {
          items: [{ id: 10, name: 'Samsung Battery', quantity: 2, selling_price: 1200 }],
          customers: [
            {
              id: 20,
              phone: '9998887776',
              alt_phone: '9998880000',
              name: 'Sunil',
              purpose: 'Repair',
              estimated_cost: 1500,
              advance_paid: 500,
              converted_repair_id: 30,
            },
          ],
          repairs: [
            {
              id: 30,
              customer_id: 20,
              device_model: 'M31',
              issue: 'Charging port',
              passcode: '1234',
              passcode_disabled: 0,
              sim_returned: 1,
              sd_returned: 1,
              alt_phone: '9998880000',
            },
          ],
          sales: [{ id: 40, item_name: 'Tempered Glass', quantity: 1, sold_price: 150, customer_id: 20 }],
          devices: [],
          enquiries: [],
          inventory_movements: [],
        },
      };

      const result = await restoreDatabaseSnapshot(sampleSnapshot);

      expect(mockWithTransactionAsync).toHaveBeenCalled();
      expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM items;');
      expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM customers;');
      expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM devices;');
      expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM enquiries;');
      expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM repairs;');
      expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM sales;');
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO customers'),
        expect.arrayContaining([20, 'Sunil', '9998887776', '9998880000'])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('passcode_disabled'),
        expect.arrayContaining(['1234', 0, 1, 1, '9998880000'])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO sales'),
        expect.arrayContaining([20])
      );
      expect(result).toEqual({
        restored_items: 1,
        restored_customers: 1,
        restored_devices: 0,
        restored_enquiries: 0,
        restored_repairs: 1,
        restored_sales: 1,
        restored_movements: 0,
      });
    });

    it('restores movement rows included in a current snapshot', async () => {
      const sampleSnapshot = {
        data: {
          items: [{ id: 1, name: 'USB Cable', quantity: 4 }],
          customers: [],
          devices: [],
          enquiries: [],
          repairs: [],
          sales: [],
          inventory_movements: [
            {
              id: 12,
              item_id: 1,
              item_name: 'USB Cable',
              movement_type: 'restock',
              quantity_delta: 4,
              quantity_before: 0,
              quantity_after: 4,
              source_type: 'restock',
              created_at: '2026-11-28T10:00:00.000Z',
            },
          ],
        },
      };

      const result = await restoreDatabaseSnapshot(sampleSnapshot);

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO inventory_movements'),
        [
          12,
          1,
          'USB Cable',
          'restock',
          4,
          0,
          4,
          'restock',
          null,
          '2026-11-28T10:00:00.000Z',
          null,
          '2026-11-28T10:00:00.000Z',
          'restore',
          '2026-11-28T10:00:00.000Z',
          'restore',
        ]
      );
      expect(result.restored_movements).toBe(1);
    });

    it('rejects invalid snapshot format', async () => {
      await expect(restoreDatabaseSnapshot(null)).rejects.toThrow('Invalid snapshot data.');
      await expect(restoreDatabaseSnapshot({})).rejects.toThrow('Invalid snapshot data.');
    });

    it.each([
      ['missing a table', { customers: [], repairs: [], sales: [] }],
      ['containing a non-array table', { items: [], customers: {}, repairs: [], sales: [] }],
    ])('rejects snapshots %s before starting a transaction', async (_description, data) => {
      await expect(restoreDatabaseSnapshot({ data })).rejects.toThrow(
        'Invalid snapshot data:'
      );

      expect(mockWithTransactionAsync).not.toHaveBeenCalled();
      expect(mockRunAsync).not.toHaveBeenCalled();
    });

    it('rejects a non-array movement collection before starting a transaction', async () => {
      await expect(
        restoreDatabaseSnapshot({
          data: { items: [], customers: [], devices: [], enquiries: [], repairs: [], sales: [], inventory_movements: {} },
        })
      ).rejects.toThrow('inventory_movements must be an array');

      expect(mockWithTransactionAsync).not.toHaveBeenCalled();
    });

    it('rejects a repair record missing customer_id before starting a transaction', async () => {
      await expect(
        restoreDatabaseSnapshot({
          data: {
            items: [],
            customers: [],
            devices: [],
            enquiries: [],
            repairs: [{ id: 1, device_model: 'Pixel' }],
            sales: [],
            inventory_movements: [],
          },
        })
      ).rejects.toThrow('repair record is missing customer_id');

      expect(mockWithTransactionAsync).not.toHaveBeenCalled();
      expect(mockRunAsync).not.toHaveBeenCalled();
    });

    it('resets sqlite_sequence for inventory_movements on restore', async () => {
      await restoreDatabaseSnapshot({
        data: { items: [], customers: [], devices: [], enquiries: [], repairs: [], sales: [], inventory_movements: [] },
      });

      expect(mockRunAsync).toHaveBeenCalledWith(
        'DELETE FROM sqlite_sequence WHERE name="inventory_movements";'
      );
    });
  });

  describe('downloadLatestBackup()', () => {
    it('maps missing backup document to a clear message', async () => {
      mockGetDoc.mockResolvedValueOnce({ exists: () => false });

      await expect(downloadLatestBackup()).rejects.toThrow(
        'No cloud backup found for this store account yet'
      );
    });

    it('maps permission-denied to a permission error message', async () => {
      const permErr = new Error('Missing or insufficient permissions.');
      permErr.code = 'permission-denied';
      mockGetDoc.mockRejectedValueOnce(permErr);

      await expect(downloadLatestBackup()).rejects.toThrow(
        'Permission denied when accessing cloud backup'
      );
    });

    it('downloads and parses a single-document backup', async () => {
      const sampleSnapshot = {
        version: '1.0.0',
        data: { items: [{ id: 1, name: 'Screen' }], customers: [], repairs: [], sales: [] },
      };
      mockGetDoc.mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          chunkCount: 1,
          payload: JSON.stringify(sampleSnapshot),
        }),
      });

      const result = await downloadLatestBackup('shop_123');
      expect(result).toEqual(sampleSnapshot);
    });

    it('reassembles multi-chunk backups from Firestore', async () => {
      const sampleSnapshot = {
        version: '1.0.0',
        data: { items: [{ id: 2, name: 'Battery' }], customers: [], repairs: [], sales: [] },
      };
      const serialized = JSON.stringify(sampleSnapshot);
      const mid = Math.floor(serialized.length / 2);

      mockGetDoc
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            chunkCount: 2,
            payload: null,
          }),
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({ index: 0, data: serialized.slice(0, mid) }),
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({ index: 1, data: serialized.slice(mid) }),
        });

      const result = await downloadLatestBackup('shop_123');
      expect(result).toEqual(sampleSnapshot);
    });
  });

  describe('isSnapshotEmpty() & recordRestoredBackupMeta()', () => {
    it('detects empty vs non-empty snapshots', () => {
      expect(isSnapshotEmpty(null)).toBe(true);
      expect(isSnapshotEmpty({ data: { items: [], customers: [] } })).toBe(true);
      expect(isSnapshotEmpty({ data: { items: [{ id: 1 }] } })).toBe(false);
    });

    it('records restored snapshot metadata to AsyncStorage', async () => {
      const meta = await recordRestoredBackupMeta({
        timestamp: '2026-12-01T10:00:00.000Z',
        data: { items: [{ id: 1 }], customers: [], devices: [], enquiries: [], repairs: [], sales: [] },
      });

      expect(meta.timestamp).toBe('2026-12-01T10:00:00.000Z');
      expect(meta.lastError).toBeNull();
      expect(meta.stats.items_count).toBe(1);
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        '@cellventory_backup_meta_user_test_123',
        expect.stringContaining('"timestamp":"2026-12-01T10:00:00.000Z"')
      );
    });
  });
});
