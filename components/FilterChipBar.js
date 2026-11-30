import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { borderRadius, colors, layout } from '../constants/theme';

/**
 * Standardized horizontal pill filter bar with optional count badges.
 */
export default function FilterChipBar({
  filters = [],
  activeId,
  onSelect,
  style,
  contentContainerStyle,
}) {
  return (
    <View style={[styles.wrapper, style]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, contentContainerStyle]}
      >
        {filters.map((filter) => {
          const isSelected = activeId === filter.id;
          const hasCount = typeof filter.count === 'number';
          return (
            <TouchableOpacity
              key={filter.id}
              style={[styles.chip, isSelected && styles.chipActive]}
              onPress={() => onSelect(filter.id)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
            >
              <Text style={[styles.label, isSelected && styles.labelActive]}>{filter.label}</Text>
              {hasCount && (
                <View style={[styles.countBadge, isSelected && styles.countBadgeActive]}>
                  <Text style={[styles.countText, isSelected && styles.countTextActive]}>
                    {filter.count}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexGrow: 0,
    marginBottom: 10,
  },
  scrollContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingVertical: 2,
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  labelActive: {
    color: colors.textInverse,
  },
  countBadge: {
    minWidth: 20,
    height: 18,
    marginLeft: 6,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.full,
    backgroundColor: colors.surfaceSubtle,
  },
  countBadgeActive: {
    backgroundColor: 'rgba(15, 19, 26, 0.16)',
  },
  countText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textSecondary,
  },
  countTextActive: {
    color: colors.textInverse,
  },
});
