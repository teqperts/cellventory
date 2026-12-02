import { clearShopLocalData, setSyncMeta } from '../database/Helper';
import {
  createDatabaseSnapshot,
  downloadLatestBackup,
  recordRestoredBackupMeta,
  restoreDatabaseSnapshot,
  uploadBackupToCloud,
} from './BackupService';
import { switchShopViaInvite } from './ShopMembershipService';
import { flushSyncOutbox, stopShopSync } from './SyncService';

/**
 * Backs up the current shop's SQLite data to Cloud Firestore, switches membership
 * to the invited shop only if backup succeeds, clears local data, and restores
 * the target shop's latest cloud backup (if present) before sync resumes.
 */
export async function acceptShopInviteWithBackup({
  user,
  currentShopId,
  invite,
  onProgress,
}) {
  if (!user?.uid) {
    throw new Error('You must be signed in to accept a shop invitation.');
  }
  if (!invite?.shopId) {
    throw new Error('Invitation details are missing.');
  }

  onProgress?.('Backing up your current shop data...');

  if (currentShopId) {
    await flushSyncOutbox(currentShopId).catch(() => {});
  }

  const snapshot = await createDatabaseSnapshot();
  await uploadBackupToCloud(snapshot, currentShopId || user.uid);

  onProgress?.(`Joining ${invite.shopName || 'the invited shop'}...`);
  stopShopSync();

  const switched = await switchShopViaInvite(user, invite.shopId);

  onProgress?.(`Restoring ${switched.shopName} data...`);
  await clearShopLocalData();
  await setSyncMeta('synced_shop_id', switched.shopId);

  try {
    const remoteSnapshot = await downloadLatestBackup(switched.shopId);
    await restoreDatabaseSnapshot(remoteSnapshot);
    await recordRestoredBackupMeta(remoteSnapshot, switched.shopId);
  } catch (err) {
    const message = String(err?.message || '');
    if (!message.includes('No cloud backup found')) {
      throw err;
    }
  }

  return switched;
}
