import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { borderRadius, colors } from '../constants/theme';

const TONE_STYLES = {
  warning: {
    container: { backgroundColor: colors.lowStockBg, borderColor: colors.borderStrong },
    text: { color: colors.lowStock },
  },
  success: {
    container: { backgroundColor: colors.inStockBg, borderColor: colors.borderStrong },
    text: { color: colors.inStock },
  },
  danger: {
    container: { backgroundColor: colors.outOfStockBg, borderColor: colors.borderStrong },
    text: { color: colors.outOfStock },
  },
  neutral: {
    container: { backgroundColor: colors.surfaceElevated, borderColor: colors.border },
    text: { color: colors.textSecondary },
  },
};

/**
 * Standardized pill status badge used across list cards.
 */
export default function StatusBadge({ label, tone = 'neutral', style, textStyle }) {
  const palette = TONE_STYLES[tone] || TONE_STYLES.neutral;
  return (
    <View style={[styles.badge, palette.container, style]}>
      <Text style={[styles.text, palette.text, textStyle]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    borderWidth: 1,
  },
  text: {
    fontSize: 10,
    fontWeight: '800',
  },
});
