import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { borderRadius, colors, shadows } from '../constants/theme';
import { formatINR } from '../utils/customers';

/**
 * Customer list card displaying name, phone, at-a-glance status/due badges,
 * and a 1-tap Call shortcut. Tapping the card opens the full Customer Profile.
 */
export default function CustomerCard({ item, onPress, onCall }) {
  const cleanPhone = String(item.phone || '').replace(/[^0-9]/g, '');
  const hasPhone = cleanPhone.length >= 6;
  const balanceDue = Number(item.balanceDue) || 0;
  const activeCount = Number(item.activeCount) || 0;
  const openEnquiryCount = Number(item.openEnquiryCount) || 0;

  const handleCallPress = (e) => {
    e?.stopPropagation?.();
    if (!hasPhone) return;
    if (typeof onCall === 'function') {
      onCall(item.phone, item);
      return;
    }
    Linking.openURL(`tel:${item.phone}`).catch(() => {
      Alert.alert('Unable to Dial', 'Could not open phone dialer on this device.');
    });
  };

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.75}
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`Open customer ${item.name || 'Customer'}`}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>
          {item.name?.trim()?.charAt(0).toUpperCase() || 'C'}
        </Text>
      </View>

      <View style={styles.identityCol}>
        <Text style={styles.customerName} numberOfLines={1}>
          {item.name || 'Unnamed Customer'}
        </Text>
        <Text style={styles.customerPhone} numberOfLines={1}>
          {item.phone || 'No phone number'}
        </Text>
        {(balanceDue > 0 || activeCount > 0 || openEnquiryCount > 0) && (
          <View style={styles.badgesRow}>
            {balanceDue > 0 && (
              <View style={[styles.badge, styles.badgeDue]}>
                <Text style={[styles.badgeText, styles.badgeTextDue]}>
                  {formatINR(balanceDue)} Due
                </Text>
              </View>
            )}
            {activeCount > 0 && (
              <View
                style={[
                  styles.badge,
                  item.hasOverdue
                    ? styles.badgeDue
                    : item.hasReady
                    ? styles.badgeReady
                    : styles.badgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    item.hasOverdue
                      ? styles.badgeTextDue
                      : item.hasReady
                      ? styles.badgeTextReady
                      : styles.badgeTextActive,
                  ]}
                >
                  {activeCount} {activeCount === 1 ? 'Job' : 'Jobs'}
                </Text>
              </View>
            )}
            {openEnquiryCount > 0 && (
              <View style={[styles.badge, styles.badgeActive]}>
                <Text style={[styles.badgeText, styles.badgeTextActive]}>
                  {openEnquiryCount} {openEnquiryCount === 1 ? 'Enquiry' : 'Enquiries'}
                </Text>
              </View>
            )}
          </View>
        )}
      </View>

      {hasPhone && (
        <TouchableOpacity
          style={styles.callBtn}
          onPress={handleCallPress}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Call ${item.name || 'customer'}`}
        >
          <Feather name="phone" size={15} color={colors.primary} />
        </TouchableOpacity>
      )}

      <Feather name="chevron-right" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primary,
  },
  identityCol: {
    flex: 1,
    marginRight: 8,
  },
  customerName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  customerPhone: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
    marginTop: 2,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  badgeDue: {
    backgroundColor: colors.outOfStockBg,
  },
  badgeReady: {
    backgroundColor: colors.inStockBg,
  },
  badgeActive: {
    backgroundColor: colors.lowStockBg,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  badgeTextDue: {
    color: colors.outOfStock,
  },
  badgeTextReady: {
    color: colors.inStock,
  },
  badgeTextActive: {
    color: colors.lowStock,
  },
  callBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
});
