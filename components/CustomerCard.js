import { Feather } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { borderRadius, colors, shadows } from '../constants/theme';

/**
 * Minimal customer list card displaying only customer name and phone number.
 * Tapping opens the full Customer Profile.
 */
export default function CustomerCard({ item, onPress }) {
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
      </View>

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
});
