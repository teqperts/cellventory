import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { signOut } from 'firebase/auth';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import { auth } from '../config/firebase';
import { borderRadius, colors, shadows } from '../constants/theme';
import { useAppUpdate } from '../context/AppUpdateContext';
import { useShop } from '../context/ShopContext';
import {
  createDatabaseSnapshot,
  downloadLatestBackup,
  getLocalBackupMeta,
  recordBackupFailure,
  recordRestoredBackupMeta,
  restoreDatabaseSnapshot,
  uploadBackupToCloud,
} from '../services/BackupService';
import { getPlanLabel } from '../services/SubscriptionService';
import MessageTemplatesModal from './MessageTemplatesModal';
import TeamManagementModal from './TeamManagementModal';

export default function ShopProfileModal() {
  const {
    shopId,
    shopName,
    userEmail,
    userRole,
    isOwner,
    subscription,
    syncStatus,
    triggerSyncNow,
    isProfileModalOpen,
    setIsProfileModalOpen,
    notifyDataRestored,
  } = useShop();
  const { checkingForUpdate, checkForAppUpdates } = useAppUpdate();
  let navigation = null;
  try {
    navigation = useNavigation();
  } catch {
    navigation = null;
  }
  const [backupMeta, setBackupMeta] = useState(null);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [templatesModalOpen, setTemplatesModalOpen] = useState(false);

  const closeModal = () => setIsProfileModalOpen(false);

  const handleCheckForUpdates = () => {
    checkForAppUpdates({ manual: true });
  };

  useEffect(() => {
    if (isProfileModalOpen) {
      getLocalBackupMeta(shopId).then(setBackupMeta).catch(() => {});
    }
  }, [isProfileModalOpen, shopId]);

  const handleBackupNow = async () => {
    setBackingUp(true);
    try {
      const snapshot = await createDatabaseSnapshot();
      const meta = await uploadBackupToCloud(snapshot, shopId);
      setBackupMeta(meta);
      Alert.alert(
        '☁️ Backup Successful',
        `Secured to cloud:\n• ${snapshot.stats.items_count} items\n• ${snapshot.stats.customers_count} customers\n• ${snapshot.stats.devices_count ?? 0} devices\n• ${snapshot.stats.enquiries_count ?? 0} enquiries\n• ${snapshot.stats.repairs_count} repairs\n• ${snapshot.stats.sales_count} sales\n• ${snapshot.stats.inventory_movements_count} stock movements`
      );
    } catch (err) {
      const failedMeta = await recordBackupFailure(err, shopId);
      if (failedMeta) setBackupMeta(failedMeta);
      Alert.alert('❌ Backup Error', err.message || 'Failed to upload backup to cloud.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestoreFromCloud = () => {
    if (!isOwner) return;
    Alert.alert(
      '📥 Restore from Cloud',
      'Restoring will replace the current local database with the latest cloud backup. Make sure you want to restore this store snapshot.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore Now',
          style: 'destructive',
          onPress: async () => {
            setRestoring(true);
            try {
              const snapshot = await downloadLatestBackup(shopId);
              const result = await restoreDatabaseSnapshot(snapshot);
              const restoredMeta = await recordRestoredBackupMeta(snapshot, shopId);
              if (restoredMeta) setBackupMeta(restoredMeta);
              if (typeof notifyDataRestored === 'function') {
                notifyDataRestored();
              }
              Alert.alert(
                '✅ Restore Complete',
                `Successfully restored:\n• ${result.restored_items} items\n• ${result.restored_customers} customers\n• ${result.restored_devices ?? 0} devices\n• ${result.restored_enquiries ?? 0} enquiries\n• ${result.restored_repairs} repairs\n• ${result.restored_sales} sales\n• ${result.restored_movements} stock movements`
              );
              setIsProfileModalOpen(false);
            } catch (err) {
              Alert.alert('❌ Restore Error', err.message || 'Failed to download or restore backup.');
            } finally {
              setRestoring(false);
            }
          },
        },
      ]
    );
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      await triggerSyncNow();
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyOfflineBackup = async () => {
    try {
      const snapshot = await createDatabaseSnapshot();
      await Clipboard.setStringAsync(JSON.stringify(snapshot, null, 2));
      Alert.alert(
        '📋 Copied to Clipboard',
        'Complete offline JSON backup copied. You can paste it in Notes, email, or send it to yourself on WhatsApp.'
      );
    } catch (err) {
      Alert.alert('❌ Error', 'Could not copy backup snapshot.');
    }
  };

  const handleSignOut = () => {
    Alert.alert(
      'Sign Out',
      'Are you sure you want to sign out of Cellventory?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: () => {
            setIsProfileModalOpen(false);
            signOut(auth).catch((err) => console.error('Sign out error:', err));
          },
        },
      ]
    );
  };

  const formatBackupDate = (isoStr) => {
    if (!isoStr) return 'Not yet backed up';
    try {
      const date = new Date(isoStr);
      return date.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch (e) {
      return isoStr;
    }
  };

  const statItems = backupMeta?.stats
    ? [
        { label: 'Items', value: backupMeta.stats.items_count },
        { label: 'Customers', value: backupMeta.stats.customers_count },
        { label: 'Repairs', value: backupMeta.stats.repairs_count },
        { label: 'Sales', value: backupMeta.stats.sales_count },
      ]
    : null;

  return (
    <Modal
      visible={isProfileModalOpen}
      transparent
      animationType="fade"
      onRequestClose={closeModal}
    >
      <TouchableWithoutFeedback onPress={closeModal}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.modalCard}>
              {/* Header */}
              <View style={styles.headerRow}>
                <View style={styles.titleArea}>
                  <Text style={styles.modalTitle}>Store & Settings</Text>
                </View>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={closeModal}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Close"
                >
                  <Feather name="x" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                style={styles.scrollArea}
                contentContainerStyle={styles.scrollContent}
              >
                {/* Unified Store Identity Hero Card */}
                <View style={styles.storeHeroCard}>
                  <View style={styles.storeTopRow}>
                    <View style={styles.storeIconWrapper}>
                      <Feather name="shopping-bag" size={20} color="#059669" />
                    </View>
                    <View style={styles.storeIdentityCol}>
                      <View style={styles.storeTitleRow}>
                        <Text style={styles.storeNameText} numberOfLines={2}>
                          {shopName || 'Cellventory Store'}
                        </Text>
                        <View style={styles.verifiedBadge}>
                          <Feather name="check-circle" size={10} color="#059669" style={{ marginRight: 3 }} />
                          <Text style={styles.verifiedBadgeText}>
                            {userRole === 'staff' ? 'Staff' : 'Owner'}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.accountInlineRow}>
                        <Feather name="user" size={12} color={colors.textMuted} style={{ marginRight: 5 }} />
                        <Text style={styles.accountEmail} numberOfLines={1}>
                          {userEmail || 'Active Store Account'}
                        </Text>
                      </View>
                      <View style={styles.accountInlineRow}>
                        <Feather
                          name={syncStatus === 'offline' ? 'wifi-off' : 'refresh-cw'}
                          size={11}
                          color={colors.textMuted}
                          style={{ marginRight: 5 }}
                        />
                        <Text style={styles.accountEmail} numberOfLines={1}>
                          {syncStatus === 'syncing'
                            ? 'Syncing shop data...'
                            : syncStatus === 'offline'
                              ? 'Offline mode (changes queued)'
                              : syncStatus === 'error'
                                ? 'Sync paused (will retry)'
                                : 'Live shop sync active'}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>

                {/* Subscription & Plan Card */}
                {subscription && (
                  <View style={styles.subscriptionCard}>
                    <View style={styles.backupHeaderRow}>
                      <View style={styles.backupHeaderLeft}>
                        <Feather
                          name="award"
                          size={16}
                          color={subscription.isExpiringSoon ? '#D97706' : '#059669'}
                          style={{ marginRight: 6 }}
                        />
                        <Text style={styles.backupTitle}>{getPlanLabel(subscription.plan)}</Text>
                      </View>
                      <View
                        style={[
                          styles.activePill,
                          subscription.isExpiringSoon && styles.expiringSoonPill,
                        ]}
                      >
                        <Text
                          style={[
                            styles.activePillText,
                            subscription.isExpiringSoon && styles.expiringSoonPillText,
                          ]}
                        >
                          {subscription.daysRemaining}d left
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.backupScheduleText}>
                      {subscription.expiresAtMs
                        ? `Valid until ${new Date(subscription.expiresAtMs).toLocaleDateString()} • Up to ${subscription.maxStaffSeats} staff seat${subscription.maxStaffSeats === 1 ? '' : 's'}`
                        : `Up to ${subscription.maxStaffSeats} staff seat${subscription.maxStaffSeats === 1 ? '' : 's'}`}
                    </Text>
                  </View>
                )}

                {/* Cloud Backup & Safety Card */}
                <View style={styles.backupCard}>
                  <View style={styles.backupHeaderRow}>
                    <View style={styles.backupHeaderLeft}>
                      <Feather name="cloud" size={16} color="#0284C7" style={{ marginRight: 6 }} />
                      <Text style={styles.backupTitle}>Cloud Backup & Safety</Text>
                    </View>
                    <View style={styles.activePill}>
                      <View style={styles.greenDot} />
                      <Text style={styles.activePillText}>Auto-Daily</Text>
                    </View>
                  </View>

                  <Text style={styles.backupScheduleText}>
                    Backups run daily (once every 24 hours) while the app is active and online.
                  </Text>

                  <View style={styles.lastSyncRow}>
                    <Text style={styles.backupStatusLabel}>Last Backup</Text>
                    <Text style={styles.backupStatusValue}>
                      {formatBackupDate(backupMeta?.timestamp)}
                    </Text>
                  </View>

                  {backupMeta?.lastError ? (
                    <View style={styles.backupErrorBox}>
                      <Feather name="alert-circle" size={13} color="#B91C1C" />
                      <Text style={styles.backupErrorText} numberOfLines={2}>
                        Backup failed: {backupMeta.lastError}
                      </Text>
                    </View>
                  ) : null}

                  {statItems && (
                    <View style={styles.statsStrip}>
                      {statItems.map((stat) => (
                        <View key={stat.label} style={styles.statBox}>
                          <Text style={styles.statValue}>{stat.value ?? 0}</Text>
                          <Text style={styles.statLabel}>{stat.label}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Backup Action Buttons */}
                  <View style={styles.backupActionsRow}>
                    <TouchableOpacity
                      style={[styles.backupBtn, backingUp && styles.btnDisabled]}
                      onPress={handleBackupNow}
                      disabled={backingUp || restoring}
                      activeOpacity={0.8}
                    >
                      {backingUp ? (
                        <ActivityIndicator size="small" color={colors.textInverse} />
                      ) : (
                        <>
                          <Feather name="upload-cloud" size={14} color={colors.textInverse} style={{ marginRight: 6 }} />
                          <Text style={styles.backupBtnText}>Back Up Now</Text>
                        </>
                      )}
                    </TouchableOpacity>

                    {isOwner && (
                      <TouchableOpacity
                        style={[styles.restoreBtn, restoring && styles.btnDisabled]}
                        onPress={handleRestoreFromCloud}
                        disabled={backingUp || restoring}
                        activeOpacity={0.8}
                      >
                        {restoring ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <>
                            <Feather name="download-cloud" size={14} color={colors.primary} style={{ marginRight: 6 }} />
                            <Text style={styles.restoreBtnText}>Restore</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Copy JSON Offline Option (Owner Only - contains cost/financial snapshot) */}
                  {isOwner && (
                    <TouchableOpacity
                      style={styles.copyJsonRow}
                      onPress={handleCopyOfflineBackup}
                      activeOpacity={0.7}
                    >
                      <Feather name="copy" size={12} color={colors.textSecondary} style={{ marginRight: 5 }} />
                      <Text style={styles.copyJsonText}>Copy Offline JSON Backup (WhatsApp / Drive)</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Grouped Account & App Settings Card */}
                <Text style={styles.sectionLabel}>ACCOUNT & APP</Text>
                <View style={styles.settingsGroupCard}>
                  {/* Sales & Profit Reports (Owner Only) */}
                  {isOwner && navigation && (
                    <>
                      <TouchableOpacity
                        style={styles.settingRow}
                        onPress={() => {
                          closeModal();
                          navigation.navigate('ReportsScreen');
                        }}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.settingIconBox, styles.updateIconBox]}>
                          <Feather name="bar-chart-2" size={15} color={colors.primary} />
                        </View>
                        <View style={styles.settingTextCol}>
                          <Text style={styles.settingTitle}>Sales & Profit Reports</Text>
                          <Text style={styles.settingSub}>Daily cashbook, margins, returns & CSV export</Text>
                        </View>
                        <Feather name="chevron-right" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                      <View style={styles.rowDivider} />
                    </>
                  )}

                  {/* Manage Shop Team (Owner Only) */}
                  {isOwner && (
                    <>
                      <TouchableOpacity
                        style={styles.settingRow}
                        onPress={() => setTeamModalOpen(true)}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.settingIconBox, styles.updateIconBox]}>
                          <Feather name="users" size={15} color={colors.primary} />
                        </View>
                        <View style={styles.settingTextCol}>
                          <Text style={styles.settingTitle}>Manage Shop Team</Text>
                          <Text style={styles.settingSub}>Add or remove staff by Google email</Text>
                        </View>
                        <Feather name="chevron-right" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                      <View style={styles.rowDivider} />

                      <TouchableOpacity
                        style={styles.settingRow}
                        onPress={() => setTemplatesModalOpen(true)}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.settingIconBox, styles.updateIconBox]}>
                          <Feather name="message-square" size={15} color={colors.primary} />
                        </View>
                        <View style={styles.settingTextCol}>
                          <Text style={styles.settingTitle}>WhatsApp Templates</Text>
                          <Text style={styles.settingSub}>Customize ready, overdue & Khata messages</Text>
                        </View>
                        <Feather name="chevron-right" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                      <View style={styles.rowDivider} />
                    </>
                  )}

                  {/* Sync Shop Data Now */}
                  <TouchableOpacity
                    style={styles.settingRow}
                    onPress={handleSyncNow}
                    disabled={syncing}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.settingIconBox, styles.updateIconBox]}>
                      <Feather name="cloud" size={15} color={colors.primary} />
                    </View>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingTitle}>Sync Shop Data Now</Text>
                      <Text style={styles.settingSub}>Push pending changes across team devices</Text>
                    </View>
                    {syncing ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Feather name="chevron-right" size={16} color={colors.textMuted} />
                    )}
                  </TouchableOpacity>

                  <View style={styles.rowDivider} />

                  {/* Check for App Updates */}
                  <TouchableOpacity
                    style={styles.settingRow}
                    onPress={handleCheckForUpdates}
                    disabled={checkingForUpdate}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.settingIconBox, styles.updateIconBox]}>
                      <Feather name="refresh-cw" size={15} color={colors.primary} />
                    </View>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingTitle}>Check for App Updates</Text>
                      <Text style={styles.settingSub}>Verify if a newer release is available</Text>
                    </View>
                    {checkingForUpdate ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Feather name="chevron-right" size={16} color={colors.textMuted} />
                    )}
                  </TouchableOpacity>

                  <View style={styles.rowDivider} />

                  {/* Sign Out of Store */}
                  <TouchableOpacity
                    style={styles.settingRow}
                    onPress={handleSignOut}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.settingIconBox, styles.signOutIconBox]}>
                      <Feather name="log-out" size={15} color={colors.outOfStock} />
                    </View>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.signOutTitle}>Sign Out of Store</Text>
                      <Text style={styles.settingSub}>End current store session</Text>
                    </View>
                    <Feather name="chevron-right" size={16} color={colors.outOfStock} />
                  </TouchableOpacity>
                </View>

                {/* Compact Offline Assurance Footnote */}
                <View style={styles.footnoteRow}>
                  <Feather name="shield" size={12} color={colors.textMuted} style={{ marginRight: 5 }} />
                  <Text style={styles.footnoteText}>
                    100% offline-ready counter ops • Cloud-verified session
                  </Text>
                </View>
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
      <TeamManagementModal
        visible={teamModalOpen}
        onClose={() => setTeamModalOpen(false)}
      />
      <MessageTemplatesModal
        visible={templatesModalOpen}
        onClose={() => setTemplatesModalOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.floating,
  },
  scrollArea: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  titleArea: {
    flex: 1,
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeHeroCard: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 12,
  },
  storeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  storeIconWrapper: {
    width: 42,
    height: 42,
    borderRadius: borderRadius.md,
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  storeIdentityCol: {
    flex: 1,
    minWidth: 0,
  },
  storeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  storeNameText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  verifiedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inStock,
  },
  accountInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  accountEmail: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  backupCard: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 14,
  },
  subscriptionCard: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 12,
  },
  expiringSoonPill: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  expiringSoonPillText: {
    color: '#B45309',
  },
  backupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  backupHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backupTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  backupScheduleText: {
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.textSecondary,
    marginBottom: 8,
  },
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.inStock,
    marginRight: 4,
  },
  activePillText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  lastSyncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  backupStatusLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  backupStatusValue: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  backupErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    padding: 8,
    marginBottom: 8,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.outOfStockBg,
  },
  backupErrorText: {
    flex: 1,
    color: colors.outOfStock,
    fontSize: 10.5,
    lineHeight: 14,
  },
  statsStrip: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.sm,
    paddingVertical: 6,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  statLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 1,
  },
  backupActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  backupBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    height: 38,
    borderRadius: borderRadius.sm,
    ...shadows.card,
  },
  backupBtnText: {
    color: colors.textInverse,
    fontSize: 13,
    fontWeight: '700',
  },
  restoreBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    height: 38,
    borderRadius: borderRadius.sm,
  },
  restoreBtnText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  copyJsonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
  },
  copyJsonText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.7,
    marginBottom: 6,
    marginLeft: 2,
  },
  settingsGroupCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    overflow: 'hidden',
    marginBottom: 12,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  settingIconBox: {
    width: 34,
    height: 34,
    borderRadius: borderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  updateIconBox: {
    backgroundColor: colors.surfaceElevated,
  },
  signOutIconBox: {
    backgroundColor: colors.outOfStockBg,
  },
  settingTextCol: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  settingTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  signOutTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.outOfStock,
  },
  settingSub: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '500',
    marginTop: 1,
  },
  rowDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginLeft: 57,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  footnoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
  },
  footnoteText: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '500',
  },
});
