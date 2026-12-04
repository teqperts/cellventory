import { Feather, FontAwesome5 } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { formatTokenNumber } from '../database/Helper';
import { formatINR } from '../utils/customers';
import { formatIMEI } from '../utils/imei';
import StatusBadge from './StatusBadge';

function getAccentColor(item) {
  if (item.isOverdue) return colors.outOfStock;
  if (item.isDelivered) return colors.borderStrong;
  if (item.isReady) return colors.inStock;
  return colors.lowStock;
}

function getStatusTone(item) {
  if (item.isOverdue) return 'danger';
  if (item.isDelivered) return 'neutral';
  if (item.isReady) return 'success';
  return 'warning';
}

/**
 * Clean, scannable repair card with left status stripe, customer context,
 * financials, and one-tap status/communication actions.
 */
export default function RepairCard({
  item,
  onPress,
  onMarkReady,
  onDeliver,
  onCall,
  onWhatsApp,
  matchReason,
}) {
  const accentColor = getAccentColor(item);
  const statusTone = getStatusTone(item);
  const cleanPhone = String(item.customer?.phone || item.alt_phone || '').replace(/[^0-9]/g, '');
  const hasPhone = cleanPhone.length >= 6;
  const customerName = (item.customer?.name || '').trim();
  const displayPhone = (item.customer?.phone || item.alt_phone || '').trim();
  const hasFinancials = item.estimated_cost > 0 || item.advance_paid > 0;

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.75}
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`Open repair ${item.device_model || item.id}`}
    >
      <View style={[styles.accentStripe, { backgroundColor: accentColor }]} />

      <View style={styles.cardInner}>
        {/* Row 1: Device & Token + Status Badge */}
        <View style={styles.headerRow}>
          <View style={styles.iconBox}>
            <Feather name="tool" size={15} color={colors.primary} />
          </View>

          <View style={styles.titleCol}>
            <Text style={styles.deviceName} numberOfLines={1}>
              {item.device_model || 'Repair Device'}
            </Text>
            <View style={styles.tokenRow}>
              <Text style={styles.tokenText}>{formatTokenNumber(item.id)}</Text>
              {customerName ? (
                <Text style={styles.customerInline} numberOfLines={1}>
                  {' '}· {customerName}
                </Text>
              ) : null}
            </View>
          </View>

          <StatusBadge label={item.isOverdue ? 'Overdue' : item.status} tone={statusTone} />
        </View>

        {/* Row 2: Issue + Metadata */}
        {(item.issue || item.delivery_date || item.imei) && (
          <View style={styles.summaryWell}>
            {item.issue ? (
              <Text style={styles.issueText} numberOfLines={2}>
                {item.issue}
              </Text>
            ) : null}

            {(item.delivery_date || item.imei) && (
              <View style={styles.metaRow}>
                {item.delivery_date ? (
                  <View style={styles.metaItem}>
                    <Feather
                      name="calendar"
                      size={11}
                      color={item.isOverdue ? colors.outOfStock : colors.textMuted}
                    />
                    <Text style={[styles.metaText, item.isOverdue && styles.overdueText]}>
                      {item.isOverdue ? `Overdue ${item.delivery_date}` : `Due ${item.delivery_date}`}
                    </Text>
                  </View>
                ) : null}

                {item.imei ? (
                  <View style={styles.metaItem}>
                    <Feather name="hash" size={11} color={colors.textMuted} />
                    <Text style={styles.metaText}>{formatIMEI(item.imei)}</Text>
                  </View>
                ) : null}
              </View>
            )}
          </View>
        )}

        {/* Row 3: Financials */}
        {hasFinancials && (
          <View style={styles.financialRow}>
            <Text style={styles.financialBreakdown}>
              Est. {formatINR(item.estimated_cost)} · Paid {formatINR(item.receivedAmount)}
            </Text>
            {item.isDelivered ? (
              <View style={styles.settledBadge}>
                <Text style={styles.settledText}>Collected {formatINR(item.receivedAmount)}</Text>
              </View>
            ) : item.balanceDue > 0 ? (
              <View style={styles.dueBadge}>
                <Text style={styles.dueText}>Due {formatINR(item.balanceDue)}</Text>
              </View>
            ) : (
              <View style={styles.settledBadge}>
                <Text style={styles.settledText}>Paid in full</Text>
              </View>
            )}
          </View>
        )}

        {matchReason ? (
          <View style={styles.matchPill}>
            <Feather name="search" size={10} color={colors.primary} style={{ marginRight: 4 }} />
            <Text style={styles.matchPillText}>{matchReason}</Text>
          </View>
        ) : null}

        {/* Row 4: Quick Actions */}
        <View style={styles.actionsRow}>
          {!item.isDelivered && !item.isReady && onMarkReady && (
            <TouchableOpacity
              style={styles.actionBtnPrimary}
              onPress={() => onMarkReady(item)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Mark ${item.device_model || 'repair'} ready for delivery`}
            >
              <Feather name="check-circle" size={12} color={colors.textInverse} style={styles.btnIcon} />
              <Text style={styles.actionBtnPrimaryText}>Mark Ready</Text>
            </TouchableOpacity>
          )}

          {!item.isDelivered && item.isReady && onDeliver && (
            <TouchableOpacity
              style={styles.actionBtnDeliver}
              onPress={() => onDeliver(item)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Mark ${item.device_model || 'repair'} delivered`}
            >
              <Feather name="package" size={12} color={colors.inStock} style={styles.btnIcon} />
              <Text style={styles.actionBtnDeliverText}>Deliver</Text>
            </TouchableOpacity>
          )}

          {hasPhone && onCall && (
            <TouchableOpacity
              style={styles.actionBtnNeutral}
              onPress={() => onCall(displayPhone)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Call ${customerName || 'customer'}`}
            >
              <Feather name="phone" size={12} color={colors.primary} style={styles.btnIcon} />
              <Text style={styles.actionBtnNeutralText}>Call</Text>
            </TouchableOpacity>
          )}

          {hasPhone && onWhatsApp && (
            <TouchableOpacity
              style={styles.actionBtnWa}
              onPress={() => onWhatsApp(displayPhone, item)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`WhatsApp ${customerName || 'customer'}`}
            >
              <FontAwesome5 name="whatsapp" size={12} color={colors.inStock} style={styles.btnIcon} />
              <Text style={styles.actionBtnWaText}>WhatsApp</Text>
            </TouchableOpacity>
          )}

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
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: layout.cardGap,
    overflow: 'hidden',
    ...shadows.card,
  },
  accentStripe: {
    width: 3.5,
  },
  cardInner: {
    flex: 1,
    padding: layout.cardPadding,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: borderRadius.full,
    backgroundColor: colors.teqpertsLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
  },
  deviceName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  tokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  tokenText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  customerInline: {
    flex: 1,
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  summaryWell: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  issueText: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    marginTop: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  overdueText: {
    color: colors.outOfStock,
    fontWeight: '700',
  },
  financialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  financialBreakdown: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  dueBadge: {
    backgroundColor: colors.outOfStockBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  dueText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.outOfStock,
  },
  settledBadge: {
    backgroundColor: colors.inStockBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  settledText: {
    fontSize: 10.5,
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
  actionBtnDeliver: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 11,
    height: 30,
    borderRadius: borderRadius.sm,
  },
  actionBtnDeliverText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.inStock,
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
