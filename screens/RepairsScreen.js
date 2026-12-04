import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import CustomerModal from '../components/CustomerModal';
import EmptyState from '../components/EmptyState';
import FilterChipBar from '../components/FilterChipBar';
import IMEIScannerModal from '../components/IMEIScannerModal';
import RepairCard from '../components/RepairCard';
import SearchBar from '../components/SearchBar';
import SearchResultsMeta from '../components/SearchResultsMeta';
import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import {
  getAllCustomers,
  getAllRepairs,
  updateRepairStatus,
} from '../database/Helper';
import { formatINR } from '../utils/customers';
import {
  buildRepairJobs,
  computeRepairSummary,
  filterRepairJobs,
} from '../utils/repairJobs';

const PAGE_SIZE = 10;

const REPAIR_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'ready', label: 'Ready' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'due', label: 'Balance Due' },
  { id: 'delivered', label: 'Delivered' },
];

const SORT_OPTIONS = [
  { id: 'newest', label: 'Newest First' },
  { id: 'overdue_first', label: 'Urgency First' },
  { id: 'due_soon', label: 'Due Date Soonest' },
  { id: 'balance_desc', label: 'Balance: High → Low' },
];

const REPAIRS_SEARCH_SUGGESTIONS = [
  { label: 'Ready', query: 'ready', icon: 'check-circle' },
  { label: 'Overdue', query: 'overdue', icon: 'clock' },
  { label: '#Token', query: '#', icon: 'hash' },
  { label: 'imei:', query: 'imei:', icon: 'smartphone' },
  { label: 'phone:', query: 'phone:', icon: 'phone' },
];

