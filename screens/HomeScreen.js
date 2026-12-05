import { Feather, FontAwesome5, Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import CollectPaymentModal from '../components/CollectPaymentModal';
import IMEIScannerModal from '../components/IMEIScannerModal';
import CustomerModal from '../components/CustomerModal';
import ItemModal from '../components/ItemModal';
import PaginationFooter from '../components/PaginationFooter';
import UniversalSearchOverlay from '../components/UniversalSearchOverlay';
import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import {
  getCustomerById,
  getDeliveriesDueToday,
  getHomeDashboardStats,
  getItemById,
  getNextActionSuggestions,
  getOpenEnquiries,
  universalSearch,
  updateRepairStatus,
} from '../database/Helper';
import { formatINR } from '../utils/customers';
import { getMessageTemplates, renderMessageTemplate } from '../utils/messageTemplates';
import { usePagination } from '../utils/pagination';
import {
  clearRecentSearches,
  getRecentSearches,
  saveRecentSearch,
} from '../utils/universalSearch';

const DELIVERIES_PAGE_SIZE = 5;

export default function HomeScreen() {
  const navigation = useNavigation();
  const { shopName, dataVersion } = useShop();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchScope, setSearchScope] = useState('all');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchCounts, setSearchCounts] = useState({});
  const [results, setResults] = useState([]);
  const [recentSearches, setRecentSearches] = useState([]);
  const searchSeqRef = useRef(0);
  const [stats, setStats] = useState({ dueToday: 0, inProgress: 0, lowStock: 0 });
  const [openEnquiryCount, setOpenEnquiryCount] = useState(0);
  const [todayDeliveries, setTodayDeliveries] = useState([]);
  const [nextActions, setNextActions] = useState({
    pendingInquiries: [],
    criticalStock: [],
    overdueRepairs: [],
  });
  const [scannerVisible, setScannerVisible] = useState(false);
  const [quickEntryVisible, setQuickEntryVisible] = useState(false);
  const [quickEntryAction, setQuickEntryAction] = useState('Enquiry');
  const [quickEntryImei, setQuickEntryImei] = useState('');
  const [addItemVisible, setAddItemVisible] = useState(false);
  const [deliveryRepair, setDeliveryRepair] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const {
    visibleItems: visibleDeliveries,
    loadMore: loadMoreDeliveries,
    reset: resetDeliveriesPage,
  } = usePagination(todayDeliveries, {
    pageSize: DELIVERIES_PAGE_SIZE,
    resetDeps: [todayDeliveries.length],
  });

  const loadDashboardData = async () => {
    try {
      const [statsData, deliveries, actions, openEnqs] = await Promise.all([
        getHomeDashboardStats(),
        getDeliveriesDueToday(),
        getNextActionSuggestions(),
        getOpenEnquiries(),
      ]);
      setStats(statsData || { dueToday: 0, inProgress: 0, lowStock: 0 });
      setOpenEnquiryCount((openEnqs || []).length);
      setTodayDeliveries(deliveries || []);
      setNextActions(
        actions || {
          pendingInquiries: [],
          criticalStock: [],
          overdueRepairs: [],
        }
      );
    } catch (err) {
      console.error('Fetch dashboard data error:', err);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  };

  useFocusEffect(
    useCallback(() => {
      loadDashboardData();
      getRecentSearches().then(setRecentSearches);
    }, [dataVersion])
  );

  const runUniversalSearch = useCallback(async (text, scopeToUse) => {
    const trimmed = String(text || '').trim();
    const seq = ++searchSeqRef.current;

    if (!trimmed) {
      setResults([]);
      setSearchCounts({});
      setSearchLoading(false);
      return;
    }

    setSearchLoading(true);
    try {
      const response = await universalSearch(trimmed, { scope: scopeToUse });
      if (seq !== searchSeqRef.current) return;
      setResults(response.results || []);
      setSearchCounts(response.counts || {});
    } catch (err) {
      if (seq === searchSeqRef.current) {
        console.error('Universal search error:', err);
      }
    } finally {
      if (seq === searchSeqRef.current) {
        setSearchLoading(false);
      }
    }
  }, []);

  const debouncedSearch = useMemo(() => {
    let timerId = null;
    const fn = (text, scopeToUse) => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(() => {
        runUniversalSearch(text, scopeToUse);
      }, 150);
    };
    fn.cancel = () => {
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
    };
    return fn;
  }, [runUniversalSearch]);

  const handleInputChange = (text) => {
    setQuery(text);
    if (!text.trim()) {
      debouncedSearch.cancel();
      searchSeqRef.current += 1;
      setResults([]);
      setSearchCounts({});
      setSearchLoading(false);
      return;
    }
    debouncedSearch(text, searchScope);
  };

  const handleScopeChange = (nextScope) => {
    setSearchScope(nextScope);
    if (query.trim()) {
      runUniversalSearch(query, nextScope);
    }
  };

  const handleSelectPromptOrRecent = (selectedText) => {
    setQuery(selectedText);
    runUniversalSearch(selectedText, searchScope);
  };

  useEffect(() => {
    return () => debouncedSearch.cancel();
  }, [debouncedSearch]);

  const cleanPhone = (phone) => {
    if (!phone) return '';
    return phone.replace(/[^0-9]/g, '');
  };

  const handleCall = (phone) => {
    if (!phone) {
      Alert.alert('No Phone', 'No contact phone number recorded for this customer.');
      return;
    }
    Linking.openURL(`tel:${phone}`).catch(() => {
      Alert.alert('Unable to Dial', 'Could not open phone dialer on this device.');
    });
  };

  const getWhatsAppNumber = (phone) => {
    const digits = cleanPhone(phone);
    if (!digits) return '';
    return digits.length === 10 ? '91' + digits : digits;
  };

  const handleWhatsAppReady = async (customer) => {
    const waNum = getWhatsAppNumber(customer.phone);
    if (!waNum) {
      Alert.alert('No Phone', 'No contact phone number recorded.');
      return;
    }
    const storeName = shopName || 'our shop';
    const templates = await getMessageTemplates();
    const msg = encodeURIComponent(
      renderMessageTemplate(templates.ready, {
        customer: customer.name || 'Customer',
        device: customer.device_model || 'device',
        shop: storeName,
        amount: '',
      })
    );
    Linking.openURL(`https://wa.me/${waNum}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const handleWhatsAppInquiryFollowUp = (customer) => {
    const rawPhone = customer.customer_phone || customer.phone || '';
    const displayName = customer.customer_name || customer.name || 'Customer';
    const waNum = getWhatsAppNumber(rawPhone);
    if (!waNum) {
      Alert.alert('No Phone', 'No contact phone number recorded.');
      return;
    }
    const storeName = shopName || 'our shop';
    const msg = encodeURIComponent(
      `Hello ${displayName}, following up from ${storeName} regarding your inquiry about ${
        customer.device_model || 'mobile repair/accessories'
      }. Would you like to proceed or have any questions?`
    );
    Linking.openURL(`https://wa.me/${waNum}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const handleWhatsAppOverdue = async (customer) => {
    const waNum = getWhatsAppNumber(customer.phone);
    if (!waNum) {
      Alert.alert('No Phone', 'No contact phone number recorded.');
      return;
    }
    const storeName = shopName || 'our shop';
    const templates = await getMessageTemplates();
    const msg = encodeURIComponent(
      renderMessageTemplate(templates.overdue, {
        customer: customer.name || 'Customer',
        device: customer.device_model || 'device',
        shop: storeName,
        amount: '',
      })
    );
    Linking.openURL(`https://wa.me/${waNum}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const openEnquiryDetails = (enquiry) => {
    if (!enquiry) return;
    navigation.navigate('CustomerDetailsScreen', {
      enquiry,
      enquiryId: enquiry.id,
    });
  };

  const openCustomerDetails = (cust) => {
    if (!cust) return;
    navigation.navigate('CustomerDetailsScreen', {
      repairId: cust.customer_id ? cust.id : undefined,
      customer: {
        id: cust.customer_id || cust.id,
        name: cust.name || cust.customer_name || 'Walk-in Customer',
        phone: cust.phone || cust.customer_phone || '',
        device_model: cust.device_model || '',
        imei: cust.imei || '',
        purpose: cust.purpose || '',
        notes: cust.notes || '',
        status: cust.status || '',
        delivery_date: cust.delivery_date || '',
        estimated_cost: cust.estimated_cost || 0,
        advance_paid: cust.advance_paid || 0,
      },
    });
  };

  const handleScanIMEI = (scannedImei) => {
    setScannerVisible(false);
    const clean = String(scannedImei || '').trim();
    if (!clean) return;
    setSearchOpen(true);
    setQuery(clean);
    runUniversalSearch(clean, searchScope);
  };

  const handleSelectSearchResult = async (entry) => {
    if (!entry) return;
    if (query.trim()) {
      const updatedRecent = await saveRecentSearch(query.trim());
      setRecentSearches(updatedRecent);
    }
    setSearchOpen(false);

    const { entityType, data } = entry;
    if (entityType === 'items') {
      navigation.navigate('ItemDetailsScreen', { item: data });
      return;
    }
    if (entityType === 'repairs') {
      openCustomerDetails(data);
      return;
    }
    if (entityType === 'enquiries') {
      openEnquiryDetails(data);
      return;
    }
    if (entityType === 'customers') {
      openCustomerDetails(data);
      return;
    }
    if (entityType === 'devices') {
      if (data.customer_id) {
        const cust = await getCustomerById(data.customer_id);
        if (cust) {
          openCustomerDetails({ ...cust, device_model: data.model, imei: data.imei });
          return;
        }
      }
      setQuickEntryImei(data.imei || '');
      setQuickEntryVisible(true);
      return;
    }
    if (entityType === 'sales') {
      if (data.item_id) {
        const item = await getItemById(data.item_id);
        if (item) {
          navigation.navigate('ItemDetailsScreen', { item });
          return;
        }
      }
      if (data.customer_id) {
        const cust = await getCustomerById(data.customer_id);
        if (cust) {
          openCustomerDetails(cust);
          return;
        }
      }
      Alert.alert(
        data.item_name || 'Sale Record',
        `Customer: ${data.customer_name || 'Walk-in'}\nQty: ${data.quantity || 1} • Sold: ₹${data.sold_price || 0}\nPayment: ${data.payment_mode || 'Cash'}`
      );
    }
  };

  const handleSearchWhatsApp = (phone, name) => {
    const waNum = getWhatsAppNumber(phone);
    if (!waNum) {
      Alert.alert('No Phone', 'No contact phone number recorded.');
      return;
    }
    const storeName = shopName || 'our shop';
    const msg = encodeURIComponent(`Hello ${name || 'Customer'}, reaching out from ${storeName}.`);
    Linking.openURL(`https://wa.me/${waNum}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const handleCreateFromSearchQuery = (digits) => {
    setSearchOpen(false);
    setQuickEntryImei(digits.length >= 14 ? digits : '');
    setQuickEntryVisible(true);
  };

  const openQuickEntry = (action = 'Enquiry') => {
    setQuickEntryImei('');
    setQuickEntryAction(action);
    setQuickEntryVisible(true);
  };

  const handleMarkDeliveryReady = (delivery) => {
    const label = delivery.device_model || 'this device';
    Alert.alert(
      'Mark Ready for Delivery',
      `Mark ${label} as Ready for Delivery?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark Ready',
          onPress: async () => {
            try {
              await updateRepairStatus(delivery.id, 'Ready for Delivery');
              await loadDashboardData();
            } catch (err) {
              console.error('Failed to mark repair ready:', err);
              Alert.alert('Error', 'Failed to update repair status.');
            }
          },
        },
      ]
    );
  };

  const handleDeliverToday = (delivery) => {
    setDeliveryRepair(delivery);
  };

  const hasNextActions =
    nextActions.pendingInquiries.length > 0 ||
    nextActions.criticalStock.length > 0 ||
    nextActions.overdueRepairs.length > 0;

  return (
    <View style={styles.container}>
      {/* Universal Search Engine Hero & Glowing Pop-Out Overlay */}
      <UniversalSearchOverlay
        visible={searchOpen}
        query={query}
        scope={searchScope}
        counts={searchCounts}
        results={results}
        loading={searchLoading}
        recentSearches={recentSearches}
        onOpen={() => setSearchOpen(true)}
        onClose={() => setSearchOpen(false)}
        onChangeQuery={handleInputChange}
        onChangeScope={handleScopeChange}
        onScanPress={() => setScannerVisible(true)}
        onSelectResult={handleSelectSearchResult}
        onSelectRecentOrPrompt={handleSelectPromptOrRecent}
        onClearRecent={async () => {
          await clearRecentSearches();
          setRecentSearches([]);
        }}
        onCall={handleCall}
        onWhatsApp={handleSearchWhatsApp}
        onSubmitSearch={async (submittedQuery) => {
          const clean = String(submittedQuery || '').trim();
          if (clean.length >= 2) {
            const updatedRecent = await saveRecentSearch(clean);
            setRecentSearches(updatedRecent);
          }
        }}
        onCreateFromQuery={handleCreateFromSearchQuery}
      />

      {/* Daily Operations Dashboard */}
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
          {/* Quick Stat Cards */}
          <View style={styles.statsRow}>
            <StatBox
              label="Due Today"
              value={stats.dueToday}
              icon="truck"
              highlight={stats.dueToday > 0}
              highlightColor={colors.lowStock}
              highlightBg={colors.lowStockBg}
              onPress={() => navigation.navigate('Repairs')}
            />
            <StatBox
              label="In Progress"
              value={stats.inProgress}
              icon="tool"
              onPress={() => navigation.navigate('Repairs')}
            />
            <StatBox
              label="Low Stock"
              value={stats.lowStock}
              icon="alert-triangle"
              highlight={stats.lowStock > 0}
              highlightColor={colors.lowStock}
              highlightBg={colors.lowStockBg}
              onPress={() => navigation.navigate('Inventory', { filter: 'Low Stock' })}
            />
          </View>

          {/* Quick Actions Strip */}
          <View style={styles.quickActionsRow}>
            <TouchableOpacity
              style={styles.quickActionBtn}
              activeOpacity={0.75}
              onPress={() => openQuickEntry('Repair')}
              accessibilityRole="button"
              accessibilityLabel="New Repair"
            >
              <View style={[styles.quickActionIcon, { backgroundColor: colors.surfaceElevated }]}>
                <Feather name="tool" size={16} color={colors.primary} />
              </View>
              <Text style={styles.quickActionLabel} numberOfLines={1}>New Repair</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickActionBtn}
              activeOpacity={0.75}
              onPress={() => openQuickEntry('Enquiry')}
              accessibilityRole="button"
              accessibilityLabel="New Enquiry"
            >
              <View style={[styles.quickActionIcon, { backgroundColor: colors.lowStockBg }]}>
                <Feather name="help-circle" size={16} color={colors.lowStock} />
              </View>
              <Text style={styles.quickActionLabel} numberOfLines={1}>New Enquiry</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickActionBtn}
              activeOpacity={0.75}
              onPress={() => setAddItemVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Add Stock"
            >
              <View style={[styles.quickActionIcon, { backgroundColor: colors.inStockBg }]}>
                <Feather name="package" size={16} color={colors.inStock} />
              </View>
              <Text style={styles.quickActionLabel} numberOfLines={1}>Add Stock</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickActionBtn}
              activeOpacity={0.75}
              onPress={() => setScannerVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Scan IMEI"
            >
              <View style={[styles.quickActionIcon, { backgroundColor: colors.surfaceElevated }]}>
                <Feather name="maximize" size={16} color={colors.primary} />
              </View>
              <Text style={styles.quickActionLabel} numberOfLines={1}>Scan IMEI</Text>
            </TouchableOpacity>
          </View>

          {/* Smart IMEI Scanner Router Banner */}
          <TouchableOpacity
            style={styles.scannerBanner}
            activeOpacity={0.8}
            onPress={() => setScannerVisible(true)}
          >
            <View style={styles.scannerBannerIconWrap}>
              <Feather name="maximize" size={18} color={colors.primary} />
            </View>
            <View style={styles.scannerBannerTextWrap}>
              <View style={styles.scannerBannerTitleRow}>
                <Text style={styles.scannerBannerTitle}>Scan Device IMEI</Text>
                <View style={styles.smartTag}>
                  <Text style={styles.smartTagText}>QUICK SCAN</Text>
                </View>
              </View>
              <Text style={styles.scannerBannerSub} numberOfLines={1}>
                Scan IMEI to sell, repair, or view history
              </Text>
            </View>
            <Feather name="chevron-right" size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          {/* Enquiries Entry Banner */}
          <TouchableOpacity
            style={styles.enquiriesLink}
            onPress={() => navigation.navigate('EnquiriesScreen')}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`View ${openEnquiryCount} unconverted enquiries`}
          >
            <View style={styles.enquiriesLinkIcon}>
              <Feather name="help-circle" size={17} color={colors.lowStock} />
            </View>
            <View style={styles.enquiriesLinkText}>
              <Text style={styles.enquiriesLinkTitle}>Enquiries</Text>
              <Text style={styles.enquiriesLinkSubtitle}>Not yet converted to repair or purchase</Text>
            </View>
            <View style={styles.enquiriesLinkCount}>
              <Text style={styles.enquiriesLinkCountText}>{openEnquiryCount}</Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          {/* SECTION 1: Deliveries & Pickups Today */}
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleRow}>
              <Feather name="truck" size={16} color={colors.primary} style={{ marginRight: 6 }} />
              <Text style={styles.sectionTitle}>
                Deliveries & Pickups Today ({todayDeliveries.length})
              </Text>
            </View>
            <TouchableOpacity onPress={() => navigation.navigate('Repairs')}>
              <Text style={styles.seeAllText}>View All Repairs →</Text>
            </TouchableOpacity>
          </View>

          {todayDeliveries.length > 0 ? (
            <>
              {visibleDeliveries.map((delivery) => {
                const isReady = delivery.status === 'Ready for Delivery';
                return (
                  <TouchableOpacity
                    key={delivery.id}
                    style={styles.deliveryCard}
                    activeOpacity={0.8}
                    onPress={() => openCustomerDetails(delivery)}
                  >
                    <View style={styles.deliveryTopRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.deliveryCustomerName}>{delivery.name || 'Walk-in Customer'}</Text>
                        <Text style={styles.deliverySub}>
                          {delivery.device_model || 'Device'} • {delivery.phone || 'No phone'}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View
                          style={[
                            styles.statusPill,
                            isReady ? styles.statusPillReady : styles.statusPillProgress,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              isReady ? styles.statusPillTextReady : styles.statusPillTextProgress,
                            ]}
                          >
                            {isReady ? 'Ready for Pickup' : 'Due Today'}
                          </Text>
                        </View>
                        <Feather name="chevron-right" size={16} color={colors.textMuted} style={{ marginLeft: 6 }} />
                      </View>
                    </View>

                    {delivery.notes ? (
                      <Text style={styles.deliveryNotes} numberOfLines={2}>
                        Note: {delivery.notes}
                      </Text>
                    ) : null}

                    {/* 1-Tap Action Buttons */}
                    <View style={styles.deliveryActionRow}>
                      <TouchableOpacity
                        style={styles.btnActionWhatsApp}
                        activeOpacity={0.8}
                        onPress={() => handleWhatsAppReady(delivery)}
                      >
                        <FontAwesome5 name="whatsapp" size={14} color="#FFFFFF" style={{ marginRight: 6 }} />
                        <Text style={styles.btnActionText}>Notify Ready</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.btnActionCall}
                        activeOpacity={0.8}
                        onPress={() => handleCall(delivery.phone)}
                      >
                        <Ionicons name="call" size={14} color={colors.textPrimary} style={{ marginRight: 5 }} />
                        <Text style={styles.btnActionTextCall}>Call</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.btnActionDeliver}
                        activeOpacity={0.8}
                        onPress={() =>
                          isReady
                            ? handleDeliverToday(delivery)
                            : handleMarkDeliveryReady(delivery)
                        }
                      >
                        <Feather
                          name={isReady ? 'check-circle' : 'check'}
                          size={14}
                          color={colors.textInverse}
                          style={{ marginRight: 4 }}
                        />
                        <Text style={[styles.btnActionText, { color: colors.textInverse }]}>
                          {isReady ? 'Deliver' : 'Mark Ready'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              })}
              <PaginationFooter
                compact
                visibleCount={visibleDeliveries.length}
                totalCount={todayDeliveries.length}
                pageSize={DELIVERIES_PAGE_SIZE}
                itemLabel="Delivery"
                itemLabelPlural="Deliveries"
                onLoadMore={loadMoreDeliveries}
                onReset={resetDeliveriesPage}
              />
            </>
          ) : (
            <View style={styles.emptyDeliveryBox}>
              <Feather name="check-circle" size={26} color={colors.inStock} style={{ marginBottom: 6 }} />
              <Text style={styles.emptyDeliveryTitle}>No deliveries scheduled for today 🎉</Text>
              <Text style={styles.emptyDeliverySub}>
                All logged devices are either delivered or scheduled for future dates.
              </Text>
            </View>
          )}

          {/* SECTION 2: Next Actions & Suggestions */}
          <View style={[styles.sectionHeaderRow, { marginTop: 18 }]}>
            <View style={styles.sectionTitleRow}>
              <Feather name="zap" size={16} color={colors.lowStock} style={{ marginRight: 6 }} />
              <Text style={styles.sectionTitle}>Next Actions & Suggestions</Text>
            </View>
          </View>

          {hasNextActions ? (
            <View style={styles.suggestionsContainer}>
              {/* 1. Overdue Repairs */}
              {nextActions.overdueRepairs.map((repair) => (
                <TouchableOpacity
                  key={`overdue-${repair.id}`}
                  style={styles.actionCardOverdue}
                  activeOpacity={0.8}
                  onPress={() => openCustomerDetails(repair)}
                >
                  <View style={styles.actionCardHeader}>
                    <View style={styles.actionIconWrapOverdue}>
                      <Feather name="clock" size={14} color={colors.outOfStock} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.actionCardTitle}>Overdue Repair: {repair.name}</Text>
                      <Text style={styles.actionCardSub}>
                        {repair.device_model || 'Device'} • Promised on {repair.delivery_date}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={16} color={colors.textMuted} />
                  </View>
                  <View style={styles.actionCardBtnRow}>
                    <TouchableOpacity
                      style={styles.actionBtnSecondary}
                      onPress={() => handleWhatsAppOverdue(repair)}
                      activeOpacity={0.8}
                    >
                      <FontAwesome5 name="whatsapp" size={12} color={colors.inStock} style={{ marginRight: 5 }} />
                      <Text style={styles.actionBtnSecondaryText}>WhatsApp Update</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionBtnPrimary}
                      onPress={() => openCustomerDetails(repair)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.actionBtnPrimaryText}>View Job →</Text>
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              ))}

              {/* 2. Pending Inquiry Follow-ups */}
              {nextActions.pendingInquiries.map((inquiry) => {
                const inquiryName = inquiry.customer_name || inquiry.name || 'Walk-in Enquiry';
                const inquiryPhone = inquiry.customer_phone || inquiry.phone || '';
                const hasPhone = Boolean(inquiryPhone && inquiryPhone.replace(/[^0-9]/g, '').length >= 6);
                return (
                  <TouchableOpacity
                    key={`inquiry-${inquiry.id}`}
                    style={styles.actionCardInquiry}
                    activeOpacity={0.8}
                    onPress={() => openEnquiryDetails(inquiry)}
                  >
                    <View style={styles.actionCardHeader}>
                      <View style={styles.actionIconWrapInquiry}>
                        <Feather name="message-square" size={14} color={colors.lowStock} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.actionCardTitle}>Enquiry Follow-up: {inquiryName}</Text>
                        <Text style={styles.actionCardSub}>
                          {inquiry.device_model ? `${inquiry.device_model} • ` : ''}
                          {inquiry.notes ? `"${inquiry.notes}"` : 'Pending quote / decision'}
                        </Text>
                      </View>
                      <Feather name="chevron-right" size={16} color={colors.textMuted} />
                    </View>
                    <View style={styles.actionCardBtnRow}>
                      {hasPhone && (
                        <TouchableOpacity
                          style={styles.actionBtnSecondary}
                          onPress={() => handleWhatsAppInquiryFollowUp(inquiry)}
                          activeOpacity={0.8}
                        >
                          <FontAwesome5 name="whatsapp" size={12} color={colors.inStock} style={{ marginRight: 5 }} />
                          <Text style={styles.actionBtnSecondaryText}>1-Tap Follow-Up</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.actionBtnPrimary}
                        onPress={() => openEnquiryDetails(inquiry)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.actionBtnPrimaryText}>View Details →</Text>
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              })}

              {/* 3. Critical Low Stock Items */}
              {nextActions.criticalStock.map((stock) => (
                <View key={`stock-${stock.id}`} style={styles.actionCardStock}>
                  <View style={styles.actionCardHeader}>
                    <View style={styles.actionIconWrapStock}>
                      <Feather name="alert-triangle" size={14} color={colors.outOfStock} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.actionCardTitle}>Reorder Stock: {stock.name}</Text>
                      <Text style={styles.actionCardSub}>
                        Only {stock.quantity} unit(s) left • {stock.brand || 'Device Part'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.actionCardBtnRow}>
                    <TouchableOpacity
                      style={styles.actionBtnPrimary}
                      onPress={() => navigation.navigate('ItemDetailsScreen', { item: stock })}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.actionBtnPrimaryText}>View & Restock →</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.emptyDeliveryBox}>
              <Feather name="smile" size={26} color={colors.primary} style={{ marginBottom: 6 }} />
              <Text style={styles.emptyDeliveryTitle}>Everything Caught Up!</Text>
              <Text style={styles.emptyDeliverySub}>
                No pending customer follow-ups or critical low-stock items at this moment.
              </Text>
            </View>
          )}

          <View style={{ height: 40 }} />
      </ScrollView>

      <IMEIScannerModal
        visible={scannerVisible}
        onClose={() => setScannerVisible(false)}
        onScan={handleScanIMEI}
      />

      {/* Global + Quick Entry Floating Action Button */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => openQuickEntry('Enquiry')}
        activeOpacity={0.85}
        accessibilityLabel="Quick Entry"
      >
        <Feather name="plus" size={24} color={colors.textInverse} />
      </TouchableOpacity>

      <CustomerModal
        visible={quickEntryVisible}
        initialAction={quickEntryAction}
        initialImei={quickEntryImei}
        onClose={() => {
          setQuickEntryVisible(false);
          setQuickEntryImei('');
        }}
        onSuccess={() => loadDashboardData()}
      />

      <ItemModal
        visible={addItemVisible}
        mode="create"
        onClose={() => setAddItemVisible(false)}
        onSuccess={() => loadDashboardData()}
      />

      <CollectPaymentModal
        visible={Boolean(deliveryRepair)}
        mode="delivery"
        repair={deliveryRepair}
        customer={{
          id: deliveryRepair?.customer_id,
          name: deliveryRepair?.name || deliveryRepair?.customer_name,
          phone: deliveryRepair?.phone || deliveryRepair?.customer_phone,
        }}
        defaultAmount={Math.max(
          0,
          (Number(deliveryRepair?.estimated_cost) || 0) -
            (Number(deliveryRepair?.advance_paid) || 0)
        )}
        onClose={() => setDeliveryRepair(null)}
        onSuccess={() => {
          setDeliveryRepair(null);
          loadDashboardData();
        }}
      />
    </View>
  );
}

function StatBox({
  label,
  value,
  icon,
  onPress,
  highlight,
  highlightColor,
  highlightBg,
}) {
  return (
    <TouchableOpacity
      style={[
        styles.statBox,
        highlight && {
          backgroundColor: highlightBg || colors.lowStockBg,
          borderColor: highlightColor || colors.borderStrong,
        },
      ]}
      activeOpacity={0.7}
      onPress={onPress}
    >
      <View style={styles.statIconWrap}>
        <Feather
          name={icon}
          size={16}
          color={highlight ? highlightColor || colors.lowStock : colors.primary}
        />
      </View>
      <Text
        style={[
          styles.statValue,
          highlight && { color: highlightColor || colors.lowStock },
        ]}
      >
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statActionHint}>View →</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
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
    ...shadows.header,
    zIndex: 999,
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topContainer: {
    paddingHorizontal: layout.screenPaddingH,
    paddingTop: 12,
    paddingBottom: 4,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingTop: 8,
    paddingBottom: 88,
  },
  listContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingTop: 8,
    paddingBottom: 88,
    backgroundColor: colors.background,
    minHeight: '100%',
  },
  searchBar: {
    marginBottom: 10,
  },
  resultCount: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 10,
    textAlign: 'center',
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  statBox: {
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: borderRadius.md,
    width: '31%',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  statIconWrap: {
    marginBottom: 4,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.primary,
  },
  statLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
    marginTop: 2,
    textAlign: 'center',
  },
  statActionHint: {
    fontSize: 10,
    color: colors.accent,
    fontWeight: '700',
    marginTop: 4,
  },
  quickActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  quickActionBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    ...shadows.card,
  },
  quickActionIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
  },
  quickActionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  scannerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.lg,
    padding: 12,
    marginBottom: 14,
    ...shadows.card,
  },
  scannerBannerIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  scannerBannerTextWrap: {
    flex: 1,
    marginRight: 8,
  },
  scannerBannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scannerBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  smartTag: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  smartTagText: {
    color: colors.primary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  scannerBannerSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  enquiriesLink: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    padding: 12,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  enquiriesLinkIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lowStockBg,
    borderRadius: borderRadius.full,
    marginRight: 12,
  },
  enquiriesLinkText: {
    flex: 1,
  },
  enquiriesLinkTitle: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  enquiriesLinkSubtitle: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  enquiriesLinkCount: {
    minWidth: 26,
    height: 26,
    paddingHorizontal: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lowStockBg,
    borderRadius: borderRadius.full,
    marginRight: 8,
  },
  enquiriesLinkCountText: {
    color: colors.lowStock,
    fontSize: 12,
    fontWeight: '800',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    marginBottom: 6,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  deliveryCard: {
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: borderRadius.md,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  deliveryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  deliveryCustomerName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  deliverySub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
  },
  statusPillReady: {
    backgroundColor: colors.inStockBg,
  },
  statusPillProgress: {
    backgroundColor: colors.lowStockBg,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusPillTextReady: {
    color: colors.inStock,
  },
  statusPillTextProgress: {
    color: colors.lowStock,
  },
  deliveryNotes: {
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginBottom: 10,
  },
  deliveryActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  btnActionWhatsApp: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: borderRadius.sm,
  },
  btnActionCall: {
    flex: 0.7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: borderRadius.sm,
  },
  btnActionDeliver: {
    flex: 1.1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: borderRadius.sm,
  },
  btnActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  btnActionTextCall: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyDeliveryBox: {
    backgroundColor: colors.surface,
    padding: 18,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    ...shadows.card,
  },
  emptyDeliveryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 2,
  },
  emptyDeliverySub: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 16,
  },
  suggestionsContainer: {
    gap: 8,
  },
  actionCardInquiry: {
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: borderRadius.md,
    padding: 12,
    ...shadows.card,
  },
  actionCardOverdue: {
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: borderRadius.md,
    padding: 12,
    ...shadows.card,
  },
  actionCardStock: {
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: borderRadius.md,
    padding: 12,
    ...shadows.card,
  },
  actionCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  actionIconWrapInquiry: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.lowStockBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  actionIconWrapOverdue: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.outOfStockBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  actionIconWrapStock: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.outOfStockBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  actionCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  actionCardSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  actionCardBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  actionBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: borderRadius.sm,
  },
  actionBtnSecondaryText: {
    color: colors.inStock,
    fontSize: 12,
    fontWeight: '700',
  },
  actionBtnPrimary: {
    backgroundColor: colors.primary,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: borderRadius.sm,
  },
  actionBtnPrimaryText: {
    color: colors.textInverse,
    fontSize: 12,
    fontWeight: '700',
  },
  card: {
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: borderRadius.md,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
    marginRight: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
    fontSize: 11,
    fontWeight: '700',
    overflow: 'hidden',
  },
  badgeNormal: {
    backgroundColor: colors.surfaceSubtle,
    color: colors.primary,
  },
  badgeLow: {
    backgroundColor: colors.lowStockBg,
    color: colors.lowStock,
  },
  badgeOut: {
    backgroundColor: colors.outOfStockBg,
    color: colors.outOfStock,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  categoryPill: {
    backgroundColor: colors.surfaceSubtle,
    color: colors.primary,
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: borderRadius.sm,
  },
  metaText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
});
