// screens/CustomerDetailsScreen.js
import { Feather, FontAwesome5 } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AddDeviceModal from '../components/AddDeviceModal';
import CollectPaymentModal from '../components/CollectPaymentModal';
import CustomerModal from '../components/CustomerModal';
import EnquiryActionModal from '../components/EnquiryActionModal';
import PaginationFooter from '../components/PaginationFooter';
import RepairPartsModal from '../components/RepairPartsModal';
import StatusBadge from '../components/StatusBadge';
import { borderRadius, colors, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import {
  deleteCustomer,
  deleteRepair,
  formatTokenNumber,
  getCustomerById,
  getDevicesByCustomerId,
  getEnquiriesByCustomerId,
  getEnquiryById,
  getPartsByRepairId,
  getPaymentsByCustomerId,
  getRepairsByCustomerId,
  getSalesByCustomerId,
  removeRepairPart,
  updateRepairStatus,
} from '../database/Helper';
import {
  buildCustomerDevices,
  buildCustomerPaymentHistory,
  doesRepairMatchDevice,
  formatINR,
  matchCustomerAllEnquiries,
} from '../utils/customers';
import { formatIMEI } from '../utils/imei';
import { getMessageTemplates, renderMessageTemplate } from '../utils/messageTemplates';
import { usePagination } from '../utils/pagination';

const SECTION_PAGE_SIZE = 5;

const normalizeEnquiryProfile = (enq) => {
  if (!enq) return null;
  const rawStatus = enq.status || 'Open';
  const lowerStatus = String(rawStatus).toLowerCase();
  const isClosed =
    lowerStatus === 'converted' || lowerStatus === 'closed' || Boolean(enq.closed_at);
  return {
    ...enq,
    id: enq.id,
    enquiry_id: enq.id,
    customer_id: enq.customer_id || null,
    name: enq.customer_name || enq.name || 'Walk-in Enquiry',
    phone: enq.customer_phone || enq.phone || '',
    isEnquiry: true,
    status: isClosed ? 'Converted' : 'Enquiry',
    rawStatus,
  };
};

const formatDateLabel = (isoStr) => {
  if (!isoStr) return '';
  return String(isoStr).split('T')[0];
};

export default function CustomerDetailsScreen({ route }) {
  const incomingEnquiry = route.params?.enquiry;
  const incomingEnquiryId = route.params?.enquiryId || incomingEnquiry?.id;
  const incomingParam = route.params?.customer;
  const isEnquiryRoute = Boolean(
    incomingEnquiryId || incomingEnquiry || incomingParam?.isEnquiry
  );
  const selectedRepairId = route.params?.repairId;
  const isJobDetail = selectedRepairId != null;

  const [customer, setCustomer] = useState(
    isEnquiryRoute ? normalizeEnquiryProfile(incomingEnquiry || incomingParam) : incomingParam
  );
  const [devices, setDevices] = useState([]);
  const [repairs, setRepairs] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [enquiries, setEnquiries] = useState([]);
  const [customerPayments, setCustomerPayments] = useState([]);
  const [repairPartsById, setRepairPartsById] = useState({});
  const [selectedDeviceKey, setSelectedDeviceKey] = useState(null);
  const [showAllEnquiries, setShowAllEnquiries] = useState(false);
  const [loadingRepairs, setLoadingRepairs] = useState(false);
  const [addDeviceVisible, setAddDeviceVisible] = useState(false);
  const [editRepairTarget, setEditRepairTarget] = useState(null);
  const [paymentModalConfig, setPaymentModalConfig] = useState(null);
  const [partsModalRepair, setPartsModalRepair] = useState(null);
  const [enquiryActionConfig, setEnquiryActionConfig] = useState(null);
  const [customerModalConfig, setCustomerModalConfig] = useState(null);

  const { shopName, dataVersion, isOwner } = useShop();
  const navigation = useNavigation();

  useEffect(() => {
    if (isEnquiryRoute) {
      setCustomer(normalizeEnquiryProfile(incomingEnquiry || incomingParam));
    } else if (route.params?.customer) {
      setCustomer(route.params.customer);
    }
  }, [route.params?.customer, route.params?.enquiry, route.params?.enquiryId, isEnquiryRoute]);

  const loadCustomerAndRepairs = useCallback(async () => {
    if (isEnquiryRoute) {
      const targetEnquiryId = incomingEnquiryId || customer?.enquiry_id || customer?.id;
      try {
        setLoadingRepairs(true);
        const latestEnq = targetEnquiryId ? await getEnquiryById(targetEnquiryId) : null;
        const resolvedEnq = normalizeEnquiryProfile(
          latestEnq || incomingEnquiry || incomingParam || customer
        );
        if (resolvedEnq) {
          setCustomer(resolvedEnq);
          setRepairs([
            {
              id: resolvedEnq.enquiry_id || resolvedEnq.id,
              enquiry_id: resolvedEnq.enquiry_id || resolvedEnq.id,
              customer_id: resolvedEnq.customer_id,
              device_model: resolvedEnq.device_model || 'General Enquiry',
              imei: resolvedEnq.imei || '',
              issue: resolvedEnq.notes || '',
              status: resolvedEnq.status,
              estimated_cost: resolvedEnq.estimated_cost || 0,
              notes: resolvedEnq.notes || '',
              closed_at: resolvedEnq.closed_at || null,
              isInquiry: true,
            },
          ]);
        } else {
          setRepairs([]);
        }
        setDevices([]);
        setPurchases([]);
        setEnquiries([]);
      } catch (e) {
        console.error('Error loading enquiry details:', e);
      } finally {
        setLoadingRepairs(false);
      }
      return;
    }

    const custId =
      route.params?.customer?.customer_id ||
      route.params?.customer?.id ||
      customer?.customer_id ||
      customer?.id;
    if (!custId) {
      if (route.params?.customer) setCustomer(route.params.customer);
      return;
    }

    try {
      setLoadingRepairs(true);
      const latestCust = await getCustomerById(custId);
      const resolvedCust = latestCust || route.params?.customer || customer;
      if (latestCust) {
        setCustomer(latestCust);
      } else if (route.params?.customer) {
        setCustomer(route.params.customer);
      }

      const resolvedPhone = resolvedCust?.phone || '';
      const resolvedAltPhone = resolvedCust?.alt_phone || '';

      const [deviceRepairs, customerDevices, customerSales, customerEnquiries, paymentsList] =
        await Promise.all([
          getRepairsByCustomerId(custId),
          isJobDetail ? Promise.resolve([]) : getDevicesByCustomerId(custId),
          isJobDetail ? Promise.resolve([]) : getSalesByCustomerId(custId, resolvedPhone),
          isJobDetail
            ? Promise.resolve([])
            : getEnquiriesByCustomerId(custId, resolvedPhone, resolvedAltPhone),
          isJobDetail ? Promise.resolve([]) : getPaymentsByCustomerId(custId),
        ]);

      const targetRepairs = isJobDetail
        ? deviceRepairs?.filter((repair) => String(repair.id) === String(selectedRepairId)) || []
        : deviceRepairs || [];

      const partsEntries = await Promise.all(
        targetRepairs.map(async (r) => {
          if (!r?.id) return [String(r?.id), []];
          const list = await getPartsByRepairId(r.id).catch(() => []);
          return [String(r.id), list || []];
        })
      );
      setRepairPartsById(Object.fromEntries(partsEntries));

      if (isJobDetail) {
        setDevices([]);
        setRepairs(targetRepairs);
        setPurchases([]);
        setEnquiries([]);
        setCustomerPayments([]);
      } else {
        setDevices(customerDevices || []);
        setRepairs(deviceRepairs || []);
        setPurchases(customerSales || []);
        setEnquiries(matchCustomerAllEnquiries(customerEnquiries || [], resolvedCust));
        setCustomerPayments(paymentsList || []);
      }
    } catch (e) {
      console.error('Error loading customer details:', e);
      if (route.params?.customer) setCustomer(route.params.customer);
    } finally {
      setLoadingRepairs(false);
    }
  }, [
    route.params?.customer,
    customer?.id,
    isJobDetail,
    selectedRepairId,
    isEnquiryRoute,
    incomingEnquiryId,
  ]);

  useFocusEffect(
    useCallback(() => {
      loadCustomerAndRepairs();
    }, [loadCustomerAndRepairs, dataVersion])
  );

  const customerDevices = useMemo(
    () => buildCustomerDevices(devices, repairs),
    [devices, repairs]
  );

  const selectedDevice = useMemo(
    () => customerDevices.find((d) => d.deviceKey === selectedDeviceKey) || null,
    [customerDevices, selectedDeviceKey]
  );

  const filteredRepairs = useMemo(() => {
    if (!selectedDevice || isJobDetail) return repairs;
    return repairs.filter((r) => doesRepairMatchDevice(r, selectedDevice));
  }, [repairs, selectedDevice, isJobDetail]);

  const openEnquiries = useMemo(
    () =>
      enquiries.filter((enq) => {
        const st = String(enq?.status || '').toLowerCase();
        return st !== 'converted' && st !== 'closed' && !enq?.closed_at;
      }),
    [enquiries]
  );

  const displayedEnquiries = showAllEnquiries ? enquiries : openEnquiries;

  const paymentSummary = useMemo(
    () => buildCustomerPaymentHistory(repairs, purchases, customerPayments),
    [repairs, purchases, customerPayments]
  );

  const devicesPage = usePagination(customerDevices, {
    pageSize: SECTION_PAGE_SIZE,
    resetDeps: [customer?.id, customerDevices.length],
  });
  const enquiriesPage = usePagination(displayedEnquiries, {
    pageSize: SECTION_PAGE_SIZE,
    resetDeps: [customer?.id, displayedEnquiries.length, showAllEnquiries],
  });
  const repairsPage = usePagination(filteredRepairs, {
    pageSize: SECTION_PAGE_SIZE,
    resetDeps: [customer?.id, filteredRepairs.length, selectedDeviceKey],
  });
  const purchasesPage = usePagination(purchases, {
    pageSize: SECTION_PAGE_SIZE,
    resetDeps: [customer?.id, purchases.length],
  });
  const paymentsPage = usePagination(paymentSummary.entries, {
    pageSize: SECTION_PAGE_SIZE,
    resetDeps: [customer?.id, paymentSummary.entries.length],
  });

  if (!customer) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>No customer record selected.</Text>
        </View>
      </SafeAreaView>
    );
  }

  let totalEstimated = 0;
  let totalAdvance = 0;
  let activeCount = 0;
  repairs.forEach((r) => {
    const isRInquiry =
      r.isInquiry ||
      r.status === 'Inquiry' ||
      r.status === 'Enquiry' ||
      (r.purpose &&
        (r.purpose.toLowerCase().includes('inquiry') ||
          r.purpose.toLowerCase().includes('enquiry')));

    if (!isRInquiry) {
      const est = parseFloat(r.estimated_cost) || 0;
      const rawAdv = parseFloat(r.advance_paid) || 0;
      const isDelivered = r.status === 'Delivered';
      const isKhataRepair = isDelivered && r.payment_mode === 'Khata';
      const adv = isDelivered && !isKhataRepair ? Math.max(est, rawAdv) : rawAdv;
      totalEstimated += est;
      totalAdvance += adv;
      if (!isDelivered) {
        activeCount++;
      }
    }
  });
  const totalBalanceDue =
    Math.max(0, totalEstimated - totalAdvance) + (paymentSummary.khataSalesDue || 0);
  const totalPurchasesSpend = paymentSummary.totalPurchasesSpend || 0;

  const isEnquiryProfile = isEnquiryRoute;
  const isConvertedEnquiryProfile =
    isEnquiryProfile &&
    (String(customer?.status || '').toLowerCase() === 'converted' ||
      String(customer?.status || '').toLowerCase() === 'closed' ||
      Boolean(customer?.closed_at) ||
      Boolean(customer?.converted_repair_id));

  const getCleanPhone = (phoneStr) => {
    if (!phoneStr) return '';
    const digits = phoneStr.replace(/\D/g, '');
    if (digits.length === 10) return `91${digits}`;
    return digits;
  };

  const hasValidPhone = Boolean(
    customer.phone && customer.phone.replace(/[^0-9]/g, '').length >= 6
  );

  const handleCall = () => {
    if (!customer.phone) return;
    Linking.openURL(`tel:${customer.phone}`).catch(() => {
      Alert.alert('Unable to Dial', 'Could not open phone dialer.');
    });
  };

  const handleWhatsAppCustomer = () => {
    const clean = getCleanPhone(customer.phone);
    if (!clean) {
      Alert.alert('No Phone', 'No mobile number available for WhatsApp.');
      return;
    }
    const msg = encodeURIComponent(
      `Hello ${customer.name}, greetings from ${shopName || 'Cellventory'}!`
    );
    Linking.openURL(`https://wa.me/${clean}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const handleUpdateDeviceStatus = async (repair, newStatus) => {
    if (newStatus === 'Delivered' && repair.status !== 'Ready for Delivery') {
      Alert.alert(
        'Mark Ready First',
        `Please mark ${repair.device_model || 'this device'} as Ready for Delivery before marking it Delivered.`
      );
      return;
    }

    const est = parseFloat(repair.estimated_cost) || 0;
    const adv = parseFloat(repair.advance_paid) || 0;
    const bal = Math.max(0, est - adv);

    if (newStatus === 'Delivered') {
      setPaymentModalConfig({
        mode: 'delivery',
        repair,
        defaultAmount: bal,
      });
      return;
    }

    try {
      await updateRepairStatus(repair.id, newStatus);
      loadCustomerAndRepairs();
      Alert.alert('Status Updated', `${repair.device_model} marked as "${newStatus}".`);
    } catch (err) {
      console.error('Update status error:', err);
      Alert.alert('Error', 'Failed to update device status.');
    }
  };

  const handleSendKhataReminder = async () => {
    const clean = getCleanPhone(customer.phone);
    if (!clean) {
      Alert.alert('No Phone', 'No mobile number available for WhatsApp.');
      return;
    }
    const templates = await getMessageTemplates();
    const msg = encodeURIComponent(
      renderMessageTemplate(templates.khataReminder, {
        customer: customer.name || 'Customer',
        device: customer.device_model || 'device',
        shop: shopName || 'Cellventory',
        amount: formatINR(totalBalanceDue),
      })
    );
    Linking.openURL(`https://wa.me/${clean}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const handleRemoveRepairPart = (part) => {
    Alert.alert(
      'Remove Spare Part',
      `Remove ${part.item_name} (Qty ${part.quantity}) and restore it to inventory?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove & Restore',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeRepairPart(part.id);
              loadCustomerAndRepairs();
            } catch (err) {
              Alert.alert('Error', err?.message || 'Could not remove part.');
            }
          },
        },
      ]
    );
  };

  const handleSendJobSheetWhatsApp = (repair) => {
    const clean =
      getCleanPhone(customer.phone) ||
      getCleanPhone(customer.alt_phone) ||
      getCleanPhone(repair.alt_phone);
    if (!clean) {
      Alert.alert('No Phone', 'No mobile number available for WhatsApp.');
      return;
    }

    const est = parseFloat(repair.estimated_cost) || 0;
    const adv = parseFloat(repair.advance_paid) || 0;
    const bal = Math.max(0, est - adv);
    const altContact = repair.alt_phone || customer.alt_phone;

    const lines = [
      `📱 *REPAIR ESTIMATE & JOB SHEET*`,
      `🏪 *${shopName || 'Cellventory'}*`,
      `🎟️ *Token No:* #${formatTokenNumber(repair.id)}`,
      `--------------------------------`,
      `👤 *Customer:* ${customer.name}`,
      customer.phone ? `📞 *Phone:* ${customer.phone}` : null,
      altContact ? `📱 *Alt Contact:* ${altContact}` : null,
      `📱 *Device:* ${repair.device_model}`,
      repair.imei ? `🔢 *IMEI:* ${formatIMEI(repair.imei)}` : null,
      `🔐 *Device Passcode:* ${
        repair.passcode_disabled ? 'Disabled / None' : repair.passcode || 'Not Provided'
      }`,
      `📦 *Intake Checklist:*`,
      `• SIM Card: ${repair.sim_returned ? 'Returned to Customer' : 'Retained with Shop'}`,
      `• Memory Card: ${repair.sd_returned ? 'Returned to Customer' : 'None / Not Present'}`,
      repair.issue ? `📝 *Reported Issue:* ${repair.issue}` : null,
      repair.delivery_date ? `📅 *Promised Date:* ${repair.delivery_date}` : null,
      `--------------------------------`,
      est > 0 ? `💰 *Est. Amount:* ₹${est}` : null,
      adv > 0 ? `💵 *Advance Paid:* ₹${adv}` : null,
      bal > 0
        ? `⚠️ *Balance Due on Pickup:* ₹${bal}`
        : est > 0
        ? `✅ *Balance:* Fully Paid`
        : null,
      `🔄 *Status:* ${repair.status || 'In Progress'}`,
      `--------------------------------`,
      `Thank you for trusting ${shopName || 'our shop'}! 🙏`,
    ].filter(Boolean);

    const msg = encodeURIComponent(lines.join('\n'));
    Linking.openURL(`https://wa.me/${clean}?text=${msg}`).catch(() => {
      Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
    });
  };

  const handleDeleteRepair = (repair) => {
    Alert.alert(
      'Delete Repair Record',
      `Are you sure you want to delete the repair record for ${repair.device_model}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteRepair(repair.id);
              loadCustomerAndRepairs();
              Alert.alert('Deleted', 'Repair record removed.');
            } catch (err) {
              Alert.alert('Error', 'Failed to delete repair.');
            }
          },
        },
      ]
    );
  };

  const handleDeleteCustomer = () => {
    Alert.alert(
      'Delete Customer',
      `Delete customer ${customer.name} and all their linked repair orders? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Customer',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteCustomer(customer.id);
              navigation.goBack();
            } catch (err) {
              Alert.alert('Error', 'Failed to delete customer.');
            }
          },
        },
      ]
    );
  };

  const openConvertEnquiryModal = (enq, targetAction) => {
    const devModel =
      enq.device_model &&
      enq.device_model !== 'Device Inquiry' &&
      enq.device_model !== 'General Enquiry' &&
      enq.device_model !== 'Device'
        ? enq.device_model
        : customer.device_model || '';
    const imeiVal = enq.imei || customer.imei || '';
    const notesVal = enq.issue || enq.notes || customer.notes || '';
    const rawEstCost =
      enq.estimated_cost && Number(enq.estimated_cost) > 0
        ? String(enq.estimated_cost)
        : customer.estimated_cost && Number(customer.estimated_cost) > 0
        ? String(customer.estimated_cost)
        : '';

    let finalEstCost = rawEstCost;
    if (!finalEstCost && notesVal) {
      const match = String(notesVal).match(
        /(?:quote|estimate|cost|price|₹|rs\.?|inr)[:\s]+(\d+(?:\.\d+)?)/i
      );
      if (match && match[1]) finalEstCost = match[1];
    }

    setCustomerModalConfig({
      mode: 'create',
      initialAction: targetAction,
      sourceInquiryId: enq.enquiry_id || enq.id,
      initialCustomer: {
        ...customer,
        device_model: devModel,
        imei: imeiVal,
        notes: notesVal,
        estimated_cost: finalEstCost,
      },
    });
  };

  const copyToClipboard = async (text, label) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', `${label} copied to clipboard!`);
  };

  const todayStr = new Date().toISOString().split('T')[0];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      {/* Top Navigation Bar */}
      <View style={styles.navBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Feather name="arrow-left" size={22} color={colors.primary} />
        </TouchableOpacity>
        <Text style={styles.navTitle} numberOfLines={1}>
          {isJobDetail ? 'Repair Job' : isEnquiryProfile ? 'Enquiry Details' : 'Customer Profile'}
        </Text>
        {isJobDetail || !isOwner ? (
          <View style={styles.navActionPlaceholder} />
        ) : (
          <TouchableOpacity
            style={styles.deleteNavBtn}
            onPress={handleDeleteCustomer}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Feather name="trash-2" size={19} color={colors.outOfStock} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {!isJobDetail && (
          <>
            {/* Customer Identity Hero Card */}
            <View style={styles.heroCard}>
              <View style={styles.heroRow}>
                <View style={styles.avatarWrap}>
                  <Text style={styles.avatarText}>
                    {customer.name?.trim()?.charAt(0).toUpperCase() || 'C'}
                  </Text>
                </View>

                <View style={styles.heroInfo}>
                  <View style={styles.nameRow}>
                    <Text style={styles.customerName} numberOfLines={1}>
                      {customer.name}
                    </Text>
                    <TouchableOpacity
                      onPress={() =>
                        setCustomerModalConfig({
                          mode: 'edit',
                          initialCustomer: customer,
                        })
                      }
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Feather
                        name="edit-2"
                        size={14}
                        color={colors.textSecondary}
                        style={{ marginLeft: 8 }}
                      />
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.customerPhone}>{customer.phone || 'No phone number'}</Text>
                  {customer.alt_phone ? (
                    <Text style={styles.altPhoneText}>Alt: {customer.alt_phone}</Text>
                  ) : null}

                  <View style={styles.badgeRow}>
                    {!isEnquiryProfile && (
                      <>
                        <View style={styles.infoPill}>
                          <Feather
                            name="smartphone"
                            size={10}
                            color={colors.primary}
                            style={{ marginRight: 4 }}
                          />
                          <Text style={styles.infoPillText}>
                            {customerDevices.length}{' '}
                            {customerDevices.length === 1 ? 'Device' : 'Devices'}
                          </Text>
                        </View>
                        <View style={styles.infoPill}>
                          <Feather
                            name="tool"
                            size={10}
                            color={colors.primary}
                            style={{ marginRight: 4 }}
                          />
                          <Text style={styles.infoPillText}>
                            {repairs.length} {repairs.length === 1 ? 'Repair' : 'Repairs'}
                          </Text>
                        </View>
                        <View style={styles.infoPill}>
                          <Feather
                            name="help-circle"
                            size={10}
                            color={colors.primary}
                            style={{ marginRight: 4 }}
                          />
                          <Text style={styles.infoPillText}>
                            {enquiries.length} {enquiries.length === 1 ? 'Enquiry' : 'Enquiries'}
                          </Text>
                        </View>
                        <View style={styles.infoPill}>
                          <Feather
                            name="shopping-bag"
                            size={10}
                            color={colors.primary}
                            style={{ marginRight: 4 }}
                          />
                          <Text style={styles.infoPillText}>
                            {purchases.length} {purchases.length === 1 ? 'Purchase' : 'Purchases'}
                          </Text>
                        </View>
                        {openEnquiries.length > 0 && (
                          <View style={styles.openEnquiryCountPill}>
                            <Text style={styles.openEnquiryCountText}>
                              {openEnquiries.length} Open
                            </Text>
                          </View>
                        )}
                      </>
                    )}
                    {isEnquiryProfile && !isConvertedEnquiryProfile && (
                      <StatusBadge label="Open Enquiry" tone="warning" />
                    )}
                    {isConvertedEnquiryProfile && (
                      <StatusBadge label="Converted / Closed" tone="success" />
                    )}
                  </View>
                </View>
              </View>

              {(customer.email || customer.address || customer.notes) && (
                <View style={styles.profileMetaWell}>
                  {customer.email ? (
                    <Text style={styles.profileMetaLine} numberOfLines={1}>
                      Email: {customer.email}
                    </Text>
                  ) : null}
                  {customer.address ? (
                    <Text style={styles.profileMetaLine} numberOfLines={2}>
                      Address: {customer.address}
                    </Text>
                  ) : null}
                  {customer.notes ? (
                    <Text style={styles.profileMetaLine} numberOfLines={2}>
                      Notes: {customer.notes}
                    </Text>
                  ) : null}
                </View>
              )}

              {/* Quick Communication Buttons */}
              <View style={styles.quickActionsRow}>
                {hasValidPhone ? (
                  <>
                    <TouchableOpacity
                      style={styles.quickCallBtn}
                      onPress={handleCall}
                      activeOpacity={0.8}
                    >
                      <Feather
                        name="phone-call"
                        size={14}
                        color={colors.textInverse}
                        style={{ marginRight: 6 }}
                      />
                      <Text style={styles.quickCallBtnText}>Call</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.quickWaBtn}
                      onPress={handleWhatsAppCustomer}
                      activeOpacity={0.8}
                    >
                      <FontAwesome5
                        name="whatsapp"
                        size={15}
                        color={colors.inStock}
                        style={{ marginRight: 6 }}
                      />
                      <Text style={styles.quickWaBtnText}>WhatsApp</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    style={styles.addPhoneBtn}
                    onPress={() =>
                      setCustomerModalConfig({
                        mode: 'edit',
                        initialCustomer: customer,
                      })
                    }
                    activeOpacity={0.8}
                  >
                    <Feather
                      name="phone"
                      size={14}
                      color={colors.primary}
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.addPhoneBtnText}>+ Add Mobile Number</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Aggregate Khata Summary Card */}
            {!isEnquiryProfile && (
              <View style={styles.khataCard}>
                <View style={styles.khataHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Feather
                      name="book-open"
                      size={14}
                      color={colors.primary}
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.khataTitle}>Khata & Billing</Text>
                  </View>
                  {activeCount > 0 && (
                    <View style={styles.activeJobsPill}>
                      <Text style={styles.activeJobsText}>{activeCount} Active</Text>
                    </View>
                  )}
                </View>

                <View style={styles.khataGrid}>
                  <View style={styles.khataCol}>
                    <Text style={styles.khataLabel}>Total Billed</Text>
                    <Text style={styles.khataValue}>{formatINR(paymentSummary.totalBilled)}</Text>
                  </View>
                  <View style={styles.khataDivider} />
                  <View style={styles.khataCol}>
                    <Text style={styles.khataLabel}>Total Paid</Text>
                    <Text style={[styles.khataValue, { color: colors.inStock }]}>
                      {formatINR(paymentSummary.totalPaid)}
                    </Text>
                  </View>
                  <View style={styles.khataDivider} />
                  <View style={styles.khataCol}>
                    <Text style={styles.khataLabel}>Balance Due</Text>
                    <Text
                      style={[
                        styles.khataValue,
                        { color: totalBalanceDue > 0 ? colors.outOfStock : colors.inStock },
                      ]}
                    >
                      {formatINR(totalBalanceDue)}
                    </Text>
                  </View>
                </View>

                <View style={styles.khataActionRow}>
                  <TouchableOpacity
                    style={styles.khataPayBtn}
                    onPress={() =>
                      setPaymentModalConfig({
                        mode: 'settlement',
                        defaultAmount: totalBalanceDue,
                      })
                    }
                    activeOpacity={0.8}
                  >
                    <Feather name="credit-card" size={13} color={colors.textInverse} style={{ marginRight: 5 }} />
                    <Text style={styles.khataPayBtnText}>
                      {totalBalanceDue > 0 ? 'Settle Khata' : 'Record Payment'}
                    </Text>
                  </TouchableOpacity>

                  {totalBalanceDue > 0 && hasValidPhone && (
                    <TouchableOpacity
                      style={styles.khataWaBtn}
                      onPress={handleSendKhataReminder}
                      activeOpacity={0.8}
                    >
                      <FontAwesome5 name="whatsapp" size={13} color={colors.inStock} style={{ marginRight: 5 }} />
                      <Text style={styles.khataWaBtnText}>Reminder</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}
          </>
        )}

        {/* Registered Devices Section */}
        {!isJobDetail && !isEnquiryProfile && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitle}>Devices</Text>
                <Text style={styles.sectionSubtitle}>
                  {customerDevices.length}{' '}
                  {customerDevices.length === 1 ? 'device' : 'devices'}
                  {selectedDevice ? ' · Tap selected to clear filter' : ''}
                </Text>
              </View>
            </View>

            {customerDevices.length === 0 ? (
              <View style={styles.emptyCardCompact}>
                <Feather
                  name="smartphone"
                  size={16}
                  color={colors.textMuted}
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.emptyCardSub}>No devices recorded for this customer.</Text>
              </View>
            ) : (
              <>
                {devicesPage.visibleItems.map((dev, idx) => {
                  const isSelected = selectedDeviceKey === dev.deviceKey;
                  return (
                    <TouchableOpacity
                      key={dev.deviceKey || (dev.id ? `dev-${dev.id}` : `dev-idx-${idx}`)}
                      style={[
                        styles.registeredDeviceCard,
                        isSelected && styles.registeredDeviceCardSelected,
                      ]}
                      activeOpacity={0.75}
                      onPress={() =>
                        setSelectedDeviceKey((prev) =>
                          prev === dev.deviceKey ? null : dev.deviceKey
                        )
                      }
                    >
                      <View style={styles.registeredDeviceHeader}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.registeredDeviceTitle} numberOfLines={1}>
                            {dev.brand ? `${dev.brand} ` : ''}
                            {dev.model || 'Unknown Device'}
                          </Text>
                          {dev.device_type ? (
                            <Text style={styles.registeredDeviceMeta}>{dev.device_type}</Text>
                          ) : null}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          {dev.repairCount > 0 && (
                            <View style={styles.deviceRepairCountPill}>
                              <Text style={styles.deviceRepairCountText}>
                                {dev.repairCount} {dev.repairCount === 1 ? 'Repair' : 'Repairs'}
                              </Text>
                            </View>
                          )}
                          {dev.created_at ? (
                            <Text style={styles.purchaseDate}>
                              {formatDateLabel(dev.created_at)}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {dev.imei ? (
                        <View style={styles.imeiRow}>
                          <Text style={styles.registeredDeviceMeta}>
                            IMEI: {formatIMEI(dev.imei)}
                          </Text>
                          <TouchableOpacity
                            onPress={() => copyToClipboard(dev.imei, 'IMEI')}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            style={{ marginLeft: 6 }}
                          >
                            <Feather name="copy" size={11} color={colors.primary} />
                          </TouchableOpacity>
                        </View>
                      ) : null}
                      {dev.serial_number ? (
                        <Text style={styles.registeredDeviceMeta}>S/N: {dev.serial_number}</Text>
                      ) : null}
                      {dev.notes ? (
                        <Text style={styles.purchaseNotes} numberOfLines={2}>
                          {dev.notes}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
                <PaginationFooter
                  compact
                  visibleCount={devicesPage.visibleCount}
                  totalCount={devicesPage.totalCount}
                  pageSize={SECTION_PAGE_SIZE}
                  itemLabel="Device"
                  onLoadMore={devicesPage.loadMore}
                  onReset={devicesPage.reset}
                />
              </>
            )}
          </View>
        )}

        {/* Enquiries Section (Open by default, toggle for All) */}
        {!isJobDetail && !isEnquiryProfile && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <View>
                  <Text style={styles.sectionTitle}>Enquiries</Text>
                  <Text style={styles.sectionSubtitle}>
                    {showAllEnquiries
                      ? `${enquiries.length} ${enquiries.length === 1 ? 'enquiry' : 'enquiries'} total`
                      : `${openEnquiries.length} open ${openEnquiries.length === 1 ? 'enquiry' : 'enquiries'}`}
                  </Text>
                </View>
                {openEnquiries.length > 0 && (
                  <View style={styles.openEnquiryCountPill}>
                    <Text style={styles.openEnquiryCountText}>
                      {openEnquiries.length} Action Needed
                    </Text>
                  </View>
                )}
              </View>
              {enquiries.length > openEnquiries.length && (
                <TouchableOpacity
                  style={styles.enquiryToggleBtn}
                  onPress={() => setShowAllEnquiries((prev) => !prev)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.enquiryToggleBtnText}>
                    {showAllEnquiries ? 'Open Only' : `Show All (${enquiries.length})`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {displayedEnquiries.length === 0 ? (
              <View style={styles.emptyCardCompact}>
                <Feather
                  name="help-circle"
                  size={16}
                  color={colors.textMuted}
                  style={{ marginRight: 8 }}
                />
                <Text style={[styles.emptyCardSub, { flex: 1 }]}>
                  {enquiries.length === 0
                    ? 'No enquiries logged for this customer.'
                    : 'No open enquiries.'}
                </Text>
                {enquiries.length > openEnquiries.length && !showAllEnquiries && (
                  <TouchableOpacity
                    onPress={() => setShowAllEnquiries(true)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.enquiryToggleBtnText}>
                      Show All ({enquiries.length})
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <>
                {enquiriesPage.visibleItems.map((enq) => {
                const lowerSt = String(enq.status || '').toLowerCase();
                const isClosed =
                  lowerSt === 'converted' || lowerSt === 'closed' || Boolean(enq.closed_at);
                return (
                  <View
                    key={`cust-enq-${enq.id}`}
                    style={isClosed ? styles.closedEnquiryCard : styles.highlightEnquiryCard}
                  >
                    <View
                      style={[
                        styles.accentStripe,
                        { backgroundColor: isClosed ? colors.borderStrong : colors.lowStock },
                      ]}
                    />
                    <View style={styles.cardBodyInner}>
                      <View style={styles.deviceCardHeader}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.deviceModelText} numberOfLines={1}>
                            {enq.device_model || 'General Enquiry'}
                          </Text>
                          {enq.created_at ? (
                            <Text style={styles.devicePurposeText}>
                              Logged {formatDateLabel(enq.created_at)}
                            </Text>
                          ) : null}
                        </View>
                        <StatusBadge
                          label={isClosed ? enq.status || 'Closed' : 'Open Enquiry'}
                          tone={isClosed ? 'neutral' : 'warning'}
                        />
                      </View>

                      {enq.notes ? <Text style={styles.enquiryNotesText}>{enq.notes}</Text> : null}

                      <View style={styles.enquiryMetaRow}>
                        {enq.imei ? (
                          <Text style={styles.enquiryMetaText}>IMEI: {formatIMEI(enq.imei)}</Text>
                        ) : null}
                        {Number(enq.estimated_cost) > 0 ? (
                          <Text style={styles.enquiryQuoteText}>
                            Quoted: {formatINR(enq.estimated_cost)}
                          </Text>
                        ) : null}
                      </View>

                      {!isClosed && (
                        <View style={styles.deviceCardActions}>
                          <TouchableOpacity
                            style={styles.convertInquiryBtn}
                            onPress={() => openConvertEnquiryModal(enq, 'Repair')}
                            activeOpacity={0.8}
                          >
                            <Feather
                              name="tool"
                              size={13}
                              color={colors.textInverse}
                              style={{ marginRight: 5 }}
                            />
                            <Text style={styles.convertInquiryBtnText}>Repair</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.convertSaleBtn}
                            onPress={() => openConvertEnquiryModal(enq, 'Purchase')}
                            activeOpacity={0.8}
                          >
                            <Feather
                              name="shopping-bag"
                              size={13}
                              color={colors.textInverse}
                              style={{ marginRight: 5 }}
                            />
                            <Text style={styles.convertInquiryBtnText}>Sale</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.iconSmallBtn}
                            onPress={() => setEnquiryActionConfig({ mode: 'edit', enquiry: enq })}
                            accessibilityLabel="Edit enquiry"
                          >
                            <Feather name="edit-2" size={13} color={colors.primary} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.iconSmallBtn}
                            onPress={() => setEnquiryActionConfig({ mode: 'close', enquiry: enq })}
                            accessibilityLabel="Close enquiry"
                          >
                            <Feather name="x-circle" size={13} color={colors.outOfStock} />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </View>
                );
                })}
                <PaginationFooter
                  compact
                  visibleCount={enquiriesPage.visibleCount}
                  totalCount={enquiriesPage.totalCount}
                  pageSize={SECTION_PAGE_SIZE}
                  itemLabel="Enquiry"
                  itemLabelPlural="Enquiries"
                  onLoadMore={enquiriesPage.loadMore}
                  onReset={enquiriesPage.reset}
                />
              </>
            )}
          </View>
        )}

        {/* Devices & Repairs Section */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.sectionTitle}>
                {isJobDetail
                  ? 'Repair Job Details'
                  : isEnquiryProfile
                  ? 'Enquiry Details'
                  : 'Repairs'}
              </Text>
              {!isJobDetail && (
                <Text style={styles.sectionSubtitle}>
                  {isEnquiryProfile
                    ? 'Not yet converted to a repair or purchase'
                    : selectedDevice
                    ? `${filteredRepairs.length} ${filteredRepairs.length === 1 ? 'repair' : 'repairs'} for ${selectedDevice.brand ? `${selectedDevice.brand} ` : ''}${selectedDevice.model}`
                    : `${repairs.length} ${repairs.length === 1 ? 'record' : 'records'} linked`}
                </Text>
              )}
            </View>
            {!isJobDetail && !isEnquiryProfile && selectedDevice && (
              <TouchableOpacity
                style={styles.deviceFilterChip}
                onPress={() => setSelectedDeviceKey(null)}
                activeOpacity={0.75}
              >
                <Text style={styles.deviceFilterChipText}>Show All</Text>
              </TouchableOpacity>
            )}
            {!isJobDetail && !isEnquiryProfile && (
              <TouchableOpacity
                style={styles.addDeviceBtn}
                onPress={() => setAddDeviceVisible(true)}
                activeOpacity={0.8}
              >
                <Feather
                  name="plus"
                  size={14}
                  color={colors.textInverse}
                  style={{ marginRight: 4 }}
                />
                <Text style={styles.addDeviceBtnText}>Add Device</Text>
              </TouchableOpacity>
            )}
          </View>

          {loadingRepairs ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 20 }} />
          ) : filteredRepairs.length === 0 ? (
            <View style={styles.emptyCard}>
              <Feather name="tool" size={24} color={colors.textMuted} style={{ marginBottom: 6 }} />
              <Text style={styles.emptyCardTitle}>
                {isJobDetail ? 'Repair Job Not Found' : 'No Repairs Recorded'}
              </Text>
              <Text style={styles.emptyCardSub}>
                {isJobDetail
                  ? 'This repair may have been removed.'
                  : 'Tap "+ Add Device" above to intake a phone for repair.'}
              </Text>
            </View>
          ) : (
            <>
              {repairsPage.visibleItems.map((repair, idx) => {
              const isInquiryItem =
                repair.isInquiry ||
                repair.status === 'Inquiry' ||
                repair.status === 'Enquiry' ||
                (repair.purpose &&
                  (repair.purpose.toLowerCase().includes('inquiry') ||
                    repair.purpose.toLowerCase().includes('enquiry')));
              const isConvertedInquiry =
                isInquiryItem &&
                (isConvertedEnquiryProfile ||
                  String(repair.status || '').toLowerCase() === 'converted' ||
                  String(repair.status || '').toLowerCase() === 'closed' ||
                  Boolean(repair.closed_at));
              const isDelivered = repair.status === 'Delivered';
              const isReady = repair.status === 'Ready for Delivery';
              const isOverdue =
                repair.delivery_date &&
                repair.delivery_date < todayStr &&
                repair.delivery_date !== '' &&
                !isDelivered &&
                !isInquiryItem;

              const rEst = parseFloat(repair.estimated_cost) || 0;
              const rAdv = parseFloat(repair.advance_paid) || 0;
              const rReceived = isDelivered ? Math.max(rEst, rAdv) : rAdv;
              const rBal = isDelivered ? 0 : Math.max(0, rEst - rAdv);

              const badgeLabel = isConvertedInquiry
                ? 'Closed'
                : isInquiryItem
                ? 'Enquiry'
                : isDelivered
                ? 'Delivered'
                : isOverdue
                ? 'Overdue'
                : isReady
                ? 'Ready'
                : 'In Progress';

              const badgeTone = isConvertedInquiry
                ? 'neutral'
                : isInquiryItem
                ? 'warning'
                : isDelivered
                ? 'neutral'
                : isOverdue
                ? 'danger'
                : isReady
                ? 'success'
                : 'warning';

              const stripeColor =
                badgeTone === 'danger'
                  ? colors.outOfStock
                  : badgeTone === 'success'
                  ? colors.inStock
                  : badgeTone === 'warning'
                  ? colors.lowStock
                  : colors.borderStrong;

              const RepairCardWrapper = isJobDetail || !repair.id ? View : TouchableOpacity;
              const repairCardWrapperProps =
                isJobDetail || !repair.id
                  ? {}
                  : {
                      activeOpacity: 0.78,
                      onPress: () =>
                        navigation.push('CustomerDetailsScreen', {
                          customer,
                          repairId: repair.id,
                        }),
                    };

              return (
                <RepairCardWrapper
                  key={repair.id ? `repair-${repair.id}` : `idx-${idx}`}
                  style={styles.deviceCard}
                  {...repairCardWrapperProps}
                >
                  <View style={[styles.accentStripe, { backgroundColor: stripeColor }]} />
                  <View style={styles.cardBodyInner}>
                    {/* Device Header */}
                    <View style={styles.deviceCardHeader}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={styles.deviceModelText} numberOfLines={1}>
                          {repair.device_model}
                        </Text>
                        {repair.purpose ? (
                          <Text style={styles.devicePurposeText}>{repair.purpose}</Text>
                        ) : null}
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <StatusBadge label={badgeLabel} tone={badgeTone} />
                        {!isJobDetail && repair.id ? (
                          <Feather name="chevron-right" size={16} color={colors.textMuted} />
                        ) : null}
                      </View>
                    </View>

                    {/* Compact 2-Column Metadata Grid */}
                    <View style={styles.metaGrid}>
                      {!isInquiryItem && (
                        <View style={styles.metaGridRow}>
                          <View style={styles.metaGridCell}>
                            <Text style={styles.metaCellLabel}>Token</Text>
                            <Text style={styles.metaCellValue}>
                              #{formatTokenNumber(repair.id)}
                            </Text>
                          </View>
                          <View style={styles.metaGridCell}>
                            <Text style={styles.metaCellLabel}>Due Date</Text>
                            <Text
                              style={[
                                styles.metaCellValue,
                                isOverdue && { color: colors.outOfStock },
                              ]}
                            >
                              {repair.delivery_date || 'Not set'}
                            </Text>
                          </View>
                        </View>
                      )}

                      {(repair.imei || !isInquiryItem) && (
                        <View style={styles.metaGridRow}>
                          {repair.imei ? (
                            <View style={styles.metaGridCell}>
                              <Text style={styles.metaCellLabel}>IMEI</Text>
                              <View style={styles.imeiRow}>
                                <Text style={styles.metaCellValue} numberOfLines={1}>
                                  {formatIMEI(repair.imei)}
                                </Text>
                                <TouchableOpacity
                                  onPress={() => copyToClipboard(repair.imei, 'IMEI')}
                                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                  style={{ marginLeft: 5 }}
                                >
                                  <Feather name="copy" size={11} color={colors.primary} />
                                </TouchableOpacity>
                              </View>
                            </View>
                          ) : null}
                          {!isInquiryItem && (
                            <View style={styles.metaGridCell}>
                              <Text style={styles.metaCellLabel}>Passcode</Text>
                              <Text style={styles.metaCellValue} numberOfLines={1}>
                                {repair.passcode_disabled
                                  ? 'Disabled'
                                  : repair.passcode || 'Not provided'}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}

                      {!isInquiryItem && (
                        <View style={styles.metaGridFull}>
                          <Text style={styles.metaCellLabel}>Checklist</Text>
                          <Text style={styles.metaCellValue}>
                            SIM: {repair.sim_returned ? 'Returned' : 'Retained'} · SD:{' '}
                            {repair.sd_returned ? 'Returned' : 'None'}
                          </Text>
                        </View>
                      )}

                      {repair.issue ? (
                        <View style={styles.metaGridFull}>
                          <Text style={styles.metaCellLabel}>Fault / Notes</Text>
                          <Text style={styles.metaCellValue}>{repair.issue}</Text>
                        </View>
                      ) : null}

                      {!isInquiryItem && (repair.assigned_to || Number(repair.warranty_days) > 0) && (
                        <View style={styles.metaGridRow}>
                          {repair.assigned_to ? (
                            <View style={styles.metaGridCell}>
                              <Text style={styles.metaCellLabel}>Technician</Text>
                              <Text style={styles.metaCellValue}>{repair.assigned_to}</Text>
                            </View>
                          ) : null}
                          {Number(repair.warranty_days) > 0 ? (
                            <View style={styles.metaGridCell}>
                              <Text style={styles.metaCellLabel}>Warranty</Text>
                              <Text style={[styles.metaCellValue, { color: colors.inStock }]}>
                                {repair.warranty_days} Days
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      )}

                      {!isInquiryItem && (() => {
                        const attachedParts = repairPartsById[String(repair.id)] || [];
                        const partsCostTotal = attachedParts.reduce(
                          (s, p) => s + (Number(p.unit_cost) || 0) * (Number(p.quantity) || 1),
                          0
                        );
                        return (
                          <View style={styles.partsBox}>
                            <View style={styles.partsHeader}>
                              <Text style={styles.metaCellLabel}>
                                Spare Parts Used ({attachedParts.length})
                              </Text>
                              <TouchableOpacity
                                style={styles.addPartChip}
                                onPress={() => setPartsModalRepair(repair)}
                              >
                                <Feather name="plus" size={11} color={colors.primary} />
                                <Text style={styles.addPartChipText}>Add Part</Text>
                              </TouchableOpacity>
                            </View>
                            {attachedParts.map((part) => (
                              <View key={`rp-${part.id}`} style={styles.partRow}>
                                <Text style={styles.partName} numberOfLines={1}>
                                  {part.quantity}x {part.item_name}
                                </Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                  <Text style={styles.partPrice}>
                                    {formatINR((Number(part.unit_price) || 0) * (Number(part.quantity) || 1))}
                                  </Text>
                                  <TouchableOpacity onPress={() => handleRemoveRepairPart(part)}>
                                    <Feather name="x" size={13} color={colors.outOfStock} />
                                  </TouchableOpacity>
                                </View>
                              </View>
                            ))}
                            {isOwner && attachedParts.length > 0 && rEst > 0 && (
                              <Text style={styles.ownerProfitLine}>
                                Owner Est. Net Profit: {formatINR(rEst - partsCostTotal)}
                              </Text>
                            )}
                          </View>
                        );
                      })()}
                    </View>

                    {/* Financial Strip */}
                    {(rEst > 0 || rAdv > 0) && (
                      <View style={styles.deviceKhataRow}>
                        <Text style={styles.deviceKhataText}>
                          {isInquiryItem ? 'Quote: ' : 'Est: '}
                          <Text style={styles.khataBold}>{formatINR(rEst)}</Text>
                          {!isInquiryItem &&
                            (isDelivered ? (
                              <>
                                {'  ·  '}Received:{' '}
                                <Text style={[styles.khataBold, { color: colors.inStock }]}>
                                  {formatINR(rReceived)}
                                </Text>
                              </>
                            ) : (
                              <>
                                {'  ·  '}Adv:{' '}
                                <Text style={[styles.khataBold, { color: colors.inStock }]}>
                                  {formatINR(rAdv)}
                                </Text>
                                {'  ·  '}Due:{' '}
                                <Text
                                  style={[
                                    styles.khataBold,
                                    { color: rBal > 0 ? colors.outOfStock : colors.inStock },
                                  ]}
                                >
                                  {formatINR(rBal)}
                                </Text>
                              </>
                            ))}
                        </Text>
                      </View>
                    )}

                    {/* Action Buttons */}
                    <View style={styles.deviceCardActions}>
                      {isInquiryItem ? (
                        isConvertedInquiry ? (
                          <View style={styles.convertedDeviceBadge}>
                            <Feather
                              name="check-circle"
                              size={13}
                              color={colors.inStock}
                              style={{ marginRight: 5 }}
                            />
                            <Text style={styles.convertedDeviceBadgeText}>
                              Enquiry Closed (Converted)
                            </Text>
                          </View>
                        ) : (
                          <>
                            <TouchableOpacity
                              style={styles.convertInquiryBtn}
                              onPress={() => openConvertEnquiryModal(repair, 'Repair')}
                              activeOpacity={0.8}
                            >
                              <Feather
                                name="tool"
                                size={13}
                                color={colors.textInverse}
                                style={{ marginRight: 5 }}
                              />
                              <Text style={styles.convertInquiryBtnText}>Convert to Repair</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.convertSaleBtn}
                              onPress={() => openConvertEnquiryModal(repair, 'Purchase')}
                              activeOpacity={0.8}
                            >
                              <Feather
                                name="shopping-bag"
                                size={13}
                                color={colors.textInverse}
                                style={{ marginRight: 5 }}
                              />
                              <Text style={styles.convertInquiryBtnText}>Convert to Sale</Text>
                            </TouchableOpacity>
                          </>
                        )
                      ) : (
                        <>
                          {hasValidPhone && (
                            <TouchableOpacity
                              style={styles.deviceWaBtn}
                              onPress={() => handleSendJobSheetWhatsApp(repair)}
                              activeOpacity={0.7}
                            >
                              <FontAwesome5
                                name="whatsapp"
                                size={13}
                                color={colors.inStock}
                                style={{ marginRight: 5 }}
                              />
                              <Text style={styles.deviceWaBtnText}>Job Sheet</Text>
                            </TouchableOpacity>
                          )}

                          {!isDelivered ? (
                            isReady ? (
                              <TouchableOpacity
                                style={styles.deviceHandoverBtn}
                                onPress={() => handleUpdateDeviceStatus(repair, 'Delivered')}
                                activeOpacity={0.7}
                              >
                                <Feather
                                  name="check-circle"
                                  size={13}
                                  color={colors.textInverse}
                                  style={{ marginRight: 5 }}
                                />
                                <Text style={styles.deviceHandoverBtnText}>Deliver & Collect</Text>
                              </TouchableOpacity>
                            ) : (
                              <TouchableOpacity
                                style={styles.deviceReadyBtn}
                                onPress={() =>
                                  handleUpdateDeviceStatus(repair, 'Ready for Delivery')
                                }
                                activeOpacity={0.7}
                              >
                                <Feather
                                  name="bell"
                                  size={13}
                                  color={colors.textInverse}
                                  style={{ marginRight: 5 }}
                                />
                                <Text style={styles.deviceReadyBtnText}>Mark Ready</Text>
                              </TouchableOpacity>
                            )
                          ) : (
                            <TouchableOpacity
                              style={styles.deviceReopenBtn}
                              onPress={() => handleUpdateDeviceStatus(repair, 'In Progress')}
                              activeOpacity={0.7}
                            >
                              <Feather
                                name="rotate-ccw"
                                size={12}
                                color={colors.textSecondary}
                                style={{ marginRight: 4 }}
                              />
                              <Text style={styles.deviceReopenBtnText}>Reopen</Text>
                            </TouchableOpacity>
                          )}

                          {!isDelivered && (
                            <TouchableOpacity
                              style={styles.iconSmallBtn}
                              onPress={() => setEditRepairTarget(repair)}
                              accessibilityLabel="Edit repair"
                            >
                              <Feather name="edit-2" size={13} color={colors.primary} />
                            </TouchableOpacity>
                          )}

                          {isOwner && (
                            <TouchableOpacity
                              style={styles.deviceDeleteBtn}
                              onPress={() => handleDeleteRepair(repair)}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                              <Feather name="trash-2" size={14} color={colors.textMuted} />
                            </TouchableOpacity>
                          )}
                        </>
                      )}
                    </View>
                  </View>
                </RepairCardWrapper>
              );
              })}
              <PaginationFooter
                compact
                visibleCount={repairsPage.visibleCount}
                totalCount={repairsPage.totalCount}
                pageSize={SECTION_PAGE_SIZE}
                itemLabel="Repair"
                onLoadMore={repairsPage.loadMore}
                onReset={repairsPage.reset}
              />
            </>
          )}
        </View>

        {/* Purchases History Section */}
        {!isJobDetail && !isEnquiryProfile && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitle}>Purchases</Text>
                <Text style={styles.sectionSubtitle}>
                  {purchases.length} {purchases.length === 1 ? 'item' : 'items'} purchased
                </Text>
              </View>
              {purchases.length > 0 && (
                <View style={styles.spendPill}>
                  <Text style={styles.spendPillText}>
                    Total {formatINR(totalPurchasesSpend)}
                  </Text>
                </View>
              )}
            </View>

            {purchases.length === 0 ? (
              <View style={styles.emptyCardCompact}>
                <Feather
                  name="shopping-bag"
                  size={16}
                  color={colors.textMuted}
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.emptyCardSub}>No purchases recorded for this customer.</Text>
              </View>
            ) : (
              <>
                {purchasesPage.visibleItems.map((sale, idx) => (
                  <View
                    key={sale.id ? `sale-${sale.id}` : `sale-idx-${idx}`}
                    style={styles.purchaseCard}
                  >
                    <View style={styles.purchaseTopRow}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={styles.purchaseName} numberOfLines={1}>
                          {sale.item_name}
                        </Text>
                        <Text style={styles.purchaseMeta}>
                          Qty {sale.quantity || 1}
                          {sale.category ? ` · ${sale.category}` : ''}
                          {sale.payment_mode ? ` · ${sale.payment_mode}` : ''}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.purchasePrice}>{formatINR(sale.sold_price)}</Text>
                        {sale.created_at ? (
                          <Text style={styles.purchaseDate}>{formatDateLabel(sale.created_at)}</Text>
                        ) : null}
                      </View>
                    </View>
                    {sale.notes ? (
                      <Text style={styles.purchaseNotes} numberOfLines={2}>
                        {sale.notes}
                      </Text>
                    ) : null}
                  </View>
                ))}
                <PaginationFooter
                  compact
                  visibleCount={purchasesPage.visibleCount}
                  totalCount={purchasesPage.totalCount}
                  pageSize={SECTION_PAGE_SIZE}
                  itemLabel="Purchase"
                  onLoadMore={purchasesPage.loadMore}
                  onReset={purchasesPage.reset}
                />
              </>
            )}
          </View>
        )}

        {/* Payment History Section */}
        {!isJobDetail && !isEnquiryProfile && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitle}>Payment History</Text>
                <Text style={styles.sectionSubtitle}>
                  {paymentSummary.entries.length}{' '}
                  {paymentSummary.entries.length === 1 ? 'transaction' : 'transactions'}
                </Text>
              </View>
              {paymentSummary.totalPaid > 0 && (
                <View style={styles.spendPill}>
                  <Text style={styles.spendPillText}>
                    Paid {formatINR(paymentSummary.totalPaid)}
                  </Text>
                </View>
              )}
            </View>

            {paymentSummary.entries.length === 0 ? (
              <View style={styles.emptyCardCompact}>
                <Feather
                  name="credit-card"
                  size={16}
                  color={colors.textMuted}
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.emptyCardSub}>
                  No payment history recorded for this customer.
                </Text>
              </View>
            ) : (
              <>
                {paymentsPage.visibleItems.map((entry) => (
                <View key={entry.id} style={styles.purchaseCard}>
                  <View style={styles.purchaseTopRow}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.purchaseName} numberOfLines={1}>
                        {entry.title}
                      </Text>
                      <Text style={styles.purchaseMeta} numberOfLines={1}>
                        {entry.subtitle}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 3 }}>
                      <Text
                        style={[
                          styles.purchasePrice,
                          entry.tone === 'danger' && { color: colors.outOfStock },
                          entry.tone === 'warning' && { color: colors.lowStock },
                        ]}
                      >
                        {formatINR(entry.amount)}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <StatusBadge label={entry.status} tone={entry.tone} />
                        {entry.date ? (
                          <Text style={styles.purchaseDate}>
                            {formatDateLabel(entry.date)}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  </View>
                </View>
                ))}
                <PaginationFooter
                  compact
                  visibleCount={paymentsPage.visibleCount}
                  totalCount={paymentsPage.totalCount}
                  pageSize={SECTION_PAGE_SIZE}
                  itemLabel="Transaction"
                  onLoadMore={paymentsPage.loadMore}
                  onReset={paymentsPage.reset}
                />
              </>
            )}
          </View>
        )}

        {isJobDetail && (
          <View style={styles.linkedCustomerCard}>
            <View style={styles.linkedCustomerHeader}>
              <Text style={styles.linkedCustomerTitle}>Linked Customer</Text>
              <TouchableOpacity
                onPress={() =>
                  setCustomerModalConfig({
                    mode: 'edit',
                    initialCustomer: customer,
                  })
                }
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Feather name="edit-2" size={15} color={colors.primary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.linkedCustomerName}>{customer.name || 'Unnamed customer'}</Text>
            <Text style={styles.linkedCustomerPhone}>{customer.phone || 'No phone number'}</Text>
            {customer.alt_phone ? (
              <Text style={styles.linkedCustomerPhone}>Alt: {customer.alt_phone}</Text>
            ) : null}
            {hasValidPhone && (
              <View style={styles.quickActionsRow}>
                <TouchableOpacity
                  style={styles.quickCallBtn}
                  onPress={handleCall}
                  activeOpacity={0.8}
                >
                  <Feather
                    name="phone-call"
                    size={14}
                    color={colors.textInverse}
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.quickCallBtnText}>Call</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.quickWaBtn}
                  onPress={handleWhatsAppCustomer}
                  activeOpacity={0.8}
                >
                  <FontAwesome5
                    name="whatsapp"
                    size={15}
                    color={colors.inStock}
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.quickWaBtnText}>WhatsApp</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Add / Edit Device Modal */}
      <AddDeviceModal
        visible={addDeviceVisible || Boolean(editRepairTarget)}
        mode={editRepairTarget ? 'edit' : 'create'}
        initialRepair={editRepairTarget}
        onClose={() => {
          setAddDeviceVisible(false);
          setEditRepairTarget(null);
        }}
        customer={customer}
        onSuccess={loadCustomerAndRepairs}
      />

      <CollectPaymentModal
        visible={Boolean(paymentModalConfig)}
        mode={paymentModalConfig?.mode || 'settlement'}
        repair={paymentModalConfig?.repair || null}
        customer={customer}
        defaultAmount={paymentModalConfig?.defaultAmount || 0}
        onClose={() => setPaymentModalConfig(null)}
        onSuccess={loadCustomerAndRepairs}
      />

      <RepairPartsModal
        visible={Boolean(partsModalRepair)}
        repair={partsModalRepair}
        onClose={() => setPartsModalRepair(null)}
        onSuccess={loadCustomerAndRepairs}
      />

      <EnquiryActionModal
        visible={Boolean(enquiryActionConfig)}
        mode={enquiryActionConfig?.mode || 'edit'}
        enquiry={enquiryActionConfig?.enquiry || null}
        onClose={() => setEnquiryActionConfig(null)}
        onSuccess={loadCustomerAndRepairs}
      />

      {/* Unified Customer Modal (Edit Profile / Convert Enquiry) */}
      <CustomerModal
        visible={Boolean(customerModalConfig)}
        mode={customerModalConfig?.mode || 'create'}
        initialAction={customerModalConfig?.initialAction || 'Enquiry'}
        initialCustomer={customerModalConfig?.initialCustomer || null}
        sourceInquiryId={customerModalConfig?.sourceInquiryId || null}
        onClose={() => setCustomerModalConfig(null)}
        onSuccess={(updated) => {
          if (customerModalConfig?.mode === 'edit' && updated) {
            setCustomer((prev) => ({ ...prev, ...updated }));
          }
          setCustomerModalConfig(null);
          loadCustomerAndRepairs();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    color: colors.textSecondary,
    fontSize: 15,
  },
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
  backBtn: {
    padding: 4,
  },
  navTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.primary,
  },
  deleteNavBtn: {
    padding: 4,
  },
  navActionPlaceholder: {
    width: 27,
  },
  scrollContent: {
    padding: 16,
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
    ...shadows.card,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.primary,
  },
  heroInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  customerName: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  customerPhone: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  altPhoneText: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
  },
  infoPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  openEnquiryCountPill: {
    backgroundColor: colors.lowStockBg,
    borderWidth: 1,
    borderColor: colors.lowStock,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
  },
  openEnquiryCountText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.lowStock,
  },
  profileMetaWell: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
    gap: 3,
  },
  profileMetaLine: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
  },
  quickCallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    height: 36,
    borderRadius: borderRadius.md,
  },
  quickCallBtnText: {
    color: colors.textInverse,
    fontSize: 13,
    fontWeight: '700',
  },
  quickWaBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    height: 36,
    borderRadius: borderRadius.md,
  },
  quickWaBtnText: {
    color: colors.inStock,
    fontSize: 13,
    fontWeight: '700',
  },
  addPhoneBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    height: 36,
    borderRadius: borderRadius.md,
  },
  addPhoneBtnText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  khataCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 18,
    ...shadows.card,
  },
  khataHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  khataTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  activeJobsPill: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  activeJobsText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  khataGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    paddingVertical: 10,
  },
  khataCol: {
    flex: 1,
    alignItems: 'center',
  },
  khataDivider: {
    width: 1,
    height: 26,
    backgroundColor: colors.border,
  },
  khataLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  khataValue: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 2,
  },
  sectionBlock: {
    marginBottom: 18,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primary,
  },
  sectionSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  addDeviceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: borderRadius.md,
    ...shadows.card,
  },
  addDeviceBtnText: {
    color: colors.textInverse,
    fontSize: 12,
    fontWeight: '700',
  },
  highlightEnquiryCard: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.lowStock,
    marginBottom: 10,
    overflow: 'hidden',
    ...shadows.card,
  },
  enquiryNotesText: {
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 17,
    marginBottom: 8,
  },
  enquiryMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  enquiryMetaText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  enquiryQuoteText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.lowStock,
  },
  deviceCard: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
    overflow: 'hidden',
    ...shadows.card,
  },
  accentStripe: {
    width: 3,
  },
  cardBodyInner: {
    flex: 1,
    padding: 14,
  },
  deviceCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  deviceModelText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  devicePurposeText: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
    marginTop: 1,
  },
  metaGrid: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  metaGridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metaGridCell: {
    flex: 1,
  },
  metaGridFull: {
    width: '100%',
  },
  metaCellLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginBottom: 1,
  },
  metaCellValue: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  imeiRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deviceKhataRow: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 8,
  },
  deviceKhataText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  khataBold: {
    fontWeight: '800',
    color: colors.textPrimary,
  },
  deviceCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    marginTop: 10,
    gap: 8,
  },
  convertedDeviceBadge: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    height: 34,
    borderRadius: borderRadius.md,
  },
  convertedDeviceBadgeText: {
    color: colors.inStock,
    fontSize: 12,
    fontWeight: '700',
  },
  convertInquiryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inStock,
    paddingHorizontal: 10,
    height: 34,
    borderRadius: borderRadius.md,
  },
  convertSaleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    height: 34,
    borderRadius: borderRadius.md,
  },
  convertInquiryBtnText: {
    color: colors.textInverse,
    fontSize: 12,
    fontWeight: '700',
  },
  deviceWaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inStockBg,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: borderRadius.sm,
  },
  deviceWaBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inStock,
  },
  deviceReadyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inStock,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: borderRadius.sm,
  },
  deviceReadyBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textInverse,
  },
  deviceHandoverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: borderRadius.sm,
  },
  deviceHandoverBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textInverse,
  },
  deviceReopenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.border,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: borderRadius.sm,
  },
  deviceReopenBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  deviceDeleteBtn: {
    marginLeft: 'auto',
    padding: 6,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  emptyCardCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  emptyCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  emptyCardSub: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
  spendPill: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  spendPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  purchaseCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
    ...shadows.card,
  },
  purchaseTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  purchaseName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  purchaseMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  purchasePrice: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.inStock,
  },
  purchaseDate: {
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2,
  },
  purchaseNotes: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  linkedCustomerCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 4,
    ...shadows.card,
  },
  linkedCustomerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  linkedCustomerTitle: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  linkedCustomerName: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
  linkedCustomerPhone: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 3,
    marginBottom: 8,
  },
  registeredDeviceCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
    ...shadows.card,
  },
  registeredDeviceCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryTint,
  },
  deviceRepairCountPill: {
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
  },
  deviceRepairCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  enquiryToggleBtn: {
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  enquiryToggleBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  deviceFilterChip: {
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: borderRadius.full,
    marginRight: 8,
  },
  deviceFilterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  registeredDeviceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  registeredDeviceTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  registeredDeviceMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closedEnquiryCard: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
    overflow: 'hidden',
    ...shadows.card,
  },
  khataActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  khataPayBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    paddingVertical: 9,
  },
  khataPayBtnText: {
    color: colors.textInverse,
    fontSize: 12,
    fontWeight: '700',
  },
  khataWaBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.inStock,
    borderRadius: borderRadius.md,
    paddingVertical: 9,
  },
  khataWaBtnText: {
    color: colors.inStock,
    fontSize: 12,
    fontWeight: '700',
  },
  iconSmallBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  partsBox: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  partsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  addPartChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  addPartChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  partRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  partName: {
    flex: 1,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
    marginRight: 8,
  },
  partPrice: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '700',
  },
  ownerProfitLine: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: '700',
    color: colors.inStock,
  },
});
