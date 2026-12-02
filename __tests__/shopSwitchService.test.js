import { clearShopLocalData, setSyncMeta } from '../database/Helper';
import {
  createDatabaseSnapshot,
  downloadLatestBackup,
  recordRestoredBackupMeta,
  restoreDatabaseSnapshot,
  uploadBackupToCloud,
} from '../services/BackupService';
import { switchShopViaInvite } from '../services/ShopMembershipService';
import { acceptShopInviteWithBackup } from '../services/ShopSwitchService';
import { flushSyncOutbox, stopShopSync } from '../services/SyncService';

jest.mock('../database/Helper', () => ({
  clearShopLocalData: jest.fn().mockResolvedValue(undefined),
  setSyncMeta: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../services/BackupService', () => ({
  createDatabaseSnapshot: jest.fn(),
  uploadBackupToCloud: jest.fn(),
  downloadLatestBackup: jest.fn(),
  restoreDatabaseSnapshot: jest.fn().mockResolvedValue(undefined),
  recordRestoredBackupMeta: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../services/ShopMembershipService', () => ({
  switchShopViaInvite: jest.fn(),
}));

jest.mock('../services/SyncService', () => ({
  flushSyncOutbox: jest.fn().mockResolvedValue({ flushed: 0 }),
  stopShopSync: jest.fn(),
}));

describe('ShopSwitchService', () => {
  const user = { uid: 'owner-a', email: 'ownera@gmail.com' };
  const invite = { shopId: 'shop-b', shopName: 'Shop B' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('aborts switch and preserves local data if cloud backup fails', async () => {
    createDatabaseSnapshot.mockResolvedValueOnce({ data: { items: [] } });
    uploadBackupToCloud.mockRejectedValueOnce(new Error('Network offline'));

    await expect(
      acceptShopInviteWithBackup({
        user,
        currentShopId: 'shop-a',
        invite,
      })
    ).rejects.toThrow('Network offline');

    expect(stopShopSync).not.toHaveBeenCalled();
    expect(switchShopViaInvite).not.toHaveBeenCalled();
    expect(clearShopLocalData).not.toHaveBeenCalled();
  });

  it('backs up current shop, switches membership, clears local data, and restores latest backup', async () => {
    const localSnapshot = { timestamp: '2026-01-01T00:00:00Z', data: { items: [{ id: 1 }] } };
    const targetSnapshot = { timestamp: '2026-01-02T00:00:00Z', data: { items: [{ id: 9 }] } };

    createDatabaseSnapshot.mockResolvedValueOnce(localSnapshot);
    uploadBackupToCloud.mockResolvedValueOnce({ timestamp: localSnapshot.timestamp });
    switchShopViaInvite.mockResolvedValueOnce({
      status: 'approved',
      shopId: 'shop-b',
      shopName: 'Shop B',
      role: 'staff',
    });
    downloadLatestBackup.mockResolvedValueOnce(targetSnapshot);

    const result = await acceptShopInviteWithBackup({
      user,
      currentShopId: 'shop-a',
      invite,
    });

    expect(flushSyncOutbox).toHaveBeenCalledWith('shop-a');
    expect(uploadBackupToCloud).toHaveBeenCalledWith(localSnapshot, 'shop-a');
    expect(stopShopSync).toHaveBeenCalled();
    expect(switchShopViaInvite).toHaveBeenCalledWith(user, 'shop-b');
    expect(clearShopLocalData).toHaveBeenCalled();
    expect(setSyncMeta).toHaveBeenCalledWith('synced_shop_id', 'shop-b');
    expect(downloadLatestBackup).toHaveBeenCalledWith('shop-b');
    expect(restoreDatabaseSnapshot).toHaveBeenCalledWith(targetSnapshot);
    expect(recordRestoredBackupMeta).toHaveBeenCalledWith(targetSnapshot, 'shop-b');
    expect(result.shopId).toBe('shop-b');
  });

  it('still completes switch when target shop has no cloud backup yet', async () => {
    createDatabaseSnapshot.mockResolvedValueOnce({ data: { items: [] } });
    uploadBackupToCloud.mockResolvedValueOnce({ timestamp: '2026-01-01T00:00:00Z' });
    switchShopViaInvite.mockResolvedValueOnce({
      status: 'approved',
      shopId: 'shop-b',
      shopName: 'Shop B',
      role: 'staff',
    });
    downloadLatestBackup.mockRejectedValueOnce(
      new Error('No cloud backup found for this store account yet. Run "Back Up Now" first.')
    );

    const result = await acceptShopInviteWithBackup({
      user,
      currentShopId: 'shop-a',
      invite,
    });

    expect(result.shopId).toBe('shop-b');
    expect(restoreDatabaseSnapshot).not.toHaveBeenCalled();
  });
});
