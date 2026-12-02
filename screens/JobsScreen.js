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

import CustomerModal from '../components/CustomerModal';
import EmptyState from '../components/EmptyState';
import FilterChipBar from '../components/FilterChipBar';
import IMEIScannerModal from '../components/IMEIScannerModal';
import SearchBar from '../components/SearchBar';
import StatusBadge from '../components/StatusBadge';
import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import { formatTokenNumber, getAllCustomers, getAllRepairs } from '../database/Helper';
import { formatIMEI } from '../utils/imei';
import { buildRepairJobs, filterRepairJobs } from '../utils/repairJobs';

const JOB_FILTERS = [
  { id: 'all', label: 'All Jobs' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'ready', label: 'Ready' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'due', label: 'Balance Due' },
];

export default function JobsScreen() {
  const navigation = useNavigation();
  const { dataVersion } = useShop();
  const [jobs, setJobs] = useState([]);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [showAllJobs, setShowAllJobs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [quickEntryVisible, setQuickEntryVisible] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [customers, repairs] = await Promise.all([getAllCustomers(), getAllRepairs()]);
      setJobs(buildRepairJobs(customers || [], repairs || []));
    } catch (error) {
      console.error('Failed to load repair jobs:', error);
      Alert.alert('Error', 'Failed to load repair jobs.');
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

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData();
  }, [loadData]);

  const matchingJobs = useMemo(
    () => filterRepairJobs(jobs, { search, statusFilter: activeFilter, showAll: true }),
    [jobs, search, activeFilter]
  );
  const visibleJobs = useMemo(
    () => (showAllJobs ? matchingJobs : matchingJobs.slice(0, 10)),
    [matchingJobs, showAllJobs]
  );

  const handleScanCode = (scannedCode) => {
    setScannerVisible(false);
    if (scannedCode) setSearch(scannedCode.trim());
  };

  const openJobDetails = (job) => {
    navigation.navigate('CustomerDetailsScreen', {
      customer: job.customer,
      repairId: job.id,
      isLegacyFallback: job.isLegacyFallback,
    });
  };

  const renderJob = ({ item }) => {
    const statusTone = item.isOverdue
      ? 'danger'
      : item.isDelivered
      ? 'neutral'
      : item.isReady
      ? 'success'
      : 'warning';

    return (
      <TouchableOpacity
        style={styles.jobCard}
        activeOpacity={0.75}
        onPress={() => openJobDetails(item)}
        accessibilityLabel={`Open repair job ${item.device_model || item.id}`}
      >
        <View style={styles.jobHeader}>
          <View style={styles.jobHeading}>
            <View style={styles.jobIcon}>
              <Feather name="tool" size={16} color={colors.primary} />
            </View>
            <View style={styles.jobTitleWrap}>
              <Text style={styles.deviceName} numberOfLines={1}>
                {item.device_model || 'Repair job'}
              </Text>
              <Text style={styles.tokenNumber}>{formatTokenNumber(item.id)}</Text>
            </View>
          </View>
          <StatusBadge label={item.isOverdue ? 'Overdue' : item.status} tone={statusTone} />
        </View>

        {item.issue ? (
          <Text style={styles.issueText} numberOfLines={2}>
            {item.issue}
          </Text>
        ) : null}

        <View style={styles.metadataRow}>
          {item.delivery_date ? (
            <View style={styles.metadataItem}>
              <Feather
                name="calendar"
                size={12}
                color={item.isOverdue ? colors.outOfStock : colors.textMuted}
              />
              <Text style={[styles.metadataText, item.isOverdue && styles.overdueText]}>
                {item.isOverdue ? `Overdue ${item.delivery_date}` : `Due ${item.delivery_date}`}
              </Text>
            </View>
          ) : null}
          {item.imei ? (
            <View style={styles.metadataItem}>
              <Feather name="hash" size={12} color={colors.textMuted} />
              <Text style={styles.metadataText}>{formatIMEI(item.imei)}</Text>
            </View>
          ) : null}
        </View>

        {item.estimated_cost > 0 || item.advance_paid > 0 ? (
          <View style={styles.balanceRow}>
            <Text style={styles.balanceLabel}>
              {item.isDelivered ? 'Received payment' : 'Job balance'}
            </Text>
            <Text
              style={[
                styles.balanceValue,
                item.isDelivered
                  ? { color: colors.inStock }
                  : item.balanceDue > 0 && styles.balanceDue,
              ]}
            >
              ₹{item.isDelivered ? item.receivedAmount : item.balanceDue}
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>
    );
  };

  const getFilterCount = (filterId) =>
    filterRepairJobs(jobs, { statusFilter: filterId, showAll: true }).length;

  return (
    <View style={styles.container}>
      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="Search device, issue, IMEI, token..."
        onScanPress={() => setScannerVisible(true)}
        scanAccessibilityLabel="Scan repair job IMEI"
        containerStyle={styles.searchBar}
      />

      <View style={styles.rangeRow}>
        <Text style={styles.resultCount}>
          {showAllJobs
            ? `${matchingJobs.length} repair job(s)`
            : `Latest ${Math.min(10, matchingJobs.length)} of ${matchingJobs.length}`}
        </Text>
        {matchingJobs.length > 10 && (
          <TouchableOpacity
            style={styles.rangeButton}
            onPress={() => setShowAllJobs((current) => !current)}
            accessibilityRole="button"
          >
            <Feather name={showAllJobs ? 'clock' : 'list'} size={13} color={colors.primary} />
            <Text style={styles.rangeButtonText}>{showAllJobs ? 'Latest 10' : 'Show All'}</Text>
          </TouchableOpacity>
        )}
      </View>

      <FilterChipBar
        filters={JOB_FILTERS.map((filter) => ({
          id: filter.id,
          label: filter.label,
          count: getFilterCount(filter.id),
        }))}
        activeId={activeFilter}
        onSelect={setActiveFilter}
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={visibleJobs}
          keyExtractor={(item) => item.jobKey}
          renderItem={renderJob}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <EmptyState
              icon="tool"
              title="No repair jobs found"
              subtitle={
                search || activeFilter !== 'all'
                  ? 'Try another search or filter.'
                  : 'Repair jobs will appear here when they are created.'
              }
            />
          }
        />
      )}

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
        accessibilityLabel="Quick Entry"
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
    marginBottom: 8,
  },
  rangeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  resultCount: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  rangeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 9,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rangeButtonText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingBottom: 85,
    flexGrow: 1,
  },
  jobCard: {
    marginBottom: layout.cardGap,
    padding: layout.cardPadding,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  jobHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  jobHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  jobIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.full,
    backgroundColor: colors.teqpertsLight,
    marginRight: 10,
  },
  jobTitleWrap: {
    flex: 1,
  },
  deviceName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  tokenNumber: {
    marginTop: 2,
    fontSize: 11,
    color: colors.textSecondary,
  },
  issueText: {
    marginTop: 10,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  metadataRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    marginTop: 11,
  },
  metadataItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metadataText: {
    color: colors.textSecondary,
    fontSize: 11,
  },
  overdueText: {
    color: colors.outOfStock,
    fontWeight: '700',
  },
  balanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: 11,
    paddingTop: 9,
  },
  balanceLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  balanceValue: {
    color: colors.inStock,
    fontSize: 13,
    fontWeight: '800',
  },
  balanceDue: {
    color: colors.outOfStock,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
