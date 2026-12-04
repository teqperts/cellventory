import { Feather } from '@expo/vector-icons';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { borderRadius, colors, shadows } from '../constants/theme';

/**
 * Reusable incremental pagination footer ("Next N ..." + "Back to Latest N").
 */
export default function PaginationFooter({
  visibleCount,
  totalCount,
  pageSize = 10,
  itemLabel = 'Item',
  itemLabelPlural,
  onLoadMore,
  onReset,
  compact = false,
}) {
  const remainingCount = Math.max(0, totalCount - visibleCount);
  const nextBatchCount = Math.min(pageSize, remainingCount);
  const isExpanded = visibleCount > pageSize;

  if (totalCount === 0 || (remainingCount === 0 && !isExpanded)) {
    return null;
  }

  const pluralLabel = itemLabelPlural || `${itemLabel}s`;
  const batchLabel = nextBatchCount === 1 ? itemLabel : pluralLabel;

  return (
    <View style={[styles.paginationFooter, compact && styles.paginationFooterCompact]}>
      {remainingCount > 0 && (
        <TouchableOpacity
          style={[styles.nextButton, compact && styles.nextButtonCompact]}
          onPress={onLoadMore}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Load next ${nextBatchCount} ${batchLabel}`}
        >
          <Text style={[styles.nextButtonText, compact && styles.nextButtonTextCompact]}>
            Next {nextBatchCount} {batchLabel} ({remainingCount} remaining)
          </Text>
          <Feather name="chevron-down" size={compact ? 13 : 15} color={colors.textInverse} />
        </TouchableOpacity>
      )}

      {isExpanded && (
        <TouchableOpacity
          style={styles.resetPageBtn}
          onPress={onReset}
          activeOpacity={0.75}
          accessibilityRole="button"
        >
          <Text style={styles.resetPageText}>Back to Latest {pageSize}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  paginationFooter: {
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 12,
    gap: 10,
  },
  paginationFooterCompact: {
    paddingTop: 8,
    paddingBottom: 4,
    gap: 6,
  },
  nextButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: borderRadius.full,
    ...shadows.card,
  },
  nextButtonCompact: {
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  nextButtonText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textInverse,
  },
  nextButtonTextCompact: {
    fontSize: 12,
  },
  resetPageBtn: {
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  resetPageText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
});
