import { setDoc } from 'firebase/firestore';

import * as dbHelper from '../database/Helper';
import { flushSyncOutbox } from '../services/SyncService';

const mockExecAsync = jest.fn().mockResolvedValue(undefined);
const mockRunAsync = jest.fn().mockResolvedValue({ lastInsertRowId: 1, changes: 1 });
const mockGetAllAsync = jest.fn().mockResolvedValue([]);
const mockGetFirstAsync = jest.fn().mockResolvedValue(null);
const mockWithTransactionAsync = jest.fn(async (callback) => callback());

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn().mockResolvedValue({
    execAsync: (...args) => mockExecAsync(...args),
    runAsync: (...args) => mockRunAsync(...args),
    getAllAsync: (...args) => mockGetAllAsync(...args),
    getFirstAsync: (...args) => mockGetFirstAsync(...args),
    withTransactionAsync: (...args) => mockWithTransactionAsync(...args),
  }),
}));

jest.mock('../config/firebase', () => ({
  firestore: { name: 'mock-firestore' },
}));

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  getDocs: jest.fn().mockResolvedValue({ empty: true }),
  limit: jest.fn(),
  onSnapshot: jest.fn(() => jest.fn()),
  query: jest.fn(),
  setDoc: jest.fn().mockResolvedValue(undefined),
  writeBatch: jest.fn(() => ({ set: jest.fn(), commit: jest.fn().mockResolvedValue(undefined) })),
}));

describe('SyncService & Audit Columns', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    dbHelper.setCurrentActor('staff@example.com');
  });

  afterEach(() => {
    dbHelper.setCurrentActor('local');
  });

  it('sets created_by and updated_by from active actor on addCustomer', async () => {
    mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 99, changes: 1 });
    const customer = await dbHelper.addCustomer({
      name: 'Ravi',
      phone: '9876543210',
    });

    expect(customer.created_by).toBe('staff@example.com');
    expect(customer.updated_by).toBe('staff@example.com');
    expect(customer.created_on).toBeTruthy();
    expect(customer.updated_on).toBeTruthy();
    expect(customer.sync_id).toBeTruthy();
  });

  it('flushes pending upsert and delete outbox entries to Firestore', async () => {
    mockGetAllAsync.mockResolvedValueOnce([
      { id: 1, table_name: 'items', sync_id: 'item-sync-1', operation: 'upsert' },
      { id: 2, table_name: 'customers', sync_id: 'cust-sync-2', operation: 'delete' },
    ]);
    mockGetFirstAsync.mockResolvedValueOnce({
      id: 1,
      name: 'Screen',
      sync_id: 'item-sync-1',
      created_on: '2026-12-01T10:00:00.000Z',
      created_by: 'owner@example.com',
      updated_on: '2026-12-01T10:00:00.000Z',
      updated_by: 'staff@example.com',
    });

    const res = await flushSyncOutbox('shop-1');
    expect(res.flushed).toBe(2);
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'shops/shop-1/items/item-sync-1' },
      expect.objectContaining({ name: 'Screen', deleted: false }),
      { merge: true }
    );
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'shops/shop-1/customers/cust-sync-2' },
      expect.objectContaining({ sync_id: 'cust-sync-2', deleted: true, updated_by: 'staff@example.com' }),
      { merge: true }
    );
    expect(mockRunAsync).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM sync_outbox WHERE id IN'),
      [1, 2]
    );
  });

  it('applies remote sync batch without re-enqueuing to sync_outbox', async () => {
    mockGetFirstAsync.mockResolvedValueOnce(null); // existing check for item-sync-9

    const applied = await dbHelper.applyRemoteSyncBatch({
      items: [
        {
          sync_id: 'item-sync-9',
          category: 'Accessory',
          name: 'Remote Charger',
          quantity: 4,
          created_on: '2026-12-01T09:00:00.000Z',
          created_by: 'owner@example.com',
          updated_on: '2026-12-01T09:05:00.000Z',
          updated_by: 'owner@example.com',
        },
      ],
    });

    expect(applied).toBe(1);
    expect(mockRunAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO items'),
      expect.arrayContaining([
        'Accessory',
        'Remote Charger',
        4,
        'item-sync-9',
        '2026-12-01T09:00:00.000Z',
        'owner@example.com',
        '2026-12-01T09:05:00.000Z',
        'owner@example.com',
      ])
    );
    expect(mockRunAsync).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO sync_outbox'),
      expect.anything()
    );
  });
});
