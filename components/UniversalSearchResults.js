import { Feather, FontAwesome5, Ionicons } from '@expo/vector-icons';
import React from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { formatIMEI } from '../utils/imei';
import { usePagination } from '../utils/pagination';
import { normalizeDigits } from '../utils/universalSearch';
import PaginationFooter from './PaginationFooter';

const PAGE_SIZE = 10;

const ENTITY_META = {
  open_repair: {
    label: 'OPEN REPAIR',
    icon: 'tool',
    color: colors.lowStock,
    bg: colors.lowStockBg,
    border: 'rgba(251, 191, 36, 0.35)',
  },
  closed_repair: {
    label: 'REPAIR',
    icon: 'tool',
    color: colors.accent,
    bg: 'rgba(148, 163, 184, 0.14)',
    border: colors.border,
  },
  open_enquiry: {
    label: 'OPEN ENQUIRY',
    icon: 'help-circle',
    color: '#60A5FA',
    bg: 'rgba(96, 165, 250, 0.14)',
    border: 'rgba(96, 165, 250, 0.35)',
  },
  closed_enquiry: {
    label: 'ENQUIRY',
    icon: 'help-circle',
    color: colors.accent,
    bg: 'rgba(148, 163, 184, 0.14)',
    border: colors.border,
  },
  customer: {
    label: 'CUSTOMER',
    icon: 'user',
    color: colors.inStock,
    bg: colors.inStockBg,
    border: colors.border,
  },
  item: {
    label: 'INVENTORY',
    icon: 'package',
    color: colors.primary,
    bg: 'rgba(226, 232, 240, 0.12)',
    border: colors.border,
  },
  device: {
    label: 'DEVICE',
    icon: 'smartphone',
    color: '#A78BFA',
    bg: 'rgba(167, 139, 250, 0.14)',
    border: colors.border,
  },
  sale: {
    label: 'SALE',
    icon: 'shopping-bag',
    color: colors.inStock,
    bg: colors.inStockBg,
    border: colors.border,
  },
};

function getCardPresentation(entry) {
  const { entityType, data } = entry;

  if (entityType === 'repairs') {
    const phone = data.customer_phone || data.phone || '';
    return {
      title: data.customer_name || data.name || 'Walk-in Customer',
      subtitle: `${data.device_model || 'Device'}${data.issue ? ` • ${data.issue}` : ''}`,
      metaLine: [
        `#${data.id}`,
        phone || null,
        data.imei ? `IMEI ${formatIMEI(data.imei)}` : null,
      ]
        .filter(Boolean)
        .join('  •  '),
      statusText: data.status || 'In Progress',
      statusColor:
        data.status === 'Ready for Delivery'
          ? colors.inStock
          : data.status === 'Delivered'
          ? colors.textSecondary
          : colors.lowStock,
      statusBg:
        data.status === 'Ready for Delivery'
          ? colors.inStockBg
          : data.status === 'Delivered'
          ? colors.surfaceElevated
          : colors.lowStockBg,
      phone,
    };
  }

  if (entityType === 'enquiries') {
    const phone = data.customer_phone || '';
    return {
      title: data.customer_name || 'Walk-in Enquiry',
      subtitle: `${data.device_model || 'General Enquiry'}${data.notes ? ` • ${data.notes}` : ''}`,
      metaLine: [
        phone || null,
        data.imei ? `IMEI ${formatIMEI(data.imei)}` : null,
        data.estimated_cost ? `Est. ₹${data.estimated_cost}` : null,
      ]
        .filter(Boolean)
        .join('  •  '),
      statusText: data.status || 'Open',
      statusColor: entry.priorityTier === 'open_enquiry' ? '#60A5FA' : colors.textSecondary,
      statusBg:
        entry.priorityTier === 'open_enquiry'
          ? 'rgba(96, 165, 250, 0.14)'
          : colors.surfaceElevated,
      phone,
    };
  }

  if (entityType === 'customers') {
    return {
      title: data.name || 'Unnamed Customer',
      subtitle: data.phone || data.alt_phone || 'No phone recorded',
      metaLine: [data.email || null, data.address || null, data.notes || null]
        .filter(Boolean)
        .join('  •  '),
      statusText: 'Profile',
      statusColor: colors.inStock,
      statusBg: colors.inStockBg,
      phone: data.phone || data.alt_phone || '',
    };
  }

  if (entityType === 'items') {
    const qty = Number(data.quantity || 0);
    const isOut = qty === 0;
    const isLow = qty > 0 && qty < 10;
    return {
      title: data.name || 'Inventory Item',
      subtitle: [data.brand, data.model, data.category].filter(Boolean).join(' • ') || 'Stock Item',
      metaLine: [
        data.selling_price != null ? `₹${data.selling_price}` : null,
        data.imei ? `IMEI ${formatIMEI(data.imei)}` : null,
        data.part_type || null,
      ]
        .filter(Boolean)
        .join('  •  '),
      statusText: isOut ? 'Out of Stock' : isLow ? `Low: ${qty}` : `Qty: ${qty}`,
      statusColor: isOut ? colors.outOfStock : isLow ? colors.lowStock : colors.inStock,
      statusBg: isOut ? colors.outOfStockBg : isLow ? colors.lowStockBg : colors.inStockBg,
      phone: '',
    };
  }

  if (entityType === 'devices') {
    return {
      title: [data.brand, data.model].filter(Boolean).join(' ') || 'Registered Device',
      subtitle: data.customer_name
        ? `Owner: ${data.customer_name}${data.customer_phone ? ` (${data.customer_phone})` : ''}`
        : 'Unassigned Device',
      metaLine: [
        data.imei ? `IMEI ${formatIMEI(data.imei)}` : null,
        data.serial_number ? `S/N ${data.serial_number}` : null,
        data.device_type || null,
      ]
        .filter(Boolean)
        .join('  •  '),
      statusText: data.device_type || 'Device',
      statusColor: '#A78BFA',
      statusBg: 'rgba(167, 139, 250, 0.14)',
      phone: data.customer_phone || '',
    };
  }

  // sales
  return {
    title: data.item_name || 'Sale Record',
    subtitle: `${data.customer_name || 'Walk-in Sale'} • Qty ${data.quantity || 1} • ₹${data.sold_price || 0}`,
    metaLine: [
      data.payment_mode || 'Cash',
      data.customer_phone || null,
      data.category || null,
    ]
      .filter(Boolean)
      .join('  •  '),
    statusText: `₹${data.sold_price || 0}`,
    statusColor: colors.inStock,
    statusBg: colors.inStockBg,
    phone: data.customer_phone || '',
  };
}

