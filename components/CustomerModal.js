// components/CustomerModal.js
import { Feather, FontAwesome5, Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import IMEIScannerModal from './IMEIScannerModal';
import { borderRadius, colors, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import {
  addEnquiry,
  addRepair,
  convertEnquiryToRepair,
  findOpenEnquiriesByIdentifier,
  findOrCreateCustomer,
  findOrCreateDevice,
  formatTokenNumber,
  getDeviceByIMEI,
  recordSale,
  searchCustomersByPhonePrefix,
  searchItems,
  updateCustomer,
  validateEntryIdentifier,
} from '../database/Helper';
import { cleanIMEI, formatIMEI, validateIMEI } from '../utils/imei';
import {
  extractEnquiryPrefill,
  isDefaultWalkInName,
  normalizeIdentifiedCustomerName,
} from '../utils/enquiries';

export function validateIntakeCustomerName(actionType, customerName) {
  if (actionType !== 'Repair' && actionType !== 'Purchase') {
    return { valid: true, error: '' };
  }
  const cleanName = String(customerName || '').trim();
  if (!cleanName || isDefaultWalkInName(cleanName)) {
    return {
      valid: false,
      error: `Customer name is required for a ${actionType === 'Repair' ? 'Repair job' : 'Purchase'}.`,
    };
  }
  return { valid: true, error: '' };
}

export const REPAIR_ISSUE_PRESETS = [
  'Screen / Display',
  'Battery',
  'Charging Port',
  'Speaker / Mic',
  'Water Damage',
  'Software / Unlock',
];

export function appendIssuePreset(currentIssue, preset) {
  const cleanPreset = String(preset || '').trim();
  if (!cleanPreset) return String(currentIssue || '');
  const current = String(currentIssue || '').trim();
  if (!current) return cleanPreset;
  const parts = current
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.includes(cleanPreset.toLowerCase())) {
    return current;
  }
  return `${current}, ${cleanPreset}`;
}

export const ACTION_TYPES = [
  { id: 'Enquiry', label: 'Enquiry', icon: 'help-circle', color: colors.lowStock, bg: colors.lowStockBg, border: colors.lowStock },
  { id: 'Repair', label: 'Repair', icon: 'tool', color: colors.primary, bg: colors.surfaceElevated, border: colors.borderStrong },
  { id: 'Purchase', label: 'Purchase', icon: 'shopping-bag', color: colors.inStock, bg: colors.inStockBg, border: colors.inStock },
];

export function buildJobSheetWhatsAppMessage({
  shopName,
  tokenNumber,
  customerName,
  phone,
  altPhone,
  deviceModel,
  imei,
  issue,
  passcode,
  passcodeDisabled,
  simReturned,
  sdReturned,
  deliveryDate,
  estimatedCost,
  advancePaid,
  status = 'In Progress',
}) {
  const est = parseFloat(estimatedCost) || 0;
  const adv = parseFloat(advancePaid) || 0;
  const bal = Math.max(0, est - adv);

  const lines = [
    `📱 *REPAIR ESTIMATE & JOB SHEET*`,
    `🏪 *${shopName || 'Cellventory'}*`,
    tokenNumber ? `🎟️ *Token No:* #${tokenNumber}` : null,
    `--------------------------------`,
    `👤 *Customer:* ${customerName || 'Walk-in Customer'}`,
    phone ? `📞 *Phone:* ${phone}` : null,
    altPhone ? `📱 *Alt Contact:* ${altPhone}` : null,
    `📱 *Device:* ${deviceModel || 'Device'}`,
    imei ? `🔢 *IMEI:* ${formatIMEI(imei)}` : null,
    `🔐 *Device Passcode:* ${passcodeDisabled ? 'Disabled / None' : (passcode || 'Not Provided')}`,
    `📦 *Intake Checklist:*`,
    `• SIM Card: ${simReturned ? 'Returned to Customer' : 'Retained with Shop'}`,
    `• Memory Card: ${sdReturned ? 'Returned to Customer' : 'None / Not Present'}`,
    issue ? `📝 *Reported Issue:* ${issue}` : null,
    deliveryDate ? `📅 *Promised Date:* ${deliveryDate}` : null,
    `--------------------------------`,
    est > 0 ? `💰 *Est. Amount:* ₹${est}` : null,
    adv > 0 ? `💵 *Advance Paid:* ₹${adv}` : null,
    bal > 0
      ? `⚠️ *Balance Due on Pickup:* ₹${bal}`
      : est > 0
      ? `✅ *Balance:* Fully Paid`
      : null,
    `🔄 *Status:* ${status}`,
    `--------------------------------`,
    `Thank you for trusting ${shopName || 'our shop'}! 🙏`,
  ].filter(Boolean);

  return lines.join('\n');
}

export default function CustomerModal({
  visible,
  onClose,
  onSuccess,
  mode = 'create',
  initialAction = 'Enquiry',
  initialImei = '',
  initialCustomer = null,
  sourceInquiryId = null,
}) {
  const isEditMode = mode === 'edit' && Boolean(initialCustomer);
  let shopContext = {};
  try {
    shopContext = useShop() || {};
  } catch (e) {
    shopContext = {};
  }
  const shopName = shopContext.shopName || 'Cellventory';
  const insets = useSafeAreaInsets();
  const bottomSafePad = Math.max((insets?.bottom || 0) + 12, Platform.OS === 'android' ? 56 : 24);
  const scrollRef = useRef(null);
  const scrollToBottom = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 180);
  };

  const [actionType, setActionType] = useState(initialAction);

  // Step 1: Identifiers & Edit Profile Fields
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [altPhone, setAltPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [imei, setImei] = useState('');
  const [matchedCustomer, setMatchedCustomer] = useState(null);
  const [scannerVisible, setScannerVisible] = useState(false);

  // Step 2 Fields
  // Enquiry
  const [enquiryDevice, setEnquiryDevice] = useState('');
  const [enquiryNotes, setEnquiryNotes] = useState('');
  const [enquiryQuote, setEnquiryQuote] = useState('');

  // Repair (Rule 2: Passcode & Disable Checkbox; Rule 3: SIM & SD Returned Checkboxes)
  const [repairDevice, setRepairDevice] = useState('');
  const [repairIssue, setRepairIssue] = useState('');
  const [repairDeliveryDate, setRepairDeliveryDate] = useState('');
  const [repairCost, setRepairCost] = useState('');
  const [repairAdvance, setRepairAdvance] = useState('');
  const [passcode, setPasscode] = useState('');
  const [passcodeDisabled, setPasscodeDisabled] = useState(false);
  const [simReturned, setSimReturned] = useState(true);
  const [sdReturned, setSdReturned] = useState(false);

  // Purchase (Option A: Stock-out / Sale)
  const [itemQuery, setItemQuery] = useState('');
  const [itemResults, setItemResults] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [saleQty, setSaleQty] = useState('1');
  const [salePrice, setSalePrice] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [activeEnquiry, setActiveEnquiry] = useState(null);
  const [matchingEnquiries, setMatchingEnquiries] = useState([]);
  const [enquiryPromptVisible, setEnquiryPromptVisible] = useState(false);
  const dismissedEnquiryIdsRef = useRef(new Set());

  const effectiveInquiryId = activeEnquiry?.id || sourceInquiryId || null;
  const effectiveInquiryRecord = activeEnquiry || (sourceInquiryId ? initialCustomer : null);

  useEffect(() => {
    if (visible) {
      const initialPrefill = extractEnquiryPrefill(initialCustomer);
      setActiveEnquiry(sourceInquiryId ? initialCustomer : null);
      setMatchingEnquiries([]);
      setEnquiryPromptVisible(false);
      dismissedEnquiryIdsRef.current = new Set();

      setActionType(initialAction || 'Enquiry');
      setCustomerName(initialPrefill.name);
      setPhone(initialPrefill.phone);
      setAltPhone(initialPrefill.altPhone);
      setEmail(initialCustomer?.email || '');
      setAddress(initialCustomer?.address || '');
      setCustomerNotes(initialCustomer?.notes || '');
      const cleanedInitImei = cleanIMEI(initialPrefill.imei || initialImei || '');
      setImei(cleanedInitImei);
      setMatchedCustomer(initialCustomer);
      setEnquiryDevice('');
      setEnquiryNotes('');
      setEnquiryQuote('');
      setRepairDevice(sourceInquiryId ? initialPrefill.deviceModel : '');
      setRepairIssue(sourceInquiryId ? initialPrefill.issue : '');
      setRepairDeliveryDate(sourceInquiryId ? initialPrefill.deliveryDate : '');
      setRepairCost(sourceInquiryId ? initialPrefill.estimatedCost : '');
      setRepairAdvance(sourceInquiryId ? initialPrefill.advancePaid : '');
      setPasscode('');
      setPasscodeDisabled(false);
      setSimReturned(true);
      setSdReturned(false);
      setItemQuery('');
      setItemResults([]);
      setSelectedItem(null);
      setSaleQty('1');
      setSalePrice('');
      setPaymentMode('Cash');
      setErrorMessage('');

      if (cleanedInitImei && !initialCustomer) {
        handleImeiChange(cleanedInitImei);
      }
    }
  }, [visible, mode, initialAction, initialImei, initialCustomer, sourceInquiryId]);

  const checkOpenEnquiries = async ({ nextPhone = '', nextImei = '' }) => {
    if (isEditMode || effectiveInquiryId) return;
    try {
      const matches = await findOpenEnquiriesByIdentifier({
        phone: nextPhone,
        imei: nextImei,
      });
      const unseen = (matches || []).filter(
        (enquiry) => enquiry?.id && !dismissedEnquiryIdsRef.current.has(enquiry.id)
      );
      if (unseen.length > 0) {
        setMatchingEnquiries(unseen);
        setEnquiryPromptVisible(true);
      }
    } catch (e) {
      // Non-blocking lookup
    }
  };

  const handleSelectEnquiryToConvert = (enquiry, targetAction) => {
    if (!enquiry) return;
    const prefill = extractEnquiryPrefill(enquiry);
    setActiveEnquiry(enquiry);
    setActionType(targetAction);
    setMatchedCustomer((prev) => {
      if (prev && normalizeIdentifiedCustomerName(prev.name)) {
        return prev;
      }
      return {
        id: enquiry.customer_id || null,
        name: prefill.name,
        phone: prefill.phone,
        alt_phone: prefill.altPhone,
        device_model: prefill.deviceModel,
      };
    });

    // Clear default Walk-in Customer or populate real customer name from enquiry
    setCustomerName(prefill.name);

    if (prefill.phone && !phone) setPhone(prefill.phone);
    if (prefill.altPhone && !altPhone) setAltPhone(prefill.altPhone);
    const cleanPrefillImei = cleanIMEI(prefill.imei);
    if (cleanPrefillImei && !imei) setImei(cleanPrefillImei);

    if (targetAction === 'Repair') {
      if (prefill.deviceModel) setRepairDevice(prefill.deviceModel);
      if (prefill.issue) setRepairIssue(prefill.issue);
      if (prefill.estimatedCost) setRepairCost(prefill.estimatedCost);
      if (prefill.advancePaid) setRepairAdvance(prefill.advancePaid);
      if (prefill.deliveryDate) setRepairDeliveryDate(prefill.deliveryDate);
    } else if (targetAction === 'Purchase') {
      if (prefill.deviceModel && !itemQuery) setItemQuery(prefill.deviceModel);
      if (prefill.estimatedCost && !salePrice) setSalePrice(prefill.estimatedCost);
    }

    setEnquiryPromptVisible(false);
    setMatchingEnquiries([]);
    setErrorMessage('');
  };

  const handleDismissEnquiryPrompt = () => {
    matchingEnquiries.forEach((enquiry) => {
      if (enquiry?.id) dismissedEnquiryIdsRef.current.add(enquiry.id);
    });
    setEnquiryPromptVisible(false);
    setMatchingEnquiries([]);
  };

  // Live phone lookup
  const handlePhoneChange = async (val) => {
    setPhone(val);
    setErrorMessage('');
    const cleanDigits = val.replace(/[^0-9]/g, '');
    if (cleanDigits.length >= 3) {
      try {
        const matches = await searchCustomersByPhonePrefix(cleanDigits, 3);
        const exact = matches.find((m) => m.phone === cleanDigits) || matches[0];
        if (exact) {
          setMatchedCustomer(exact);
          const identifiedName = normalizeIdentifiedCustomerName(exact.name);
          if (identifiedName && (!customerName.trim() || isDefaultWalkInName(customerName))) {
            setCustomerName(identifiedName);
          } else if (!identifiedName && isDefaultWalkInName(customerName)) {
            setCustomerName('');
          }
          if (exact.alt_phone && !altPhone) setAltPhone(exact.alt_phone);
          if (!enquiryDevice && exact.device_model) setEnquiryDevice(exact.device_model);
          if (!repairDevice && exact.device_model) setRepairDevice(exact.device_model);
        } else {
          setMatchedCustomer(null);
        }
      } catch (e) {
        setMatchedCustomer(null);
      }
    } else {
      setMatchedCustomer(null);
    }

    if (cleanDigits.length >= 10) {
      await checkOpenEnquiries({ nextPhone: cleanDigits, nextImei: imei });
    }
  };

  // Live IMEI lookup
  const handleImeiChange = async (val) => {
    const cleaned = cleanIMEI(val);
    setImei(cleaned);
    setErrorMessage('');
    if (cleaned.length >= 6) {
      try {
        const deviceOwner = await getDeviceByIMEI(cleaned);
        if (deviceOwner) {
          setMatchedCustomer(deviceOwner);
          const identifiedName = normalizeIdentifiedCustomerName(deviceOwner.name);
          if (identifiedName && (!customerName.trim() || isDefaultWalkInName(customerName))) {
            setCustomerName(identifiedName);
          } else if (!identifiedName && isDefaultWalkInName(customerName)) {
            setCustomerName('');
          }
          if (!phone && deviceOwner.phone) setPhone(deviceOwner.phone);
          if (!altPhone && deviceOwner.alt_phone) setAltPhone(deviceOwner.alt_phone);
          if (!enquiryDevice && deviceOwner.device_model) setEnquiryDevice(deviceOwner.device_model);
          if (!repairDevice && deviceOwner.device_model) setRepairDevice(deviceOwner.device_model);
        }
      } catch (e) {}
    }

    if (cleaned.length >= 14) {
      await checkOpenEnquiries({ nextPhone: phone, nextImei: cleaned });
    }
  };

  const handleBarcodeScanned = (scannedCode) => {
    const cleaned = cleanIMEI(scannedCode);
    setScannerVisible(false);
    handleImeiChange(cleaned);
  };

  // Quick delivery date preset
  const setDeliveryPreset = (daysFromToday) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromToday);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    setRepairDeliveryDate(`${year}-${month}-${day}`);
  };

  // Search inventory for Purchase
  const handleItemSearch = async (text) => {
    setItemQuery(text);
    if (!text.trim()) {
      setItemResults([]);
      return;
    }
    try {
      const results = await searchItems(text.trim());
      setItemResults(results.slice(0, 5));
    } catch (e) {
      setItemResults([]);
    }
  };

  const handleSelectItem = (item) => {
    setSelectedItem(item);
    setItemQuery(item.name);
    setSalePrice(item.selling_price != null ? String(item.selling_price) : '');
    setItemResults([]);
  };

  // Validation (Rule 1: Either phone or IMEI is mandatory in create mode; Name & Phone in edit mode)
  const validateForm = () => {
    if (isEditMode) {
      if (!customerName.trim()) {
        setErrorMessage('Customer name is required.');
        return false;
      }
      if (!phone.trim()) {
        setErrorMessage('Mobile number is required.');
        return false;
      }
      setErrorMessage('');
      return true;
    }

    const cleanPhoneDigits = phone.replace(/[^0-9]/g, '');
    const cleanImeiDigits = cleanIMEI(imei);

    if (actionType === 'Enquiry') {
      const idCheck = validateEntryIdentifier({ phone, imei });
      if (!idCheck.valid) {
        setErrorMessage(idCheck.error);
        return false;
      }
      if (!enquiryNotes.trim()) {
        setErrorMessage('Please enter the enquiry notes or query.');
        return false;
      }
    } else if (actionType === 'Repair') {
      const nameCheck = validateIntakeCustomerName(actionType, customerName);
      if (!nameCheck.valid) {
        setErrorMessage(nameCheck.error);
        return false;
      }
      if (cleanPhoneDigits.length < 10) {
        setErrorMessage('A valid 10-digit Mobile Number is required for a Repair job.');
        return false;
      }
      if (cleanImeiDigits && cleanImeiDigits.length < 14) {
        setErrorMessage('Please enter a valid 14-15 digit IMEI Number or leave it blank.');
        return false;
      }
      const dev = repairDevice || enquiryDevice || matchedCustomer?.device_model;
      if (!dev || !dev.trim()) {
        setErrorMessage('Device model is required for a Repair job.');
        return false;
      }
      if (!repairIssue.trim()) {
        setErrorMessage('Please describe the repair issue or problem.');
        return false;
      }
    } else if (actionType === 'Purchase') {
      const nameCheck = validateIntakeCustomerName(actionType, customerName);
      if (!nameCheck.valid) {
        setErrorMessage(nameCheck.error);
        return false;
      }
      if (cleanPhoneDigits.length < 10) {
        setErrorMessage('A valid 10-digit Mobile Number is required for a Purchase.');
        return false;
      }
      if (cleanImeiDigits && cleanImeiDigits.length < 14) {
        setErrorMessage('Please enter a valid 14-15 digit IMEI Number or leave it blank.');
        return false;
      }
      const itemName = selectedItem ? selectedItem.name : itemQuery.trim();
      if (!itemName) {
        setErrorMessage('Please select or enter the item being purchased.');
        return false;
      }
      const priceNum = parseFloat(salePrice);
      if (isNaN(priceNum) || priceNum < 0) {
        setErrorMessage('Please enter a valid selling price.');
        return false;
      }
    }

    setErrorMessage('');
    return true;
  };

  // Submit Handler
  const handleSubmit = async () => {
    if (!validateForm()) return;
    setLoading(true);

    try {
      if (isEditMode) {
        const updated = await updateCustomer(initialCustomer.id, {
          name: customerName.trim(),
          phone: phone.trim(),
          alt_phone: altPhone.trim(),
          email: email.trim(),
          address: address.trim(),
          notes: customerNotes.trim(),
        });
        Alert.alert('✅ Changes Saved', 'Customer profile updated successfully.');
        onClose();
        if (onSuccess) onSuccess(updated);
        return;
      }

      const cleanPhoneDigits = phone.replace(/[^0-9]/g, '');
      const cleanAltPhoneDigits = altPhone.replace(/[^0-9]/g, '');
      const cleanImeiDigits = cleanIMEI(imei);
      const finalName =
        actionType === 'Enquiry'
          ? customerName.trim() || normalizeIdentifiedCustomerName(matchedCustomer?.name) || 'Walk-in Customer'
          : customerName.trim();

      if (actionType === 'Enquiry') {
        const dev = enquiryDevice.trim() || repairDevice.trim() || matchedCustomer?.device_model || '';
        const created = await addEnquiry({
          customer_phone: cleanPhoneDigits,
          alt_phone: cleanAltPhoneDigits,
          customer_name: finalName,
          device_model: dev,
          imei: cleanImeiDigits,
          notes: enquiryNotes.trim(),
          estimated_cost: enquiryQuote ? String(enquiryQuote) : '0',
        });
        Alert.alert('✅ Enquiry Logged', `Enquiry successfully recorded for ${finalName}.`);
        onClose();
        if (onSuccess) onSuccess(created);
      } else if (actionType === 'Repair') {
        const dev = repairDevice.trim() || enquiryDevice.trim() || matchedCustomer?.device_model || 'Device';
        let repairCustomer = effectiveInquiryId ? effectiveInquiryRecord : matchedCustomer;
        if (!repairCustomer && cleanPhoneDigits) {
          const matches = await searchCustomersByPhonePrefix(cleanPhoneDigits, 3);
          repairCustomer =
            matches.find((customer) => customer.phone === cleanPhoneDigits) || matches[0] || null;
        }
        const inquiryIdForRepair = effectiveInquiryId || null;

        let created;
        let repairIdForToken;
        if (inquiryIdForRepair) {
          const converted = await convertEnquiryToRepair(inquiryIdForRepair, {
            phone: cleanPhoneDigits || repairCustomer?.customer_phone || repairCustomer?.phone || '',
            alt_phone: cleanAltPhoneDigits || repairCustomer?.alt_phone || '',
            name: finalName,
            status: 'In Progress',
            device_model: dev,
            imei: cleanImeiDigits || repairCustomer?.imei || '',
            notes: repairIssue.trim(),
            delivery_date: repairDeliveryDate.trim(),
            estimated_cost: repairCost ? String(repairCost) : '0',
            advance_paid: repairAdvance ? String(repairAdvance) : '0',
            passcode: passcodeDisabled ? '' : passcode.trim(),
            passcode_disabled: passcodeDisabled ? 1 : 0,
            sim_returned: simReturned ? 1 : 0,
            sd_returned: sdReturned ? 1 : 0,
          });
          created = converted.customer;
          repairIdForToken = converted.repair?.id || converted.customer?.id;
        } else {
          const customer = await findOrCreateCustomer({
            name: finalName,
            phone: cleanPhoneDigits,
            alt_phone: cleanAltPhoneDigits,
          });
          const repair = await addRepair({
            customer_id: customer.id,
            device_model: dev,
            imei: cleanImeiDigits,
            issue: repairIssue.trim(),
            status: 'In Progress',
            delivery_date: repairDeliveryDate.trim(),
            estimated_cost: repairCost ? String(repairCost) : '0',
            advance_paid: repairAdvance ? String(repairAdvance) : '0',
            notes: repairIssue.trim(),
            passcode: passcodeDisabled ? '' : passcode.trim(),
            passcode_disabled: passcodeDisabled ? 1 : 0,
            sim_returned: simReturned ? 1 : 0,
            sd_returned: sdReturned ? 1 : 0,
            alt_phone: cleanAltPhoneDigits,
          });
          created = customer;
          repairIdForToken = repair.id;
        }

        const tokenNum = formatTokenNumber(repairIdForToken);
        const rawContact = cleanPhoneDigits || cleanAltPhoneDigits;
        const contactTarget = rawContact && rawContact.length === 10 ? '91' + rawContact : rawContact;

        if (contactTarget) {
          Alert.alert(
            `✅ Repair Created (#${tokenNum})`,
            `Job registered with Token #${tokenNum} for ${finalName}.\n\nWould you like to send the 1-Tap Job Sheet via WhatsApp?`,
            [
              {
                text: 'Done',
                style: 'cancel',
                onPress: () => {
                  onClose();
                  if (onSuccess) onSuccess(created);
                },
              },
              {
                text: '📲 Send WhatsApp',
                style: 'default',
                onPress: () => {
                  const jobMsg = buildJobSheetWhatsAppMessage({
                    shopName,
                    tokenNumber: tokenNum,
                    customerName: finalName,
                    phone: cleanPhoneDigits,
                    altPhone: cleanAltPhoneDigits,
                    deviceModel: dev,
                    imei: cleanImeiDigits,
                    issue: repairIssue.trim(),
                    passcode: passcodeDisabled ? '' : passcode.trim(),
                    passcodeDisabled,
                    simReturned,
                    sdReturned,
                    deliveryDate: repairDeliveryDate.trim(),
                    estimatedCost: repairCost,
                    advancePaid: repairAdvance,
                    status: 'In Progress',
                  });

                  Linking.openURL(`https://wa.me/${contactTarget}?text=${encodeURIComponent(jobMsg)}`).catch(() => {
                    Alert.alert('Unable to open WhatsApp', 'Please ensure WhatsApp is installed.');
                  });
                  onClose();
                  if (onSuccess) onSuccess(created);
                },
              },
            ]
          );
        } else {
          Alert.alert('✅ Repair Created', `Token #${tokenNum} registered for ${finalName}.`);
          onClose();
          if (onSuccess) onSuccess(created);
        }
      } else if (actionType === 'Purchase') {
        const itemName = selectedItem ? selectedItem.name : itemQuery.trim();
        const priceNum = parseFloat(salePrice) || 0;
        const qtyNum = parseInt(saleQty, 10) || 1;
        let saleCustomer = effectiveInquiryId ? effectiveInquiryRecord : matchedCustomer;
        if (!saleCustomer && cleanPhoneDigits) {
          const matches = await searchCustomersByPhonePrefix(cleanPhoneDigits, 3);
          saleCustomer =
            matches.find((customer) => customer.phone === cleanPhoneDigits) || matches[0] || null;
        }
        const inquiryIdForSale = effectiveInquiryId || null;

        const ensuredCustomer =
          saleCustomer &&
          saleCustomer.id &&
          !effectiveInquiryId &&
          saleCustomer.name === finalName
            ? saleCustomer
            : await findOrCreateCustomer({
                name: finalName,
                phone: cleanPhoneDigits,
                alt_phone: cleanAltPhoneDigits,
              });

        const saleRes = await recordSale({
          item_id: selectedItem?.id || null,
          item_name: itemName,
          category: selectedItem?.category || 'Accessory',
          quantity: qtyNum,
          cost_price: selectedItem?.cost_price || 0,
          sold_price: priceNum,
          payment_mode: paymentMode,
          customer_name: ensuredCustomer?.name || finalName,
          customer_phone: cleanPhoneDigits || ensuredCustomer?.phone || '',
          customer_id: ensuredCustomer?.id || null,
          enquiry_id: inquiryIdForSale,
        });

        if (cleanImeiDigits) {
          await findOrCreateDevice({
            customer_id: ensuredCustomer?.id || saleRes?.customer_id || null,
            imei: cleanImeiDigits,
            model: itemName,
          });
        }

        Alert.alert(
          '✅ Sale Recorded',
          `Sold ${qtyNum}x ${itemName} for ₹${priceNum * qtyNum} (${paymentMode}). Inventory updated.`
        );
        onClose();
        if (onSuccess) onSuccess(saleRes);
      }
    } catch (err) {
      console.error('Quick Entry Error:', err);
      Alert.alert('Error', err.message || 'Failed to complete entry.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.modalOverlay}
      >
        <View style={[styles.modalContent, { paddingBottom: bottomSafePad }]}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>
                {isEditMode
                  ? 'Edit Customer'
                  : effectiveInquiryId
                  ? actionType === 'Repair'
                    ? 'Convert Enquiry to Repair'
                    : actionType === 'Purchase'
                    ? 'Convert Enquiry to Purchase'
                    : 'Convert Existing Enquiry'
                  : '⚡ Quick Entry'}
              </Text>
              <Text style={styles.modalSub}>
                {isEditMode
                  ? 'Update customer profile details'
                  : effectiveInquiryId
                  ? 'Complete this conversion'
                  : 'Fast intake under 10 seconds'}
              </Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.scrollBody}
            contentContainerStyle={styles.scrollBodyContent}
            keyboardShouldPersistTaps="handled"
          >
            {isEditMode ? (
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <Feather name="user" size={14} color={colors.primary} />
                  <Text style={styles.sectionTitle}>Customer Profile Details</Text>
                </View>

                <Text style={styles.fieldLabel}>Customer Name *</Text>
                <View style={styles.inputWrap}>
                  <Feather name="user" size={15} color={colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g. Rahul Sharma"
                    value={customerName}
                    onChangeText={(val) => {
                      setCustomerName(val);
                      setErrorMessage('');
                    }}
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <Text style={styles.fieldLabel}>Mobile Number *</Text>
                <View style={styles.inputWrap}>
                  <Feather name="phone" size={15} color={colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g. 9876543210"
                    value={phone}
                    onChangeText={(val) => {
                      setPhone(val);
                      setErrorMessage('');
                    }}
                    keyboardType="phone-pad"
                    maxLength={15}
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <Text style={styles.fieldLabel}>Alternative Contact Number (Optional)</Text>
                <View style={styles.inputWrap}>
                  <Feather name="phone-call" size={15} color={colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g. 9876500000 (Family/Work)"
                    value={altPhone}
                    onChangeText={setAltPhone}
                    keyboardType="phone-pad"
                    maxLength={15}
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <Text style={styles.fieldLabel}>Email (Optional)</Text>
                <View style={styles.inputWrap}>
                  <Feather name="mail" size={15} color={colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g. customer@example.com"
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <Text style={styles.fieldLabel}>Address (Optional)</Text>
                <View style={styles.inputWrap}>
                  <Feather name="map-pin" size={15} color={colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Customer address"
                    value={address}
                    onChangeText={setAddress}
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <Text style={styles.fieldLabel}>Notes (Optional)</Text>
                <TextInput
                  style={[styles.plainInput, styles.multilineInput]}
                  placeholder="Additional customer notes or remarks"
                  value={customerNotes}
                  onChangeText={setCustomerNotes}
                  multiline
                  onFocus={scrollToBottom}
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            ) : (
              <>
            {/* Step 1: Customer / Device Identifier */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Feather name="user-check" size={14} color={colors.primary} />
                <Text style={styles.sectionTitle}>1. Customer / Device Identifier (Either Required)</Text>
              </View>

              {matchedCustomer && normalizeIdentifiedCustomerName(matchedCustomer.name) ? (
                <View style={styles.matchBadge}>
                  <Feather name="check-circle" size={13} color={colors.inStock} style={{ marginRight: 5 }} />
                  <Text style={styles.matchText}>
                    Known: <Text style={{ fontWeight: '800' }}>{normalizeIdentifiedCustomerName(matchedCustomer.name)}</Text>
                    {matchedCustomer.device_model ? ` • ${matchedCustomer.device_model}` : ''}
                  </Text>
                </View>
              ) : null}

              {activeEnquiry && !sourceInquiryId && (
                <View style={styles.convertingBanner}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.convertingBannerTitle}>
                      Converting Open Enquiry #{activeEnquiry.id}
                    </Text>
                    {activeEnquiry.notes ? (
                      <Text style={styles.convertingBannerSub} numberOfLines={1}>
                        {activeEnquiry.notes}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    onPress={() => setActiveEnquiry(null)}
                    style={styles.convertingCancelBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.convertingCancelText}>Unlink</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Customer Name */}
              <Text style={styles.fieldLabel}>
                {actionType === 'Enquiry' ? 'Customer Name (Optional)' : 'Customer Name *'}
              </Text>
              <View style={styles.inputWrap}>
                <Feather name="user" size={15} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.textInput}
                  placeholder={
                    actionType === 'Enquiry'
                      ? 'e.g. Rahul Sharma (defaults to Walk-in Customer)'
                      : 'e.g. Rahul Sharma (Required)'
                  }
                  value={customerName}
                  onChangeText={(val) => {
                    setCustomerName(val);
                    setErrorMessage('');
                  }}
                  placeholderTextColor={colors.textMuted}
                />
              </View>

              {/* Mobile Input */}
              <Text style={styles.fieldLabel}>Mobile Number (10 Digits)</Text>
              <View style={styles.inputWrap}>
                <Feather name="phone" size={15} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. 9876543210 (required if no IMEI)"
                  value={phone}
                  onChangeText={handlePhoneChange}
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholderTextColor={colors.textMuted}
                />
              </View>

              {/* Alternative Contact Number (Rule 5) */}
              <Text style={styles.fieldLabel}>Alternative Contact Number (Optional)</Text>
              <View style={styles.inputWrap}>
                <Feather name="phone-call" size={15} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. 9876500000 (Family/Work)"
                  value={altPhone}
                  onChangeText={setAltPhone}
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholderTextColor={colors.textMuted}
                />
              </View>

              {/* IMEI Input with Camera Scan */}
              <Text style={styles.fieldLabel}>IMEI / Serial Number</Text>
              <View style={styles.inputWrap}>
                <Feather name="hash" size={15} color={colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={[styles.textInput, { flex: 1 }]}
                  placeholder="e.g. 862900030123457 (required if no phone)"
                  value={formatIMEI(imei)}
                  onChangeText={handleImeiChange}
                  keyboardType="numeric"
                  maxLength={18}
                  placeholderTextColor={colors.textMuted}
                />
                <TouchableOpacity
                  style={styles.scanBtn}
                  onPress={() => setScannerVisible(true)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="camera" size={16} color={colors.textInverse} />
                  <Text style={styles.scanBtnText}>Scan</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Step 2: Strictly 3 Action Types */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Feather name="layers" size={14} color={colors.primary} />
                <Text style={styles.sectionTitle}>2. Select Action Type</Text>
              </View>

              {/* 3-Way Selector */}
              <View style={styles.actionTabRow}>
                {ACTION_TYPES.map((action) => {
                  const isSelected = actionType === action.id;
                  return (
                    <TouchableOpacity
                      key={action.id}
                      style={[
                        styles.actionTab,
                        isSelected && { backgroundColor: action.bg, borderColor: action.border, borderWidth: 2 },
                      ]}
                      onPress={() => {
                        setActionType(action.id);
                        setErrorMessage('');
                      }}
                      activeOpacity={0.8}
                    >
                      <Feather
                        name={action.icon}
                        size={15}
                        color={isSelected ? action.color : colors.textMuted}
                        style={{ marginBottom: 4 }}
                      />
                      <Text
                        style={[
                          styles.actionTabLabel,
                          isSelected && { color: action.color, fontWeight: '800' },
                        ]}
                      >
                        {action.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Action-Specific Form Fields */}
              {actionType === 'Enquiry' && (
                <View style={styles.actionFormWrap}>
                  <Text style={styles.fieldLabel}>Device Model (Optional)</Text>
                  <TextInput
                    style={styles.plainInput}
                    placeholder="e.g. iPhone 13 / Samsung A52"
                    value={enquiryDevice}
                    onChangeText={setEnquiryDevice}
                    placeholderTextColor={colors.textMuted}
                  />

                  <Text style={styles.fieldLabel}>Enquiry Query & Notes *</Text>
                  <TextInput
                    style={[styles.plainInput, styles.multilineInput]}
                    placeholder="What is the customer inquiring about? (e.g. Screen replacement quote)"
                    value={enquiryNotes}
                    onChangeText={setEnquiryNotes}
                    multiline
                    placeholderTextColor={colors.textMuted}
                  />

                  <Text style={styles.fieldLabel}>Quoted Amount (₹) (Optional)</Text>
                  <TextInput
                    style={styles.plainInput}
                    placeholder="e.g. 1500 (estimate given)"
                    value={enquiryQuote}
                    onChangeText={setEnquiryQuote}
                    keyboardType="numeric"
                    onFocus={scrollToBottom}
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              )}

              {actionType === 'Repair' && (
                <View style={styles.actionFormWrap}>
                  <Text style={styles.fieldLabel}>Device Model *</Text>
                  <TextInput
                    style={styles.plainInput}
                    placeholder="e.g. iPhone 13 Pro"
                    value={repairDevice}
                    onChangeText={setRepairDevice}
                    placeholderTextColor={colors.textMuted}
                  />

                  <Text style={styles.fieldLabel}>Issue / Problem Description *</Text>
                  <View style={[styles.dateChipsRow, { flexWrap: 'wrap', gap: 6, marginBottom: 8 }]}>
                    {REPAIR_ISSUE_PRESETS.map((preset) => (
                      <TouchableOpacity
                        key={preset}
                        style={styles.dateChip}
                        onPress={() => setRepairIssue((prev) => appendIssuePreset(prev, preset))}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.dateChipText}>+ {preset}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TextInput
                    style={[styles.plainInput, styles.multilineInput]}
                    placeholder="Describe problem (e.g. Screen cracked, touch not working)"
                    value={repairIssue}
                    onChangeText={setRepairIssue}
                    multiline
                    placeholderTextColor={colors.textMuted}
                  />

                  {/* Device Passcode / Pattern & Checkbox (Rule 2) */}
                  <View style={{ marginTop: 6 }}>
                    <Text style={styles.fieldLabel}>Device Passcode / PIN / Pattern</Text>
                    <TextInput
                      style={[styles.plainInput, passcodeDisabled && styles.disabledInput]}
                      placeholder={passcodeDisabled ? 'Passcode Disabled / None' : 'e.g. 1234 or Pattern description'}
                      value={passcode}
                      onChangeText={setPasscode}
                      editable={!passcodeDisabled}
                      placeholderTextColor={colors.textMuted}
                    />
                    <TouchableOpacity
                      style={styles.checkboxRow}
                      onPress={() => {
                        const nextDisabled = !passcodeDisabled;
                        setPasscodeDisabled(nextDisabled);
                        if (nextDisabled) setPasscode('');
                      }}
                      activeOpacity={0.7}
                    >
                      <Feather
                        name={passcodeDisabled ? 'check-square' : 'square'}
                        size={17}
                        color={passcodeDisabled ? colors.primary : colors.textMuted}
                      />
                      <Text style={[styles.checkboxLabel, passcodeDisabled && { color: colors.primary, fontWeight: '700' }]}>
                        No Passcode / Passcode Disabled
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* SIM Card & Memory Card Returned Checklist (Rule 3) */}
                  <View style={styles.checklistSection}>
                    <Text style={styles.checklistHeader}>Intake Checklist (Dispute Prevention)</Text>
                    <TouchableOpacity
                      style={styles.checkboxRow}
                      onPress={() => setSimReturned(!simReturned)}
                      activeOpacity={0.7}
                    >
                      <Feather
                        name={simReturned ? 'check-square' : 'square'}
                        size={17}
                        color={simReturned ? colors.inStock : colors.textMuted}
                      />
                      <Text style={[styles.checkboxLabel, simReturned && { color: colors.inStock, fontWeight: '700' }]}>
                        SIM Card Returned to Customer
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.checkboxRow}
                      onPress={() => setSdReturned(!sdReturned)}
                      activeOpacity={0.7}
                    >
                      <Feather
                        name={sdReturned ? 'check-square' : 'square'}
                        size={17}
                        color={sdReturned ? colors.inStock : colors.textMuted}
                      />
                      <Text style={[styles.checkboxLabel, sdReturned && { color: colors.inStock, fontWeight: '700' }]}>
                        Memory / SD Card Returned to Customer
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.fieldLabel}>Promised Delivery Date</Text>
                  <View style={styles.dateChipsRow}>
                    {[
                      { label: 'Today', days: 0 },
                      { label: 'Tomorrow', days: 1 },
                      { label: 'In 2 Days', days: 2 },
                      { label: 'In 3 Days', days: 3 },
                    ].map((d) => (
                      <TouchableOpacity
                        key={d.label}
                        style={styles.dateChip}
                        onPress={() => setDeliveryPreset(d.days)}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.dateChipText}>{d.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TextInput
                    style={styles.plainInput}
                    placeholder="YYYY-MM-DD (e.g. 2026-11-23)"
                    value={repairDeliveryDate}
                    onChangeText={setRepairDeliveryDate}
                    placeholderTextColor={colors.textMuted}
                  />

                  <View style={styles.rowInputs}>
                    <View style={{ flex: 1, marginRight: 6 }}>
                      <Text style={styles.fieldLabel}>Total Estimate (₹)</Text>
                      <TextInput
                        style={styles.plainInput}
                        placeholder="e.g. 2500"
                        value={repairCost}
                        onChangeText={setRepairCost}
                        keyboardType="numeric"
                        onFocus={scrollToBottom}
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                    <View style={{ flex: 1, marginLeft: 6 }}>
                      <Text style={styles.fieldLabel}>Advance Paid (₹)</Text>
                      <TextInput
                        style={styles.plainInput}
                        placeholder="e.g. 500"
                        value={repairAdvance}
                        onChangeText={setRepairAdvance}
                        keyboardType="numeric"
                        onFocus={scrollToBottom}
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                  </View>
                </View>
              )}

              {actionType === 'Purchase' && (
                <View style={styles.actionFormWrap}>
                  <Text style={styles.fieldLabel}>Search Stock or Enter Item *</Text>
                  <TextInput
                    style={styles.plainInput}
                    placeholder="e.g. Screen Guard / Charger / Earphones"
                    value={itemQuery}
                    onChangeText={handleItemSearch}
                    placeholderTextColor={colors.textMuted}
                  />

                  {/* Search Results Dropdown */}
                  {itemResults.length > 0 && (
                    <View style={styles.searchResultsBox}>
                      {itemResults.map((item) => (
                        <TouchableOpacity
                          key={item.id}
                          style={styles.searchResultRow}
                          onPress={() => handleSelectItem(item)}
                        >
                          <Text style={styles.searchResultName}>{item.name}</Text>
                          <Text style={styles.searchResultMeta}>
                            Stock: {item.quantity} • ₹{item.selling_price}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  <View style={styles.rowInputs}>
                    <View style={{ flex: 1, marginRight: 6 }}>
                      <Text style={styles.fieldLabel}>Quantity</Text>
                      <View style={styles.qtyStepper}>
                        <TouchableOpacity
                          style={styles.qtyBtn}
                          onPress={() => setSaleQty(String(Math.max(1, (parseInt(saleQty, 10) || 1) - 1)))}
                        >
                          <Feather name="minus" size={14} color={colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.qtyText}>{saleQty}</Text>
                        <TouchableOpacity
                          style={styles.qtyBtn}
                          onPress={() => setSaleQty(String((parseInt(saleQty, 10) || 1) + 1))}
                        >
                          <Feather name="plus" size={14} color={colors.textPrimary} />
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={{ flex: 1, marginLeft: 6 }}>
                      <Text style={styles.fieldLabel}>Selling Price (₹) *</Text>
                      <TextInput
                        style={styles.plainInput}
                        placeholder="e.g. 299"
                        value={salePrice}
                        onChangeText={setSalePrice}
                        keyboardType="numeric"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                  </View>

                  <Text style={styles.fieldLabel}>Payment Mode</Text>
                  <View style={styles.paymentChipsRow}>
                    {['Cash', 'UPI', 'Card'].map((pm) => (
                      <TouchableOpacity
                        key={pm}
                        style={[
                          styles.paymentChip,
                          paymentMode === pm && styles.paymentChipActive,
                        ]}
                        onPress={() => setPaymentMode(pm)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.paymentChipText,
                            paymentMode === pm && styles.paymentChipTextActive,
                          ]}
                        >
                          {pm}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}
            </View>
              </>
            )}

            {/* Error Message */}
            {errorMessage ? (
              <View style={styles.errorBox}>
                <Feather name="alert-circle" size={14} color={colors.outOfStock} style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            {/* Save Button */}
            <TouchableOpacity
              style={[
                styles.submitBtn,
                !isEditMode && actionType === 'Enquiry' && { backgroundColor: colors.lowStock },
                !isEditMode && actionType === 'Purchase' && { backgroundColor: colors.inStock },
                loading && { opacity: 0.6 },
              ]}
              onPress={handleSubmit}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator color={colors.textInverse} />
              ) : (
                <View style={styles.submitRow}>
                  <Feather name="check" size={18} color={colors.textInverse} style={{ marginRight: 8 }} />
                  <Text style={styles.submitText}>
                    {isEditMode
                      ? 'Save Changes'
                      : actionType === 'Enquiry'
                      ? 'Save Enquiry'
                      : actionType === 'Repair'
                      ? 'Create Repair Job'
                      : 'Record Purchase & Sale'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <View style={{ height: 30 }} />
          </ScrollView>
        </View>

        {/* Camera Barcode/IMEI Scanner Modal */}
        <IMEIScannerModal
          visible={scannerVisible}
          onClose={() => setScannerVisible(false)}
          onScan={handleBarcodeScanned}
        />

        {/* Open Enquiry Conversion Popup */}
        <Modal
          visible={enquiryPromptVisible}
          animationType="fade"
          transparent
          onRequestClose={handleDismissEnquiryPrompt}
        >
          <View style={styles.promptOverlay}>
            <View style={styles.promptCard}>
              <View style={styles.promptHeader}>
                <View style={styles.promptIconBadge}>
                  <Feather name="help-circle" size={18} color={colors.lowStock} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.promptTitle}>Open Enquiry Found</Text>
                  <Text style={styles.promptSubtitle}>
                    {matchingEnquiries.length === 1
                      ? 'An open enquiry exists for this phone or IMEI. Would you like to convert it?'
                      : `${matchingEnquiries.length} open enquiries match this phone or IMEI. Select one to convert:`}
                  </Text>
                </View>
              </View>

              <ScrollView style={styles.promptList} showsVerticalScrollIndicator={false}>
                {matchingEnquiries.map((enquiry) => (
                  <View key={`match-enquiry-${enquiry.id}`} style={styles.promptEnquiryCard}>
                    <View style={styles.promptEnquiryTop}>
                      <Text style={styles.promptEnquiryName} numberOfLines={1}>
                        {enquiry.customer_name || 'Walk-in Customer'}
                      </Text>
                      {Number(enquiry.estimated_cost) > 0 ? (
                        <Text style={styles.promptEnquiryQuote}>₹{enquiry.estimated_cost}</Text>
                      ) : null}
                    </View>
                    {enquiry.customer_phone || enquiry.imei ? (
                      <Text style={styles.promptEnquiryMeta} numberOfLines={1}>
                        {[
                          enquiry.customer_phone ? `📞 ${enquiry.customer_phone}` : null,
                          enquiry.imei ? `IMEI: ${formatIMEI(enquiry.imei)}` : null,
                        ]
                          .filter(Boolean)
                          .join('  •  ')}
                      </Text>
                    ) : null}
                    {enquiry.device_model ? (
                      <Text style={styles.promptEnquiryDevice} numberOfLines={1}>
                        📱 {enquiry.device_model}
                      </Text>
                    ) : null}
                    {enquiry.notes ? (
                      <Text style={styles.promptEnquiryNotes} numberOfLines={2}>
                        {enquiry.notes}
                      </Text>
                    ) : null}
                    <View style={styles.promptActionRow}>
                      <TouchableOpacity
                        style={[styles.promptActionBtn, styles.promptRepairBtn]}
                        onPress={() => handleSelectEnquiryToConvert(enquiry, 'Repair')}
                        activeOpacity={0.8}
                      >
                        <Feather name="tool" size={13} color={colors.textInverse} />
                        <Text style={styles.promptActionBtnText}>Convert to Repair</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.promptActionBtn, styles.promptPurchaseBtn]}
                        onPress={() => handleSelectEnquiryToConvert(enquiry, 'Purchase')}
                        activeOpacity={0.8}
                      >
                        <Feather name="shopping-bag" size={13} color={colors.textInverse} />
                        <Text style={styles.promptActionBtnText}>Convert to Purchase</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </ScrollView>

              <TouchableOpacity
                style={styles.promptDismissBtn}
                onPress={handleDismissEnquiryPrompt}
                activeOpacity={0.75}
              >
                <Text style={styles.promptDismissText}>Ignore & Continue New Entry</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    ...shadows.header,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  modalSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.full,
  },
  scrollBody: {
    flexGrow: 0,
  },
  scrollBodyContent: {
    padding: 16,
    paddingBottom: 24,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 6,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 8,
    marginBottom: 4,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.background,
    paddingHorizontal: 10,
  },
  inputIcon: {
    marginRight: 8,
  },
  textInput: {
    flex: 1,
    height: 42,
    fontSize: 14,
    color: colors.textPrimary,
  },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    marginLeft: 6,
    gap: 4,
  },
  scanBtnText: {
    color: colors.textInverse,
    fontSize: 12,
    fontWeight: '700',
  },
  matchBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
  },
  matchText: {
    fontSize: 12,
    color: colors.inStock,
  },
  actionTabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  actionTab: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionTabLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  actionFormWrap: {
    marginTop: 4,
  },
  plainInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.background,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 14,
    color: colors.textPrimary,
  },
  disabledInput: {
    backgroundColor: colors.surfaceSubtle,
    color: colors.textMuted,
  },
  multilineInput: {
    height: 70,
    paddingTop: 10,
    textAlignVertical: 'top',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  checkboxLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  checklistSection: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  checklistHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  dateChipsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
  dateChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dateChipText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  rowInputs: {
    flexDirection: 'row',
    marginTop: 4,
  },
  searchResultsBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surface,
    marginTop: 4,
    marginBottom: 8,
    overflow: 'hidden',
  },
  searchResultRow: {
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchResultName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  searchResultMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  qtyStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.background,
    height: 42,
  },
  qtyBtn: {
    width: 36,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  paymentChipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  paymentChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  paymentChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  paymentChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  paymentChipTextActive: {
    color: colors.textInverse,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.outOfStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  errorText: {
    color: colors.outOfStock,
    fontSize: 12,
    flex: 1,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.button,
  },
  submitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  submitText: {
    color: colors.textInverse,
    fontSize: 15,
    fontWeight: '800',
  },
  convertingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.lowStockBg,
    borderWidth: 1,
    borderColor: colors.lowStock,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
    gap: 8,
  },
  convertingBannerTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.lowStock,
  },
  convertingBannerSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  convertingCancelBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  convertingCancelText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  promptOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  promptCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.header,
  },
  promptHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  promptIconBadge: {
    width: 34,
    height: 34,
    borderRadius: borderRadius.full,
    backgroundColor: colors.lowStockBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  promptSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  promptList: {
    maxHeight: 320,
  },
  promptEnquiryCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 10,
  },
  promptEnquiryTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  promptEnquiryName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  promptEnquiryQuote: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.lowStock,
  },
  promptEnquiryMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 4,
  },
  promptEnquiryDevice: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 4,
  },
  promptEnquiryNotes: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },
  promptActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  promptActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: borderRadius.sm,
  },
  promptRepairBtn: {
    backgroundColor: colors.primary,
  },
  promptPurchaseBtn: {
    backgroundColor: colors.inStock,
  },
  promptActionBtnText: {
    color: colors.textInverse,
    fontSize: 12,
    fontWeight: '700',
  },
  promptDismissBtn: {
    marginTop: 4,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  promptDismissText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
});
