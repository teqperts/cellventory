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
import EnquiryActionModal from '../components/EnquiryActionModal';
import IMEIScannerModal from '../components/IMEIScannerModal';
import PaginationFooter from '../components/PaginationFooter';
import SearchBar from '../components/SearchBar';
import SearchResultsMeta from '../components/SearchResultsMeta';
import StatusBadge from '../components/StatusBadge';
import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import { getAllEnquiries, getOpenEnquiries } from '../database/Helper';
import { filterEnquiries } from '../utils/enquiries';
import { usePagination } from '../utils/pagination';

const PAGE_SIZE = 10;

const ENQUIRIES_SEARCH_SUGGESTIONS = [
  { label: 'phone:', query: 'phone:', icon: 'phone' },
  { label: 'imei:', query: 'imei:', icon: 'smartphone' },
  { label: 'Screen', query: 'screen', icon: 'tool' },
  { label: 'Battery', query: 'battery', icon: 'battery' },
];

export default function EnquiriesScreen() {
  const navigation = useNavigation();
  const { dataVersion } = useShop();
  const [enquiries, setEnquiries] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('open'); // 'open' | 'closed'
  const [scannerVisible, setScannerVisible] = useState(false);
  const [modalConfig, setModalConfig] = useState(null);
  const [actionModalConfig, setActionModalConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadEnquiries = useCallback(async () => {
    try {
      if (statusFilter === 'closed') {
        const all = await getAllEnquiries();
        const closed = (all || []).filter((e) => {
          const st = String(e?.status || '').toLowerCase();
          return st === 'closed' || st === 'converted' || Boolean(e?.closed_at);
        });
        setEnquiries(closed);
      } else {
        const openEnquiries = await getOpenEnquiries();
        setEnquiries(openEnquiries || []);
      }
    } catch (error) {
      console.error('Failed to load enquiries:', error);
      Alert.alert('Error', 'Failed to load enquiries.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [statusFilter]);

  useFocusEffect(
    useCallback(() => {
      loadEnquiries();
    }, [loadEnquiries, dataVersion])
  );

  const filteredEnquiries = useMemo(
    () => filterEnquiries(enquiries, { search }),
    [enquiries, search]
  );

  const {
    visibleItems: visibleEnquiries,
    loadMore: loadMoreEnquiries,
    reset: resetEnquiriesPage,
  } = usePagination(filteredEnquiries, {
    pageSize: PAGE_SIZE,
    resetDeps: [search],
  });

  const handleConvertToRepair = (enquiry) => {
    setModalConfig({ action: 'Repair', enquiry });
  };

  const renderEnquiry = ({ item }) => {
    const st = String(item.status || 'Open').toLowerCase();
    const isClosed = st === 'closed' || st === 'converted' || Boolean(item.closed_at);
    return (
      <View style={styles.card}>
        <TouchableOpacity
          style={styles.cardMain}
          onPress={() =>
            navigation.navigate('CustomerDetailsScreen', {
              enquiry: item,
              enquiryId: item.id,
            })
          }
          activeOpacity={0.75}
        >
          <View style={styles.cardHeader}>
            <View style={styles.avatar}>
              <Feather name="help-circle" size={17} color={isClosed ? colors.textMuted : colors.lowStock} />
            </View>
            <View style={styles.contact}>
              <Text style={styles.name} numberOfLines={1}>
                {item.customer_name || item.name || 'Walk-in Enquiry'}
              </Text>
              <Text style={styles.phone} numberOfLines={1}>
                {item.customer_phone || item.phone || 'No phone number'}
              </Text>
            </View>
            <StatusBadge
              label={isClosed ? (item.status || 'Closed') : 'Enquiry'}
              tone={isClosed ? 'neutral' : 'warning'}
            />
          </View>
          {item.device_model ? (
            <Text style={styles.device} numberOfLines={1}>
              {item.device_model}
            </Text>
          ) : null}
          {item.notes ? (
            <Text style={styles.notes} numberOfLines={2}>
              {item.notes}
            </Text>
          ) : null}
          <View style={styles.metaLine}>
            {Number(item.estimated_cost) > 0 ? (
              <Text style={styles.quote}>Quoted: ₹{item.estimated_cost}</Text>
            ) : null}
            {item.follow_up_date ? (
              <Text style={styles.followUpText}>Follow-up: {item.follow_up_date}</Text>
            ) : null}
            {item.closed_reason ? (
              <Text style={styles.closedReasonText}>Reason: {item.closed_reason}</Text>
            ) : null}
          </View>
          {search.trim() && item._matchReason ? (
            <View style={styles.matchPill}>
              <Feather name="search" size={10} color={colors.primary} style={{ marginRight: 4 }} />
              <Text style={styles.matchPillText}>{item._matchReason}</Text>
            </View>
          ) : null}
        </TouchableOpacity>

        {!isClosed && (
          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.repairButton}
              onPress={() => handleConvertToRepair(item)}
              activeOpacity={0.8}
            >
              <Feather name="tool" size={13} color={colors.textInverse} />
              <Text style={styles.actionText}>Repair</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.purchaseButton}
              onPress={() => setModalConfig({ action: 'Purchase', enquiry: item })}
              activeOpacity={0.8}
            >
              <Feather name="shopping-bag" size={13} color={colors.textInverse} />
              <Text style={styles.actionText}>Sale</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconActionBtn}
              onPress={() => setActionModalConfig({ mode: 'edit', enquiry: item })}
              activeOpacity={0.8}
              accessibilityLabel="Edit enquiry"
            >
              <Feather name="edit-2" size={14} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconActionBtn}
              onPress={() => setActionModalConfig({ mode: 'close', enquiry: item })}
              activeOpacity={0.8}
              accessibilityLabel="Close enquiry"
            >
              <Feather name="x-circle" size={14} color={colors.outOfStock} />
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.heading}>
        <View>
          <Text style={styles.title}>Enquiries</Text>
          <Text style={styles.subtitle}>Convert to a repair or record a purchase.</Text>
        </View>
        <View style={styles.countBadge}>
          <Text style={styles.countText}>{enquiries.length}</Text>
        </View>
      </View>

      <View style={styles.filterTabsRow}>
        <TouchableOpacity
          style={[styles.filterTab, statusFilter === 'open' && styles.filterTabActive]}
          onPress={() => setStatusFilter('open')}
        >
          <Text style={[styles.filterTabText, statusFilter === 'open' && styles.filterTabTextActive]}>
            Open
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterTab, statusFilter === 'closed' && styles.filterTabActive]}
          onPress={() => setStatusFilter('closed')}
        >
          <Text style={[styles.filterTabText, statusFilter === 'closed' && styles.filterTabTextActive]}>
            Closed / Converted
          </Text>
        </TouchableOpacity>
      </View>

      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="Search name, phone, device, IMEI, #id..."
        onScanPress={() => setScannerVisible(true)}
        scanAccessibilityLabel="Scan enquiry IMEI"
        containerStyle={styles.searchBar}
      />

      <SearchResultsMeta
        query={search}
        count={filteredEnquiries.length}
        itemLabel="enquiry"
        itemLabelPlural="enquiries"
        suggestions={ENQUIRIES_SEARCH_SUGGESTIONS}
        onSelectSuggestion={setSearch}
        onClear={() => setSearch('')}
      />

      {!loading && filteredEnquiries.length > 0 && (
        <View style={styles.controlsRow}>
          <Text style={styles.resultCount}>
            Showing {visibleEnquiries.length} of {filteredEnquiries.length}{' '}
            {filteredEnquiries.length === 1 ? 'enquiry' : 'enquiries'}
          </Text>
        </View>
      )}

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={visibleEnquiries}
          keyExtractor={(item) => `enquiry-${item.id}`}
          renderItem={renderEnquiry}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadEnquiries();
              }}
              colors={[colors.primary]}
            />
          }
          ListFooterComponent={
            <PaginationFooter
              visibleCount={visibleEnquiries.length}
              totalCount={filteredEnquiries.length}
              pageSize={PAGE_SIZE}
              itemLabel="Enquiry"
              itemLabelPlural="Enquiries"
              onLoadMore={loadMoreEnquiries}
              onReset={resetEnquiriesPage}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="check-circle"
              iconColor={colors.inStock}
              title={search ? 'No matching enquiries' : 'No unconverted enquiries'}
              subtitle={
                search
                  ? 'Try another search.'
                  : 'New enquiries will stay here until they become a repair or purchase.'
              }
            />
          }
        />
      )}

      <CustomerModal
        visible={Boolean(modalConfig)}
        initialAction={modalConfig?.action || 'Repair'}
        initialCustomer={modalConfig?.enquiry || null}
        sourceInquiryId={modalConfig?.enquiry?.id || null}
        onClose={() => setModalConfig(null)}
        onSuccess={() => {
          setModalConfig(null);
          loadEnquiries();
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

      <EnquiryActionModal
        visible={Boolean(actionModalConfig)}
        mode={actionModalConfig?.mode || 'edit'}
        enquiry={actionModalConfig?.enquiry || null}
        onClose={() => setActionModalConfig(null)}
        onSuccess={() => {
          setActionModalConfig(null);
          loadEnquiries();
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
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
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
  countBadge: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.full,
    backgroundColor: colors.lowStockBg,
  },
  countText: {
    color: colors.lowStock,
    fontSize: 12,
    fontWeight: '800',
  },
  searchBar: {
    marginHorizontal: layout.screenPaddingH,
    marginTop: 4,
    marginBottom: 10,
  },
  listContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingBottom: 24,
    flexGrow: 1,
  },
  card: {
    marginBottom: layout.cardGap,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  cardMain: {
    padding: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.full,
    backgroundColor: colors.lowStockBg,
    marginRight: 10,
  },
  contact: {
    flex: 1,
  },
  name: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  phone: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  device: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 12,
  },
  notes: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  quote: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  metaLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  followUpText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  closedReasonText: {
    color: colors.textMuted,
    fontSize: 11,
    fontStyle: 'italic',
  },
  filterTabsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: layout.screenPaddingH,
    marginBottom: 8,
  },
  filterTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterTabActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  filterTabTextActive: {
    color: colors.textInverse,
  },
  iconActionBtn: {
    width: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: 10,
  },
  repairButton: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
  },
  purchaseButton: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.inStock,
    borderRadius: borderRadius.md,
  },
  actionText: {
    color: colors.textInverse,
    fontSize: 11,
    fontWeight: '700',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
    marginTop: 8,
  },
  matchPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
});
