import { Feather } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { borderRadius, colors, shadows } from '../constants/theme';

export default function ShopInviteModal({
  visible,
  invite,
  currentShopName,
  busy = false,
  progressText = '',
  error = '',
  onAccept,
  onDecline,
}) {
  if (!invite) return null;

  const targetShopName = invite.shopName || 'this shop';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy && typeof onDecline === 'function') {
          onDecline();
        }
      }}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconBadge}>
            <Feather name="users" size={24} color={colors.textInverse} />
          </View>

          <Text style={styles.title}>Shop Invitation</Text>
          <Text style={styles.subtitle}>
            You are invited to join <Text style={styles.highlight}>{targetShopName}</Text>. Do you
            want to join?
          </Text>

          <View style={styles.infoBox}>
            <Feather name="shield" size={16} color={colors.inStock} style={styles.infoIcon} />
            <Text style={styles.infoText}>
              {currentShopName
                ? `Your data in ${currentShopName} will be backed up to the cloud first. `
                : 'Your current shop data will be backed up to the cloud first. '}
              Only after the backup succeeds will this device switch to {targetShopName} and
              restore its data.
            </Text>
          </View>

          {busy ? (
            <View style={styles.progressRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.progressText}>
                {progressText || 'Backing up and switching shops...'}
              </Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBox}>
              <Feather name="alert-circle" size={16} color={colors.outOfStock} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.button, styles.declineButton, busy && styles.disabledButton]}
              onPress={onDecline}
              disabled={busy}
            >
              <Text style={styles.declineText}>Decline</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, styles.acceptButton, busy && styles.disabledButton]}
              onPress={onAccept}
              disabled={busy}
            >
              <Text style={styles.acceptText}>{error ? 'Retry Backup & Join' : 'Backup & Join'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 22,
    ...shadows.floating,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 16,
  },
  highlight: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 16,
  },
  infoIcon: {
    marginTop: 2,
    marginRight: 10,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 14,
  },
  progressText: {
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.outOfStockBg,
    borderRadius: borderRadius.md,
    padding: 10,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.outOfStock,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineButton: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  acceptButton: {
    backgroundColor: colors.primary,
  },
  disabledButton: {
    opacity: 0.55,
  },
  declineText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  acceptText: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '700',
  },
});