export default function UniversalSearchResults({
  query,
  results = [],
  onSelectResult,
  onCall,
  onWhatsApp,
  onCreateFromQuery,
}) {
  const digits = normalizeDigits(query);
  const canQuickCreate = digits.length >= 10;
  const {
    visibleItems: visibleResults,
    loadMore: loadMoreResults,
    reset: resetResultsPage,
  } = usePagination(results, {
    pageSize: PAGE_SIZE,
    resetDeps: [query, results],
  });

  const renderItem = ({ item: entry }) => {
    const meta = ENTITY_META[entry.priorityTier] || ENTITY_META.item;
    const card = getCardPresentation(entry);
    const hasPhone = normalizeDigits(card.phone).length >= 6;

    return (
      <TouchableOpacity
        style={[
          styles.card,
          { borderColor: meta.border },
          entry.isPriorityOpen && styles.priorityCard,
        ]}
        activeOpacity={0.78}
        onPress={() => onSelectResult(entry)}
      >
        <View style={styles.cardTopRow}>
          <View style={[styles.typeBadge, { backgroundColor: meta.bg }]}>
            <Feather name={meta.icon} size={11} color={meta.color} style={{ marginRight: 5 }} />
            <Text style={[styles.typeBadgeText, { color: meta.color }]}>{meta.label}</Text>
          </View>

          <View style={styles.topRightBadges}>
            {entry.matchReason ? (
              <View style={styles.matchPill}>
                <Text style={styles.matchPillText} numberOfLines={1}>
                  {entry.matchReason}
                </Text>
              </View>
            ) : null}
            <View style={[styles.statusBadge, { backgroundColor: card.statusBg }]}>
              <Text style={[styles.statusBadgeText, { color: card.statusColor }]}>
                {card.statusText}
              </Text>
            </View>
          </View>
        </View>

        <Text style={styles.title} numberOfLines={1}>
          {card.title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={2}>
          {card.subtitle}
        </Text>

        {card.metaLine ? (
          <Text style={styles.metaLine} numberOfLines={1}>
            {card.metaLine}
          </Text>
        ) : null}

        {hasPhone && (
          <View style={styles.quickActionRow}>
            <TouchableOpacity
              style={styles.quickBtn}
              onPress={() => onCall && onCall(card.phone)}
              activeOpacity={0.75}
            >
              <Ionicons name="call" size={12} color={colors.textPrimary} style={{ marginRight: 5 }} />
              <Text style={styles.quickBtnText}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.quickBtn, styles.quickBtnWa]}
              onPress={() => onWhatsApp && onWhatsApp(card.phone, card.title)}
              activeOpacity={0.75}
            >
              <FontAwesome5 name="whatsapp" size={12} color={colors.inStock} style={{ marginRight: 5 }} />
              <Text style={[styles.quickBtnText, { color: colors.inStock }]}>WhatsApp</Text>
            </TouchableOpacity>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <FlatList
      data={visibleResults}
      keyExtractor={(item) => item.uid}
      renderItem={renderItem}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.listContent}
      ListFooterComponent={
        <PaginationFooter
          visibleCount={visibleResults.length}
          totalCount={results.length}
          pageSize={PAGE_SIZE}
          itemLabel="Result"
          onLoadMore={loadMoreResults}
          onReset={resetResultsPage}
        />
      }
      ListEmptyComponent={
        <View style={styles.emptyBox}>
          <Feather name="search" size={32} color={colors.textMuted} style={{ marginBottom: 10 }} />
          <Text style={styles.emptyTitle}>No Matches Found</Text>
          <Text style={styles.emptySub}>
            Try another keyword, customer name, phone number, #token, or IMEI.
          </Text>
          {canQuickCreate && typeof onCreateFromQuery === 'function' && (
            <TouchableOpacity
              style={styles.quickCreateBtn}
              onPress={() => onCreateFromQuery(digits)}
              activeOpacity={0.85}
            >
              <Feather name="plus-circle" size={16} color={colors.textInverse} style={{ marginRight: 7 }} />
              <Text style={styles.quickCreateText}>
                New Entry for {digits.length >= 14 ? 'IMEI' : 'Phone'} {digits}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingTop: 8,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    padding: 13,
    marginBottom: 10,
    ...shadows.card,
  },
  priorityCard: {
    backgroundColor: '#1E2432',
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  topRightBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  matchPill: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 130,
  },
  matchPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 3,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  metaLine: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 6,
    fontWeight: '600',
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  quickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickBtnWa: {
    backgroundColor: colors.inStockBg,
    borderColor: 'rgba(52, 211, 153, 0.25)',
  },
  quickBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  quickCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: borderRadius.md,
    marginTop: 18,
  },
  quickCreateText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textInverse,
  },
});
