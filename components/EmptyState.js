import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors } from '../constants/theme';

/**
 * Standardized empty list state across all main screens.
 */
export default function EmptyState({
  icon = 'inbox',
  iconColor = colors.textMuted,
  title,
  subtitle,
  style,
}) {
  return (
    <View style={[styles.container, style]}>
      <Feather name={icon} size={42} color={iconColor} />
      {Boolean(title) && <Text style={styles.title}>{title}</Text>}
      {Boolean(subtitle) && <Text style={styles.subtitle}>{subtitle}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  title: {
    marginTop: 12,
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 5,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
