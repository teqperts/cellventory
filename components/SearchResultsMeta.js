import { Feather } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { borderRadius, colors, layout } from '../constants/theme';

/**
 * Compact search feedback & quick-suggestion strip rendered below SearchBar.
 * Shows active match count + clear button when searching, or quick suggestion
 * chips when query is empty.
 */
export default function SearchResultsMeta({
  query = '',
  count = 0,
  itemLabel = 'result',
  itemLabelPlural,
  suggestions = [],
  onSelectSuggestion,
  onClear,
  style,
}) {
  const trimmed = String(query || '').trim();
  const pluralLabel = itemLabelPlural || `${itemLabel}s`;

  if (trimmed.length > 0) {
    const label = count === 1 ? itemLabel : pluralLabel;
    return (
      <View style={[styles.activeRow, style]}>
        <View style={styles.countPill}>
          <Feather name="search" size={11} color={colors.primary} style={{ marginRight: 5 }} />
          <Text style={styles.countText}>
            {count} {label} found
          </Text>
        </View>
        {typeof onClear === 'function' && (
          <TouchableOpacity
            onPress={onClear}
            style={styles.clearPill}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityLabel="Clear search"
          >
            <Feather name="x" size={11} color={colors.textSecondary} style={{ marginRight: 3 }} />
            <Text style={styles.clearText}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  if (!suggestions || suggestions.length === 0) {
    return null;
  }

  return (
    <View style={[styles.suggestionsWrapper, style]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.suggestionsContent}
      >
        {suggestions.map((item) => (
          <TouchableOpacity
            key={item.query}
            style={styles.suggestionChip}
            onPress={() => onSelectSuggestion?.(item.query)}
            activeOpacity={0.75}
          >
            {item.icon ? (
              <Feather
                name={item.icon}
                size={11}
                color={colors.textSecondary}
                style={{ marginRight: 5 }}
              />
            ) : null}
            <Text style={styles.suggestionText}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  activeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
    paddingHorizontal: layout.screenPaddingH,
    marginBottom: 8,
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  clearPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  clearText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  suggestionsWrapper: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 8,
  },
  suggestionsContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingVertical: 2,
    gap: 6,
  },
  suggestionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  suggestionText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
