// screens/CustomersScreen.js
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import CustomerCard from '../components/CustomerCard';
import CustomerModal from '../components/CustomerModal';
import EmptyState from '../components/EmptyState';
import FilterChipBar from '../components/FilterChipBar';
import IMEIScannerModal from '../components/IMEIScannerModal';
import PaginationFooter from '../components/PaginationFooter';
import SearchBar from '../components/SearchBar';
import SearchResultsMeta from '../components/SearchResultsMeta';
import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import {
  getAllCustomerPayments,
  getAllCustomers,
  getAllRepairs,
  getAllSales,
  getOpenEnquiries,
} from '../database/Helper';
import {
  buildUnifiedCustomers,
  computeCustomerCounts,
  filterCustomers,
  formatINR,
} from '../utils/customers';
import { usePagination } from '../utils/pagination';

const PAGE_SIZE = 10;

const CUSTOMERS_SEARCH_SUGGESTIONS = [
  { label: 'phone:', query: 'phone:', icon: 'phone' },
  { label: 'imei:', query: 'imei:', icon: 'smartphone' },
  { label: 'iPhone', query: 'iPhone', icon: 'smartphone' },
  { label: 'Samsung', query: 'Samsung', icon: 'smartphone' },
];

const FILTER_CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'ready', label: 'Ready' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'khata_due', label: 'Khata Due' },
  { id: 'open_enquiry', label: 'Open Enquiry' },
];

export default function CustomersScreen() {
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [scannerVisible, setScannerVisible] = useState(false);
  const [activeFilter, setActiveFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [customerModalConfig, setCustomerModalConfig] = useState(null);

  const navigation = useNavigation();
  const { dataVersion } = useShop();

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [allCusts, allReps, allSales, openEnquiries, allPayments] = await Promise.all([
        getAllCustomers(),
        getAllRepairs(),
        getAllSales(500),
        getOpenEnquiries(),
        getAllCustomerPayments(),
      ]);

      const unified = buildUnifiedCustomers(
        allCusts || [],
        allReps || [],
        allSales || [],
        openEnquiries || [],
        new Date().toISOString().split('T')[0],
        allPayments || []
      );
      setCustomers(unified);
    } catch (err) {
      console.error('Failed to load customers:', err);
      Alert.alert('Error', 'Failed to load customer records.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData, dataVersion])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [loadData]);

  const counts = useMemo(() => computeCustomerCounts(customers), [customers]);

  const filteredCustomers = useMemo(
    () => filterCustomers(customers, { search, filter: activeFilter }),
    [customers, search, activeFilter]
  );

  const {
    visibleItems: visibleCustomers,
    loadMore: loadMoreCustomers,
    reset: resetCustomersPage,
  } = usePagination(filteredCustomers, {
    pageSize: PAGE_SIZE,
    resetDeps: [search, activeFilter],
  });

  const renderCustomerCard = ({ item }) => (
    <CustomerCard
      item={item}
      onPress={(cust) => navigation.navigate('CustomerDetailsScreen', { customer: cust })}
    />
  );

  return (
    <View style={styles.container}>
      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="Search name, phone, device, IMEI..."
        onScanPress={() => setScannerVisible(true)}
        scanAccessibilityLabel="Scan customer device IMEI"
        containerStyle={styles.searchBarContainer}
      />

      <SearchResultsMeta
        query={search}
        count={filteredCustomers.length}
        itemLabel="customer"
        suggestions={CUSTOMERS_SEARCH_SUGGESTIONS}
        onSelectSuggestion={setSearch}
        onClear={() => setSearch('')}
      />

      {/* Compact Summary Strip */}
      <View style={styles.summaryStrip}>
        <View style={styles.summaryCol}>
          <Text style={styles.summaryLabel}>Customers</Text>
          <Text style={styles.summaryValue}>{counts.all}</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryCol}>
          <Text style={styles.summaryLabel}>Active Jobs</Text>
          <Text style={styles.summaryValue}>{counts.activeRepairsCount}</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryCol}>
          <Text style={styles.summaryLabel}>Khata Due</Text>
          <Text
            style={[
              styles.summaryValue,
              counts.totalKhataDue > 0 && { color: colors.outOfStock },
            ]}
          >
            {formatINR(counts.totalKhataDue)}
          </Text>
        </View>
      </View>

      {/* Horizontal Status Filter Chips */}
      <FilterChipBar
        filters={FILTER_CHIPS.map((chip) => ({
          id: chip.id,
          label: chip.label,
          count: counts[chip.id] !== undefined ? counts[chip.id] : 0,
        }))}
        activeId={activeFilter}
        onSelect={setActiveFilter}
      />

      {!loading && filteredCustomers.length > 0 && (
        <View style={styles.controlsRow}>
          <Text style={styles.resultCount}>
            Showing {visibleCustomers.length} of {filteredCustomers.length} customer
            {filteredCustomers.length === 1 ? '' : 's'}
          </Text>
        </View>
      )}

      {/* Customer Directory List */}
      {loading && !refreshing ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={visibleCustomers}
          keyExtractor={(item) => `cust-${item.id}`}
          renderItem={renderCustomerCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
            />
          }
          ListFooterComponent={
            <PaginationFooter
              visibleCount={visibleCustomers.length}
              totalCount={filteredCustomers.length}
              pageSize={PAGE_SIZE}
              itemLabel="Customer"
              onLoadMore={loadMoreCustomers}
              onReset={resetCustomersPage}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="users"
              title="No Customers Found"
              subtitle={
                search
                  ? 'No customers match your name or phone search.'
                  : activeFilter !== 'all'
                  ? 'No customers match the selected filter.'
                  : 'Tap "+" below to add your first customer.'
              }
            />
          }
        />
      )}

      {/* Global + Quick Entry Floating Action Button */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => setCustomerModalConfig({ mode: 'create' })}
        activeOpacity={0.85}
        accessibilityLabel="Quick Entry"
      >
        <Feather name="plus" size={24} color={colors.textInverse} />
      </TouchableOpacity>

      {/* Global Customer Modal (Add / Edit / Convert) */}
      <CustomerModal
        visible={Boolean(customerModalConfig)}
        mode={customerModalConfig?.mode || 'create'}
        initialAction={customerModalConfig?.initialAction || 'Enquiry'}
        initialCustomer={customerModalConfig?.initialCustomer || null}
        sourceInquiryId={customerModalConfig?.sourceInquiryId || null}
        onClose={() => setCustomerModalConfig(null)}
        onSuccess={() => {
          setCustomerModalConfig(null);
          loadData();
        }}
      />

      <IMEIScannerModal
        visible={scannerVisible}
        onClose={() => setScannerVisible(false)}
        onScan={(code) => {
          setScannerVisible(false);
          setSearch(code);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsRow: {
    paddingHorizontal: layout.screenPaddingH,
    paddingBottom: 6,
  },
  resultCount: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  searchBarContainer: {
    marginHorizontal: layout.screenPaddingH,
    marginTop: 12,
    marginBottom: 10,
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: layout.screenPaddingH,
    marginBottom: 10,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 9,
    ...shadows.card,
  },
  summaryCol: {
    flex: 1,
    alignItems: 'center',
  },
  summaryDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.border,
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 2,
  },
  listContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingBottom: 88,
  },
  fab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.floating,
  },
});