export default function RepairsScreen() {
  const navigation = useNavigation();
  const { dataVersion, shopName } = useShop();

  const [repairs, setRepairs] = useState([]);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [quickEntryVisible, setQuickEntryVisible] = useState(false);
  const [sortPickerVisible, setSortPickerVisible] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [customers, allRepairs] = await Promise.all([
        getAllCustomers(),
        getAllRepairs(),
      ]);
      setRepairs(buildRepairJobs(customers || [], allRepairs || []));
    } catch (error) {
      console.error('Failed to load repairs:', error);
      Alert.alert('Error', 'Failed to load repairs.');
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

  // Reset pagination to latest 10 whenever search, filter, or sort changes
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [search, activeFilter, sortBy]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData();
  }, [loadData]);

  const summary = useMemo(() => computeRepairSummary(repairs), [repairs]);

  const matchingRepairs = useMemo(
    () =>
      filterRepairJobs(repairs, {
        search,
        statusFilter: activeFilter,
        sortBy,
        showAll: true,
      }),
    [repairs, search, activeFilter, sortBy]
  );

  const visibleRepairs = useMemo(
    () => matchingRepairs.slice(0, visibleCount),
    [matchingRepairs, visibleCount]
  );

  const remainingCount = Math.max(0, matchingRepairs.length - visibleRepairs.length);
  const nextBatchCount = Math.min(PAGE_SIZE, remainingCount);

  const filterChips = useMemo(
    () =>
      REPAIR_FILTERS.map((filter) => {
        let count = 0;
        if (filter.id === 'all') count = summary.total;
        else if (filter.id === 'in_progress') count = summary.inProgress;
        else if (filter.id === 'ready') count = summary.ready;
        else if (filter.id === 'overdue') count = summary.overdue;
        else if (filter.id === 'due') count = summary.balanceDueCount;
        else if (filter.id === 'delivered') count = summary.delivered;
        return { id: filter.id, label: filter.label, count };
      }),
    [summary]
  );

  const activeSortLabel = useMemo(
    () => SORT_OPTIONS.find((opt) => opt.id === sortBy)?.label || 'Newest First',
    [sortBy]
  );

  const handleScanCode = (scannedCode) => {
    setScannerVisible(false);
    if (scannedCode) setSearch(scannedCode.trim());
  };

  const openRepairDetails = (repair) => {
    navigation.navigate('CustomerDetailsScreen', {
      customer: repair.customer,
      repairId: repair.id,
    });
  };

  const handleMarkReady = (repair) => {
    const label = repair.device_model || 'this device';
    Alert.alert(
      'Mark Ready for Delivery',
      `Mark ${label} as Ready for Delivery?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark Ready',
          onPress: async () => {
            try {
              await updateRepairStatus(repair.id, 'Ready for Delivery');
              await loadData();
            } catch (err) {
              console.error('Failed to mark repair ready:', err);
              Alert.alert('Error', 'Failed to update repair status.');
            }
          },
        },
      ]
    );
  };

  const handleDeliver = (repair) => {
    const label = repair.device_model || 'this device';
    const balance = repair.balanceDue || 0;

    if (balance > 0) {
      Alert.alert(
        'Collect Remaining Balance',
        `Remaining balance for ${label} is ${formatINR(balance)}. Confirm handover and payment collection?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Deliver & Collect',
            onPress: async () => {
              try {
                await updateRepairStatus(repair.id, 'Delivered');
                await loadData();
              } catch (err) {
                console.error('Failed to mark repair delivered:', err);
                Alert.alert('Error', 'Failed to update repair status.');
              }
            },
          },
        ]
      );
      return;
    }

    Alert.alert(
      'Confirm Delivery',
      `Mark ${label} as Delivered?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark Delivered',
          onPress: async () => {
            try {
              await updateRepairStatus(repair.id, 'Delivered');
              await loadData();
            } catch (err) {
              console.error('Failed to mark repair delivered:', err);
              Alert.alert('Error', 'Failed to update repair status.');
            }
          },
        },
      ]
    );
  };

  const handleCall = (phone) => {
    const clean = String(phone || '').replace(/[^0-9+]/g, '');
    if (!clean) return;
    Linking.openURL(`tel:${clean}`).catch(() => {
      Alert.alert('Unable to call', 'Could not open the phone dialer.');
    });
  };

  const handleWhatsApp = (phone, repair) => {
    const clean = String(phone || '').replace(/[^0-9]/g, '');
    if (!clean) return;
    const customerName = repair.customer?.name || 'Customer';
    const device = repair.device_model || 'your device';
    const statusNote = repair.isReady
      ? `Your ${device} is ready for pickup!`
      : `Update on your ${device} repair:`;
    const msg = encodeURIComponent(
      `Hello ${customerName}, ${statusNote} — ${shopName || 'Cellventory'}`
    );
    Linking.openURL(`https://wa.me/${clean}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const togglePulseFilter = (filterId) => {
    setActiveFilter((current) => (current === filterId ? 'all' : filterId));
  };

  const renderFooter = () => {
    if (matchingRepairs.length === 0) return null;

    if (remainingCount === 0 && visibleCount <= PAGE_SIZE) {
      return null;
    }

    return (
      <View style={styles.paginationFooter}>
        {remainingCount > 0 && (
          <TouchableOpacity
            style={styles.nextButton}
            onPress={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Load next ${nextBatchCount} repairs`}
          >
            <Text style={styles.nextButtonText}>
              Next {nextBatchCount} Repairs ({remainingCount} remaining)
            </Text>
            <Feather name="chevron-down" size={15} color={colors.textInverse} />
          </TouchableOpacity>
        )}

        {visibleCount > PAGE_SIZE && (
          <TouchableOpacity
            style={styles.resetPageBtn}
            onPress={() => setVisibleCount(PAGE_SIZE)}
            activeOpacity={0.75}
            accessibilityRole="button"
          >
            <Text style={styles.resetPageText}>Back to Latest 10</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="Search device, customer, phone, IMEI, #token..."
        onScanPress={() => setScannerVisible(true)}
        scanAccessibilityLabel="Scan repair IMEI"
        containerStyle={styles.searchBar}
      />

      <SearchResultsMeta
        query={search}
        count={matchingRepairs.length}
        itemLabel="repair"
        suggestions={REPAIRS_SEARCH_SUGGESTIONS}
        onSelectSuggestion={setSearch}
        onClear={() => setSearch('')}
      />

      {/* Compact Repairs Pulse Strip */}
      <View style={styles.pulseStrip}>
        <TouchableOpacity
          style={[styles.pulseCell, activeFilter === 'in_progress' && styles.pulseCellActive]}
          onPress={() => togglePulseFilter('in_progress')}
          activeOpacity={0.75}
        >
          <Text style={[styles.pulseValue, summary.inProgress > 0 && { color: colors.lowStock }]}>
            {summary.inProgress}
          </Text>
          <Text style={styles.pulseLabel}>In Progress</Text>
        </TouchableOpacity>

        <View style={styles.pulseDivider} />

        <TouchableOpacity
          style={[styles.pulseCell, activeFilter === 'ready' && styles.pulseCellActive]}
          onPress={() => togglePulseFilter('ready')}
          activeOpacity={0.75}
        >
          <Text style={[styles.pulseValue, summary.ready > 0 && { color: colors.inStock }]}>
            {summary.ready}
          </Text>
          <Text style={styles.pulseLabel}>Ready</Text>
        </TouchableOpacity>

        <View style={styles.pulseDivider} />

        <TouchableOpacity
          style={[styles.pulseCell, activeFilter === 'overdue' && styles.pulseCellActive]}
          onPress={() => togglePulseFilter('overdue')}
          activeOpacity={0.75}
        >
          <Text style={[styles.pulseValue, summary.overdue > 0 && { color: colors.outOfStock }]}>
            {summary.overdue}
          </Text>
          <Text style={styles.pulseLabel}>Overdue</Text>
        </TouchableOpacity>

        <View style={styles.pulseDivider} />

        <TouchableOpacity
          style={[styles.pulseCell, activeFilter === 'due' && styles.pulseCellActive]}
          onPress={() => togglePulseFilter('due')}
          activeOpacity={0.75}
        >
          <Text
            style={[
              styles.pulseValue,
              summary.totalBalanceDue > 0 && { color: colors.outOfStock },
            ]}
            numberOfLines={1}
          >
            {formatINR(summary.totalBalanceDue)}
          </Text>
          <Text style={styles.pulseLabel}>Balance Due</Text>
        </TouchableOpacity>
      </View>

      <FilterChipBar
        filters={filterChips}
        activeId={activeFilter}
        onSelect={setActiveFilter}
      />

      <View style={styles.controlsRow}>
        <Text style={styles.resultCount}>
          Showing {visibleRepairs.length} of {matchingRepairs.length} repair
          {matchingRepairs.length === 1 ? '' : 's'}
        </Text>

        <TouchableOpacity
          style={styles.sortButton}
          onPress={() => setSortPickerVisible(true)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Sort repairs"
        >
          <Feather name="sliders" size={12} color={colors.primary} />
          <Text style={styles.sortButtonText}>{activeSortLabel}</Text>
          <Feather name="chevron-down" size={12} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={visibleRepairs}
          keyExtractor={(item) => item.jobKey}
          renderItem={({ item }) => (
            <RepairCard
              item={item}
              onPress={openRepairDetails}
              onMarkReady={handleMarkReady}
              onDeliver={handleDeliver}
              onCall={handleCall}
              onWhatsApp={handleWhatsApp}
              matchReason={search.trim() ? item._matchReason : null}
            />
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
            />
          }
          ListFooterComponent={renderFooter}
          ListEmptyComponent={
            <EmptyState
              icon="tool"
              title="No repairs found"
              subtitle={
                search || activeFilter !== 'all'
                  ? 'Try another search or filter.'
                  : 'Repairs will appear here when they are created.'
              }
            />
          }
        />
      )}

      {/* Sort Picker Modal */}
      <Modal
        visible={sortPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSortPickerVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setSortPickerVisible(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.sortSheet}>
                <Text style={styles.sortSheetTitle}>Sort Repairs</Text>
                {SORT_OPTIONS.map((option) => {
                  const isSelected = option.id === sortBy;
                  return (
                    <TouchableOpacity
                      key={option.id}
                      style={[styles.sortOption, isSelected && styles.sortOptionActive]}
                      onPress={() => {
                        setSortBy(option.id);
                        setSortPickerVisible(false);
                      }}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.sortOptionText,
                          isSelected && styles.sortOptionTextActive,
                        ]}
                      >
                        {option.label}
                      </Text>
                      {isSelected && (
                        <Feather name="check" size={16} color={colors.primary} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <IMEIScannerModal
        visible={scannerVisible}
        onClose={() => setScannerVisible(false)}
        onScan={handleScanCode}
      />

      {/* Global + Quick Entry Floating Action Button */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => setQuickEntryVisible(true)}
        activeOpacity={0.85}
        accessibilityLabel="New Repair"
      >
        <Feather name="plus" size={24} color={colors.textInverse} />
      </TouchableOpacity>

      <CustomerModal
        visible={quickEntryVisible}
        onClose={() => setQuickEntryVisible(false)}
        onSuccess={() => {
          setQuickEntryVisible(false);
          loadData();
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
  searchBar: {
    marginHorizontal: layout.screenPaddingH,
    marginTop: 12,
    marginBottom: 10,
  },
  pulseStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: layout.screenPaddingH,
    marginBottom: 10,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 8,
    paddingHorizontal: 4,
    ...shadows.card,
  },
  pulseCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    borderRadius: borderRadius.md,
  },
  pulseCellActive: {
    backgroundColor: colors.surfaceElevated,
  },
  pulseDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.border,
  },
  pulseValue: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  pulseLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 2,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: layout.screenPaddingH,
    marginBottom: 8,
  },
  resultCount: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 10,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sortButtonText: {
    color: colors.primary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingBottom: 95,
    flexGrow: 1,
  },
  paginationFooter: {
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 12,
    gap: 10,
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
  nextButtonText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textInverse,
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
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  sortSheet: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 16,
    ...shadows.floating,
  },
  sortSheetTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 10,
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: borderRadius.md,
  },
  sortOptionActive: {
    backgroundColor: colors.surfaceElevated,
  },
  sortOptionText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sortOptionTextActive: {
    color: colors.textPrimary,
    fontWeight: '800',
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
