import React from 'react';
import { StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { borderRadius, colors, layout, shadows } from '../constants/theme';

/**
 * Standardized 46px search bar with clear button and optional IMEI/barcode scanner button.
 */
export default function SearchBar({
  value,
  onChangeText,
  placeholder = 'Search...',
  onScanPress,
  scanAccessibilityLabel = 'Scan Barcode or IMEI',
  containerStyle,
  autoCorrect = false,
  ...inputProps
}) {
  return (
    <View style={[styles.container, containerStyle]}>
      <Feather name="search" size={16} color={colors.textMuted} style={styles.searchIcon} />
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChangeText}
        autoCorrect={autoCorrect}
        clearButtonMode="while-editing"
        returnKeyType="search"
        {...inputProps}
      />
      {Boolean(value) && (
        <TouchableOpacity
          onPress={() => onChangeText('')}
          style={styles.clearBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel="Clear search"
        >
          <Feather name="x-circle" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      )}
      {typeof onScanPress === 'function' && (
        <TouchableOpacity
          style={styles.scanBtn}
          onPress={onScanPress}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityLabel={scanAccessibilityLabel}
        >
          <Feather name="camera" size={16} color={colors.primary} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: 12,
    paddingRight: 8,
    height: layout.searchBarHeight,
    ...shadows.card,
  },
  searchIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
    paddingVertical: 0,
    height: '100%',
  },
  clearBtn: {
    padding: 6,
  },
  scanBtn: {
    width: 32,
    height: 32,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
});
