import { Feather, FontAwesome5 } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { borderRadius, colors, shadows } from '../constants/theme';
import { formatINR } from '../utils/customers';
import StatusBadge from './StatusBadge';

function getAccentColor(item) {
  if (item.hasOverdue) return colors.outOfStock;
  if (item.hasReady) return colors.inStock;
  if (item.activeCount > 0 || item.hasOpenEnquiry) return colors.lowStock;
  if (item.balanceDue > 0) return colors.outOfStock;
  return colors.borderStrong;
}

/**
 * Clean, scannable customer list card with left status stripe,
 * compact repair/purchase/enquiry summary, and quiet action bar.
 */
export default function CustomerCard({
  item,
  onPress,
  onCall,
  onWhatsApp,
  onAddPhone,
  onOpenRepair,
  onConvertInquiry,
  matchReason,
}) {
  const cleanPh = String(item.phone || '').replace(/[^0-9]/g, '');
  const hasPhone = cleanPh.length >= 6;
  const hasOpenRepair = !item.isInquiry && item.activeCount > 0;
  const accentColor = getAccentColor(item);

  const hasSummaryContent = Boolean(
    item.displayDevice ||
      item.balanceDue > 0 ||
      item.totalEstimated > 0 ||
      item.purchaseCount > 0 ||
      item.hasOpenEnquiry
  );

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.75}
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`Open customer ${item.name || 'Customer'}`}
    >
      <View style={[styles.accentStripe, { backgroundColor: accentColor }]} />

      <View style={styles.cardInner}>
        {/* Row 1: Identity & Status */}
        <View style={styles.headerRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {item.name?.trim()?.charAt(0).toUpperCase() || 'C'}
            </Text>
          </View>

          <View style={styles.identityCol}>
            <View style={styles.nameRow}>
              <Text style={styles.customerName} numberOfLines={1}>
                {item.name || 'Unnamed Customer'}
              </Text>
              {item.activeCount > 1 && (
                <View style={styles.countPill}>
                  <Text style={styles.countPillText}>{item.activeCount} Active</Text>
                </View>
              )}
              {item.hasOpenEnquiry && item.statusCategory !== 'open_enquiry' && (
                <View style={styles.enquiryHighlightPill}>
                  <Text style={styles.enquiryHighlightText}>
                    {item.openEnquiryCount > 1
                      ? `${item.openEnquiryCount} Enquiries`
                      : 'Open Enquiry'}
                  </Text>
                </View>
              )}
            </View>
            <Text style={styles.customerPhone} numberOfLines={1}>
              {item.phone || 'No phone number'}
            </Text>
          </View>

          <StatusBadge
            label={item.statusLabel || 'Saved'}
            tone={item.statusTone || 'neutral'}
          />
        </View>

        {/* Row 2: Compact Device / Enquiry / Purchase / Khata Summary */}
        {hasSummaryContent && (
          <View style={styles.summaryRow}>
            <View style={styles.summaryLeft}>
              {item.displayDevice ? (
                <View style={styles.summaryLine}>
                  <Feather
                    name={item.isInquiry ? 'help-circle' : 'smartphone'}
                    size={12}
                    color={item.isInquiry ? colors.lowStock : colors.textSecondary}
                    style={styles.summaryIcon}
                  />
                  <Text style={styles.summaryText} numberOfLines={1}>
                    {item.displayDevice}
                    {item.displayIssue ? ` · ${item.displayIssue}` : ''}
                  </Text>
                </View>
              ) : item.purchaseCount > 0 ? (
                <View style={styles.summaryLine}>
                  <Feather
                    name="shopping-bag"
                    size={12}
                    color={colors.textSecondary}
                    style={styles.summaryIcon}
                  />
                  <Text style={styles.summaryText} numberOfLines={1}>
                    {item.purchaseCount}{' '}
                    {item.purchaseCount === 1 ? 'Purchase' : 'Purchases'} ·{' '}
                    {formatINR(item.totalSpent)}
                  </Text>
                </View>
              ) : null}

              {(item.displayDueDate || (item.displayDevice && item.purchaseCount > 0)) && (
                <View style={styles.metaSubRow}>
                  {item.displayDueDate ? (
                    <Text
                      style={[
                        styles.metaSubText,
                        item.hasOverdue && styles.metaSubTextOverdue,
                      ]}
                      numberOfLines={1}
                    >
                      {item.hasOverdue
                        ? `Overdue (${item.displayDueDate})`
                        : `Due ${item.displayDueDate}`}
                    </Text>
                  ) : null}
                  {item.displayDevice && item.purchaseCount > 0 ? (
                    <Text style={styles.metaSubText} numberOfLines={1}>
                      {item.purchaseCount}{' '}
                      {item.purchaseCount === 1 ? 'Purchase' : 'Purchases'}
                    </Text>
                  ) : null}
                </View>
              )}
            </View>

            {item.balanceDue > 0 ? (
              <View style={styles.khataDueBadge}>
                <Text style={styles.khataDueText}>Due {formatINR(item.balanceDue)}</Text>
              </View>
            ) : item.totalEstimated > 0 ? (
              <View style={styles.khataPaidBadge}>
                <Text style={styles.khataPaidText}>Paid</Text>
              </View>
            ) : null}
          </View>
        )}

        {matchReason ? (
          <View style={styles.matchPill}>
            <Feather name="search" size={10} color={colors.primary} style={{ marginRight: 4 }} />
            <Text style={styles.matchPillText}>{matchReason}</Text>
          </View>
        ) : null}

        {/* Row 3: Quiet Action Bar */}
        <View style={styles.actionsRow}>
          {hasPhone ? (
            <>
              <TouchableOpacity
                style={styles.actionBtnNeutral}
                onPress={() => onCall(item.phone)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Feather name="phone" size={12} color={colors.primary} style={styles.btnIcon} />
                <Text style={styles.actionBtnNeutralText}>Call</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtnWa}
                onPress={() => onWhatsApp(item.name, item.phone, item.displayDevice)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <FontAwesome5
                  name="whatsapp"
                  size={13}
                  color={colors.inStock}
                  style={styles.btnIcon}
                />
                <Text style={styles.actionBtnWaText}>WhatsApp</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={styles.actionBtnNeutral}
              onPress={() => onAddPhone(item)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Feather name="phone" size={12} color={colors.primary} style={styles.btnIcon} />
              <Text style={styles.actionBtnNeutralText}>+ Add Phone</Text>
            </TouchableOpacity>
          )}

          {item.isInquiry ? (
            <TouchableOpacity
              style={styles.actionBtnPrimary}
              onPress={() => onConvertInquiry(item)}
              activeOpacity={0.8}
            >
              <Feather name="tool" size={12} color={colors.textInverse} style={styles.btnIcon} />
              <Text style={styles.actionBtnPrimaryText}>Convert</Text>
            </TouchableOpacity>
          ) : hasOpenRepair ? (
            <TouchableOpacity
              style={styles.actionBtnSecondary}
              onPress={() => onOpenRepair(item)}
              activeOpacity={0.8}
            >
              <Text style={styles.actionBtnSecondaryText}>View Repair</Text>
            </TouchableOpacity>
          ) : null}

          <View style={styles.chevronWrap}>
            <Feather name="chevron-right" size={16} color={colors.textMuted} />
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.card,
  },
  accentStripe: {
    width: 3,
  },
  cardInner: {
    flex: 1,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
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
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  customerName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  countPill: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  countPillText: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.primary,
  },
  enquiryHighlightPill: {
    backgroundColor: colors.lowStockBg,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.lowStock,
  },
  enquiryHighlightText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.lowStock,
  },
  customerPhone: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
    marginTop: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  summaryLeft: {
    flex: 1,
  },
  summaryLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryIcon: {
    marginRight: 6,
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
    flex: 1,
  },
  metaSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 3,
    paddingLeft: 18,
  },
  metaSubText: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '500',
  },
  metaSubTextOverdue: {
    color: colors.outOfStock,
    fontWeight: '700',
  },
  khataDueBadge: {
    backgroundColor: colors.outOfStockBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  khataDueText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.outOfStock,
  },
  khataPaidBadge: {
    backgroundColor: colors.inStockBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  khataPaidText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.inStock,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 8,
  },
  btnIcon: {
    marginRight: 5,
  },
  actionBtnNeutral: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: borderRadius.sm,
  },
  actionBtnNeutralText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  actionBtnWa: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: borderRadius.sm,
  },
  actionBtnWaText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inStock,
  },
  actionBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 11,
    height: 30,
    borderRadius: borderRadius.sm,
  },
  actionBtnPrimaryText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textInverse,
  },
  actionBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: borderRadius.sm,
  },
  actionBtnSecondaryText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  chevronWrap: {
    marginLeft: 'auto',
    paddingLeft: 4,
  },
  matchPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 8,
  },
  matchPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
});
