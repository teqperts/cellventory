// screens/ReportsScreen.js
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import StatusBadge from '../components/StatusBadge';
import { borderRadius, colors, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import { getSalesAndProfitReport, returnOrVoidSale } from '../database/Helper';
import { formatINR } from '../utils/customers';

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'all', label: 'All Time' },
];

function getRangeBounds(rangeId) {
  if (rangeId === 'all') return { startIso: '', endIso: '' };
  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  const start = new Date(now);
  if (rangeId === '7d') {
    start.setDate(start.getDate() - 6);
  } else if (rangeId === '30d') {
    start.setDate(start.getDate() - 29);
  }
  start.setHours(0, 0, 0, 0);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export default function ReportsScreen() {
  const navigation = useNavigation();
  const { isOwner, shopName, dataVersion } = useShop();

  const [range, setRange] = useState('today');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [report, setReport] = useState({
    sales: [],
    repairPayments: [],
    deliveredRepairs: [],
    summary: {
      totalRevenue: 0,
      salesRevenue: 0,
      totalRepairRevenue: 0,
      salesCost: 0,
      totalPartsCost: 0,
      grossProfit: 0,
      activeSalesCount: 0,
      returnedSalesCount: 0,
      deliveredRepairsCount: 0,
      byMode: { Cash: 0, UPI: 0, Card: 0, Khata: 0 },
    },
  });

  const loadReport = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const bounds = getRangeBounds(range);
      const data = await getSalesAndProfitReport(bounds);
      setReport(data);
    } catch (err) {
      console.error('Failed to load reports:', err);
      Alert.alert('Error', 'Could not load sales and profit report.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isOwner, range]);

  useFocusEffect(
    useCallback(() => {
      loadReport();
    }, [loadReport, dataVersion])
  );

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return report.sales || [];
    return (report.sales || []).filter((s) =>
      [s.item_name, s.customer_name, s.customer_phone, s.payment_mode, s.bill_id]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [report.sales, search]);

  const handleVoidSale = (sale) => {
    Alert.alert(
      'Return / Void Sale',
      `Return ${sale.quantity || 1}x ${sale.item_name} (${formatINR((Number(sale.sold_price) || 0) * (Number(sale.quantity) || 1))}) and restore stock to inventory?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Return & Restore Stock',
          style: 'destructive',
          onPress: async () => {
            try {
              await returnOrVoidSale(sale.id, 'Returned via Reports');
              await loadReport();
              Alert.alert('Returned', 'Sale marked as returned and stock restored.');
            } catch (err) {
              Alert.alert('Error', err?.message || 'Unable to return sale.');
            }
          },
        },
      ]
    );
  };

  const handleCopyCsv = async () => {
    const header = 'Date,Type,Bill/Ref,Item/Details,Qty,Amount,PaymentMode,Customer,Status';
    const saleRows = (report.sales || []).map((s) => {
      const qty = Number(s.quantity) || 1;
      const amt = (Number(s.sold_price) || 0) * qty;
      return [
        (s.created_at || '').slice(0, 10),
        'Sale',
        s.bill_id || `SALE-${s.id}`,
        `"${String(s.item_name || '').replace(/"/g, '""')}"`,
        qty,
        amt,
        s.payment_mode || 'Cash',
        `"${String(s.customer_name || 'Walk-in').replace(/"/g, '""')}"`,
        s.status || 'Completed',
      ].join(',');
    });
    const payRows = (report.repairPayments || []).map((p) =>
      [
        (p.created_at || '').slice(0, 10),
        'RepairPayment',
        p.repair_id ? `TK-${String(p.repair_id).padStart(4, '0')}` : `PAY-${p.id}`,
        `"${String(p.device_model || p.notes || 'Repair').replace(/"/g, '""')}"`,
        1,
        Number(p.amount) || 0,
        p.payment_mode || 'Cash',
        `"${String(p.customer_name || 'Customer').replace(/"/g, '""')}"`,
        'Completed',
      ].join(',')
    );
    const csv = [header, ...saleRows, ...payRows].join('\n');
    await Clipboard.setStringAsync(csv);
    Alert.alert('CSV Copied', `Sales & cashbook CSV for ${shopName || 'Store'} copied to clipboard.`);
  };

  if (!isOwner) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.navBar}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Feather name="arrow-left" size={22} color={colors.primary} />
          </TouchableOpacity>
          <Text style={styles.navTitle}>Sales & Profit Reports</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={styles.restrictedBox}>
          <Feather name="lock" size={34} color={colors.textMuted} style={{ marginBottom: 12 }} />
          <Text style={styles.restrictedTitle}>Owner Access Only</Text>
          <Text style={styles.restrictedSub}>
            Financial reports, profit margins, and cashbook analytics are restricted to the shop owner.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const { summary } = report;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Feather name="arrow-left" size={22} color={colors.primary} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>Sales & Profit Reports</Text>
        <TouchableOpacity onPress={handleCopyCsv} style={styles.csvBtn} accessibilityLabel="Export CSV">
          <Feather name="download" size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadReport();
            }}
            colors={[colors.primary]}
          />
        }
      >
        {/* Date Range Chips */}
        <View style={styles.rangeRow}>
          {RANGES.map((r) => {
            const active = range === r.id;
            return (
              <TouchableOpacity
                key={r.id}
                style={[styles.rangeChip, active && styles.rangeChipActive]}
                onPress={() => setRange(r.id)}
              >
                <Text style={[styles.rangeChipText, active && styles.rangeChipTextActive]}>
                  {r.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 40 }} />
        ) : (
          <>
            {/* Top Revenue & Profit Hero */}
            <View style={styles.heroCard}>
              <View style={styles.heroTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroLabel}>Total Revenue</Text>
                  <Text style={styles.heroValue}>{formatINR(summary.totalRevenue)}</Text>
                </View>
                <View style={styles.profitCol}>
                  <Text style={styles.heroLabel}>Est. Gross Profit</Text>
                  <Text
                    style={[
                      styles.profitValue,
                      { color: summary.grossProfit >= 0 ? colors.inStock : colors.outOfStock },
                    ]}
                  >
                    {formatINR(summary.grossProfit)}
                  </Text>
                </View>
              </View>

              <View style={styles.splitRow}>
                <View style={styles.splitCell}>
                  <Text style={styles.splitLabel}>Item Sales ({summary.activeSalesCount})</Text>
                  <Text style={styles.splitValue}>{formatINR(summary.salesRevenue)}</Text>
                </View>
                <View style={styles.splitDivider} />
                <View style={styles.splitCell}>
                  <Text style={styles.splitLabel}>Repairs ({summary.deliveredRepairsCount})</Text>
                  <Text style={styles.splitValue}>{formatINR(summary.totalRepairRevenue)}</Text>
                </View>
                <View style={styles.splitDivider} />
                <View style={styles.splitCell}>
                  <Text style={styles.splitLabel}>COGS + Parts</Text>
                  <Text style={styles.splitValue}>
                    {formatINR(summary.salesCost + summary.totalPartsCost)}
                  </Text>
                </View>
              </View>
            </View>

            {/* Payment Mode Breakdown */}
            <View style={styles.modesCard}>
              <Text style={styles.sectionTitle}>Payment Mode Breakdown</Text>
              <View style={styles.modesGrid}>
                {['Cash', 'UPI', 'Card', 'Khata'].map((mode) => (
                  <View key={mode} style={styles.modeBox}>
                    <Text style={styles.modeBoxLabel}>{mode}</Text>
                    <Text
                      style={[
                        styles.modeBoxValue,
                        mode === 'Khata' && summary.byMode.Khata > 0 && { color: colors.lowStock },
                      ]}
                    >
                      {formatINR(summary.byMode?.[mode] || 0)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Sales Ledger */}
            <View style={styles.ledgerHeader}>
              <Text style={styles.sectionTitle}>Sales Ledger ({filteredSales.length})</Text>
              {summary.returnedSalesCount > 0 && (
                <Text style={styles.returnedNote}>{summary.returnedSalesCount} returned</Text>
              )}
            </View>

            <View style={styles.searchWrap}>
              <Feather name="search" size={15} color={colors.textMuted} style={{ marginRight: 8 }} />
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder="Search item, customer, bill ID, mode..."
                placeholderTextColor={colors.textMuted}
              />
            </View>

            {filteredSales.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No sales recorded in this period.</Text>
              </View>
            ) : (
              filteredSales.map((sale) => {
                const isReturned = String(sale.status || '').toLowerCase() === 'returned';
                const qty = Number(sale.quantity) || 1;
                const total = (Number(sale.sold_price) || 0) * qty;
                const cost = (Number(sale.cost_price) || 0) * qty;
                const profit = total - cost;
                return (
                  <View
                    key={`rep-sale-${sale.id}`}
                    style={[styles.saleCard, isReturned && styles.saleCardReturned]}
                  >
                    <View style={styles.saleTop}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={styles.saleTitle} numberOfLines={1}>
                          {sale.item_name}
                        </Text>
                        <Text style={styles.saleMeta}>
                          Qty {qty} · {sale.payment_mode || 'Cash'}
                          {sale.bill_id ? ` · ${sale.bill_id}` : ''}
                          {sale.customer_name ? ` · ${sale.customer_name}` : ''}
                        </Text>
                        {sale.created_at ? (
                          <Text style={styles.saleDate}>
                            {String(sale.created_at).slice(0, 16).replace('T', ' ')}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text style={[styles.saleAmount, isReturned && styles.saleAmountReturned]}>
                          {formatINR(total)}
                        </Text>
                        {isReturned ? (
                          <StatusBadge label="Returned" tone="danger" />
                        ) : (
                          <Text style={styles.saleProfit}>Profit {formatINR(profit)}</Text>
                        )}
                      </View>
                    </View>

                    {!isReturned && (
                      <TouchableOpacity
                        style={styles.returnBtn}
                        onPress={() => handleVoidSale(sale)}
                        activeOpacity={0.75}
                      >
                        <Feather name="rotate-ccw" size={12} color={colors.outOfStock} />
                        <Text style={styles.returnBtnText}>Return / Void Sale</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })
            )}
          </>
        )}
        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    ...shadows.header,
  },
  backBtn: { padding: 4 },
  navTitle: { fontSize: 17, fontWeight: '800', color: colors.primary },
  csvBtn: {
    padding: 6,
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  restrictedBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  restrictedTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary, marginBottom: 6 },
  restrictedSub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  content: { padding: 16 },
  rangeRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  rangeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  rangeChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  rangeChipText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  rangeChipTextActive: { color: colors.textInverse },
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 12,
    ...shadows.card,
  },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  heroLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
  heroValue: { fontSize: 24, fontWeight: '900', color: colors.primary, marginTop: 2 },
  profitCol: { alignItems: 'flex-end' },
  profitValue: { fontSize: 20, fontWeight: '900', marginTop: 2 },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
  },
  splitCell: { flex: 1, alignItems: 'center' },
  splitDivider: { width: 1, height: 24, backgroundColor: colors.border },
  splitLabel: { fontSize: 10.5, color: colors.textMuted, fontWeight: '600' },
  splitValue: { fontSize: 13, fontWeight: '800', color: colors.textPrimary, marginTop: 2 },
  modesCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 16,
    ...shadows.card,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: colors.primary, marginBottom: 10 },
  modesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  modeBox: {
    width: '48%',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: 10,
  },
  modeBoxLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  modeBoxValue: { fontSize: 15, fontWeight: '800', color: colors.textPrimary, marginTop: 2 },
  ledgerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  returnedNote: { fontSize: 11, fontWeight: '700', color: colors.outOfStock },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: colors.textPrimary },
  emptyBox: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    alignItems: 'center',
  },
  emptyText: { fontSize: 13, color: colors.textMuted },
  saleCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 10,
    ...shadows.card,
  },
  saleCardReturned: { opacity: 0.7 },
  saleTop: { flexDirection: 'row', justifyContent: 'space-between' },
  saleTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  saleMeta: { fontSize: 11.5, color: colors.textSecondary, marginTop: 2 },
  saleDate: { fontSize: 10.5, color: colors.textMuted, marginTop: 2 },
  saleAmount: { fontSize: 15, fontWeight: '900', color: colors.primary },
  saleAmountReturned: { textDecorationLine: 'line-through', color: colors.textMuted },
  saleProfit: { fontSize: 11, fontWeight: '700', color: colors.inStock },
  returnBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.outOfStockBg,
  },
  returnBtnText: { fontSize: 11, fontWeight: '700', color: colors.outOfStock },
});
