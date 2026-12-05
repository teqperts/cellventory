// components/AddDeviceModal.js
import { Feather } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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
import { addRepair, formatTokenNumber, updateRepair } from '../database/Helper';
import { listShopMembers } from '../services/ShopMembershipService';
import { cleanIMEI, validateIMEI } from '../utils/imei';

const CONDITION_CHECKS = [
  { key: 'screen_cracked', label: 'Screen Cracked' },
  { key: 'frame_dented', label: 'Frame / Back Dented' },
  { key: 'liquid_damage', label: 'Liquid Indicator' },
  { key: 'camera_ok', label: 'Camera Tested OK' },
  { key: 'touch_ok', label: 'Touch Tested OK' },
  { key: 'charging_ok', label: 'Charging Tested OK' },
];

const WARRANTY_PRESETS = [0, 15, 30, 90];

export default function AddDeviceModal({
  visible,
  onClose,
  customer,
  onSuccess,
  mode = 'create',
  initialRepair = null,
}) {
  const isEditMode = mode === 'edit' && Boolean(initialRepair);
  let shopContext = {};
  try {
    shopContext = useShop() || {};
  } catch {
    shopContext = {};
  }
  const shopId = shopContext.shopId || null;

  const insets = useSafeAreaInsets();
  const bottomSafePad = Math.max((insets?.bottom || 0) + 12, Platform.OS === 'android' ? 56 : 24);
  const scrollRef = useRef(null);
  const scrollToBottom = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 180);
  };
  const [deviceModel, setDeviceModel] = useState('');
  const [imei, setImei] = useState('');
  const [issue, setIssue] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [advancePaid, setAdvancePaid] = useState('');
  const [passcode, setPasscode] = useState('');
  const [passcodeDisabled, setPasscodeDisabled] = useState(false);
  const [simReturned, setSimReturned] = useState(true);
  const [sdReturned, setSdReturned] = useState(false);
  const [assignedTo, setAssignedTo] = useState('');
  const [warrantyDays, setWarrantyDays] = useState(0);
  const [conditionFlags, setConditionFlags] = useState({});
  const [teamMembers, setTeamMembers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (isEditMode && initialRepair) {
      setDeviceModel(initialRepair.device_model || '');
      setImei(cleanIMEI(initialRepair.imei || ''));
      setIssue(initialRepair.issue || initialRepair.notes || '');
      setDeliveryDate(initialRepair.delivery_date || '');
      setEstimatedCost(
        initialRepair.estimated_cost != null && Number(initialRepair.estimated_cost) > 0
          ? String(initialRepair.estimated_cost)
          : ''
      );
      setAdvancePaid(
        initialRepair.advance_paid != null && Number(initialRepair.advance_paid) > 0
          ? String(initialRepair.advance_paid)
          : ''
      );
      setPasscode(initialRepair.passcode || '');
      setPasscodeDisabled(Boolean(initialRepair.passcode_disabled));
      setSimReturned(
        initialRepair.sim_returned !== undefined ? Boolean(initialRepair.sim_returned) : true
      );
      setSdReturned(Boolean(initialRepair.sd_returned));
      setAssignedTo(initialRepair.assigned_to || '');
      setWarrantyDays(Number(initialRepair.warranty_days) || 0);
      try {
        setConditionFlags(
          initialRepair.intake_checklist ? JSON.parse(initialRepair.intake_checklist) : {}
        );
      } catch {
        setConditionFlags({});
      }
    } else {
      setDeviceModel('');
      setImei('');
      setIssue('');
      setDeliveryDate('');
      setEstimatedCost('');
      setAdvancePaid('');
      setPasscode('');
      setPasscodeDisabled(false);
      setSimReturned(true);
      setSdReturned(false);
      setAssignedTo('');
      setWarrantyDays(0);
      setConditionFlags({});
    }
  }, [visible, isEditMode, initialRepair]);

  useEffect(() => {
    if (!visible || !shopId) return;
    listShopMembers(shopId)
      .then((list) => setTeamMembers((list || []).filter((m) => m.status === 'active')))
      .catch(() => {});
  }, [visible, shopId]);

  const parsedCost = parseFloat(estimatedCost) || 0;
  const parsedAdvance = parseFloat(advancePaid) || 0;
  const balanceDue = Math.max(0, parsedCost - parsedAdvance);

  const toggleConditionFlag = (key) => {
    setConditionFlags((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setRelativeDelivery = (daysOffset) => {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    setDeliveryDate(`${yyyy}-${mm}-${dd}`);
  };

  const handleSave = async () => {
    if (!deviceModel.trim()) {
      Alert.alert('Required Field', 'Please enter the device model (e.g. iPhone 13, Samsung S22).');
      return;
    }

    try {
      setLoading(true);
      const serializedChecklist = JSON.stringify(conditionFlags);
      if (isEditMode) {
        await updateRepair(initialRepair.id, {
          ...initialRepair,
          device_model: deviceModel.trim(),
          imei: imei.trim(),
          issue: issue.trim(),
          notes: issue.trim(),
          delivery_date: deliveryDate.trim(),
          estimated_cost: parsedCost,
          advance_paid: parsedAdvance,
          passcode: passcodeDisabled ? '' : passcode.trim(),
          passcode_disabled: passcodeDisabled ? 1 : 0,
          sim_returned: simReturned ? 1 : 0,
          sd_returned: sdReturned ? 1 : 0,
          assigned_to: assignedTo.trim(),
          warranty_days: warrantyDays,
          intake_checklist: serializedChecklist,
        });
        if (onSuccess) onSuccess();
        onClose();
        Alert.alert('✅ Repair Updated', `Changes saved for ${deviceModel}.`);
      } else {
        const createdRep = await addRepair({
          customer_id: customer.id,
          device_model: deviceModel.trim(),
          imei: imei.trim(),
          issue: issue.trim(),
          delivery_date: deliveryDate.trim(),
          estimated_cost: parsedCost,
          advance_paid: parsedAdvance,
          passcode: passcodeDisabled ? '' : passcode.trim(),
          passcode_disabled: passcodeDisabled ? 1 : 0,
          sim_returned: simReturned ? 1 : 0,
          sd_returned: sdReturned ? 1 : 0,
          assigned_to: assignedTo.trim(),
          warranty_days: warrantyDays,
          intake_checklist: serializedChecklist,
        });

        const tokenStr = formatTokenNumber(createdRep?.id);
        if (onSuccess) onSuccess();
        onClose();
        Alert.alert('✅ Device Added', `New repair for ${deviceModel} registered (Token #${tokenStr}).`);
      }
    } catch (err) {
      console.error('Failed to save device repair:', err);
      Alert.alert('Error', err.message || 'Failed to save device repair.');
    } finally {
      setLoading(false);
    }
  };

  const cleanedImei = cleanIMEI(imei);
  const isImeiValid = cleanedImei.length === 15 ? validateIMEI(cleanedImei) : null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.modalOverlay}
      >
        <View style={[styles.modalSheet, { paddingBottom: bottomSafePad }]}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.sheetTitle}>
                {isEditMode ? 'Edit Repair Job' : '+ Add Device to Repair'}
              </Text>
              <Text style={styles.sheetSubtitle}>
                Client: {customer?.name || initialRepair?.customer_name || 'Customer'} ({customer?.phone || initialRepair?.customer_phone || 'No phone'})
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.sheetScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Device Model */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Device Model *</Text>
              <View style={styles.inputWrap}>
                <Feather name="smartphone" size={16} color={colors.primary} style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.input}
                  placeholder="e.g. iPhone 14 Pro, Samsung Galaxy S23"
                  placeholderTextColor={colors.textMuted}
                  value={deviceModel}
                  onChangeText={setDeviceModel}
                />
              </View>
            </View>

            {/* IMEI & Scanner */}
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.inputLabel}>Device IMEI / Serial (Optional)</Text>
                {cleanedImei.length === 15 && (
                  <Text style={[styles.luhnBadge, isImeiValid ? styles.luhnValid : styles.luhnInvalid]}>
                    {isImeiValid ? '✓ Valid IMEI' : '⚠ Invalid Checksum'}
                  </Text>
                )}
              </View>
              <View style={styles.imeiInputWrap}>
                <TextInput
                  style={styles.imeiInput}
                  placeholder="15-digit IMEI number"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  maxLength={18}
                  value={imei}
                  onChangeText={(val) => setImei(cleanIMEI(val))}
                />
                <TouchableOpacity
                  style={styles.scanBtn}
                  onPress={() => setScannerVisible(true)}
                  activeOpacity={0.8}
                >
                  <Feather name="maximize" size={14} color={colors.textInverse} style={{ marginRight: 4 }} />
                  <Text style={styles.scanBtnText}>Scan</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Problem / Fault Description */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Fault / Repair Issue</Text>
              <View style={[styles.inputWrap, { height: 70, alignItems: 'flex-start', paddingTop: 8 }]}>
                <TextInput
                  style={[styles.input, { textAlignVertical: 'top' }]}
                  placeholder="e.g. Screen broken, battery drain, touch not responding..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                  numberOfLines={3}
                  value={issue}
                  onChangeText={setIssue}
                />
              </View>
            </View>

            {/* Device Passcode / Pattern */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Device Passcode / PIN / Pattern</Text>
              <View style={[styles.inputWrap, passcodeDisabled && { backgroundColor: colors.surfaceSubtle }]}>
                <Feather name="lock" size={16} color={colors.primary} style={{ marginRight: 8 }} />
                <TextInput
                  style={[styles.input, passcodeDisabled && { color: colors.textMuted }]}
                  placeholder={passcodeDisabled ? 'Passcode Disabled / None' : 'e.g. 1234 or Pattern'}
                  placeholderTextColor={colors.textMuted}
                  value={passcode}
                  onChangeText={setPasscode}
                  editable={!passcodeDisabled}
                />
              </View>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}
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
                <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                  No Passcode / Passcode Disabled
                </Text>
              </TouchableOpacity>
            </View>

            {/* Dispute Checklist */}
            <View style={[styles.inputGroup, { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }]}>
              <Text style={[styles.inputLabel, { fontWeight: '800' }]}>Intake Checklist (Dispute Prevention)</Text>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}
                onPress={() => setSimReturned(!simReturned)}
                activeOpacity={0.7}
              >
                <Feather
                  name={simReturned ? 'check-square' : 'square'}
                  size={17}
                  color={simReturned ? '#059669' : colors.textMuted}
                />
                <Text style={{ fontSize: 13, color: simReturned ? '#059669' : colors.textSecondary }}>
                  SIM Card Returned to Customer
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}
                onPress={() => setSdReturned(!sdReturned)}
                activeOpacity={0.7}
              >
                <Feather
                  name={sdReturned ? 'check-square' : 'square'}
                  size={17}
                  color={sdReturned ? '#059669' : colors.textMuted}
                />
                <Text style={{ fontSize: 13, color: sdReturned ? '#059669' : colors.textSecondary }}>
                  Memory / SD Card Returned to Customer
                </Text>
              </TouchableOpacity>

              <Text style={[styles.inputLabel, { marginTop: 10 }]}>Device Condition Checks</Text>
              <View style={styles.conditionChipsWrap}>
                {CONDITION_CHECKS.map((item) => {
                  const active = Boolean(conditionFlags[item.key]);
                  return (
                    <TouchableOpacity
                      key={item.key}
                      style={[styles.conditionChip, active && styles.conditionChipActive]}
                      onPress={() => toggleConditionFlag(item.key)}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.conditionChipText, active && styles.conditionChipTextActive]}>
                        {active ? '✓ ' : ''}{item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Technician & Warranty */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Assigned Technician (Optional)</Text>
              {teamMembers.length > 0 && (
                <View style={styles.dateChipsRow}>
                  {teamMembers.map((member) => {
                    const label = member.displayName || member.email;
                    const active = assignedTo === label;
                    return (
                      <TouchableOpacity
                        key={member.uid || member.email}
                        style={[styles.dateChip, active && styles.warrantyChipActive]}
                        onPress={() => setAssignedTo(active ? '' : label)}
                      >
                        <Text style={[styles.dateChipText, active && styles.warrantyChipTextActive]}>
                          {label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
              <View style={styles.inputWrap}>
                <Feather name="user-check" size={16} color={colors.primary} style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.input}
                  placeholder="Technician name"
                  placeholderTextColor={colors.textMuted}
                  value={assignedTo}
                  onChangeText={setAssignedTo}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Repair Warranty</Text>
              <View style={styles.dateChipsRow}>
                {WARRANTY_PRESETS.map((days) => {
                  const active = warrantyDays === days;
                  return (
                    <TouchableOpacity
                      key={days}
                      style={[styles.dateChip, active && styles.warrantyChipActive]}
                      onPress={() => setWarrantyDays(days)}
                    >
                      <Text style={[styles.dateChipText, active && styles.warrantyChipTextActive]}>
                        {days === 0 ? 'No Warranty' : `${days} Days`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Delivery Date */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Promised Delivery Date</Text>
              <View style={styles.dateChipsRow}>
                <TouchableOpacity style={styles.dateChip} onPress={() => setRelativeDelivery(0)}>
                  <Text style={styles.dateChipText}>Today</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.dateChip} onPress={() => setRelativeDelivery(1)}>
                  <Text style={styles.dateChipText}>Tomorrow</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.dateChip} onPress={() => setRelativeDelivery(2)}>
                  <Text style={styles.dateChipText}>+2 Days</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.dateChip} onPress={() => setRelativeDelivery(3)}>
                  <Text style={styles.dateChipText}>+3 Days</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.inputWrap}>
                <Feather name="calendar" size={16} color={colors.primary} style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.input}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                  value={deliveryDate}
                  onChangeText={setDeliveryDate}
                />
              </View>
            </View>

            {/* Financial Costing & Khata */}
            <View style={styles.financialsRow}>
              <View style={[styles.inputGroup, { flex: 1, marginRight: 8 }]}>
                <Text style={styles.inputLabel}>Est. Cost (₹)</Text>
                <View style={styles.inputWrap}>
                  <Text style={styles.currencyPrefix}>₹</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                    value={estimatedCost}
                    onChangeText={setEstimatedCost}
                    onFocus={scrollToBottom}
                  />
                </View>
              </View>

              <View style={[styles.inputGroup, { flex: 1 }]}>
                <Text style={styles.inputLabel}>Advance Paid (₹)</Text>
                <View style={styles.inputWrap}>
                  <Text style={styles.currencyPrefix}>₹</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                    value={advancePaid}
                    onChangeText={setAdvancePaid}
                    onFocus={scrollToBottom}
                  />
                </View>
              </View>
            </View>

            {parsedCost > 0 && (
              <View style={styles.balanceDueBanner}>
                <Feather name="info" size={14} color="#D97706" style={{ marginRight: 6 }} />
                <Text style={styles.balanceDueText}>
                  Balance Due on Delivery: <Text style={{ fontWeight: '800' }}>₹{balanceDue}</Text>
                </Text>
              </View>
            )}

            {/* Submit Action */}
            <TouchableOpacity
              style={[styles.saveBtn, loading && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <View style={styles.saveBtnRow}>
                  <Feather name="check" size={16} color={colors.textInverse} style={{ marginRight: 6 }} />
                  <Text style={styles.saveBtnText}>
                    {isEditMode ? 'Save Repair Changes' : 'Save Device Repair'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <View style={{ height: 24 }} />
          </ScrollView>
        </View>

        {/* Integrated IMEI Barcode Scanner Modal */}
        <IMEIScannerModal
          visible={scannerVisible}
          onClose={() => setScannerVisible(false)}
          onScanned={(code) => {
            setImei(cleanIMEI(code));
            setScannerVisible(false);
          }}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    paddingHorizontal: 20,
    paddingTop: 18,
    ...shadows.floating,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary,
  },
  sheetSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    marginTop: 14,
  },
  inputGroup: {
    marginBottom: 14,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    height: 46,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
  },
  imeiInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  imeiInput: {
    flex: 1,
    height: 46,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    fontSize: 14,
    color: colors.textPrimary,
    marginRight: 8,
  },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: borderRadius.md,
  },
  scanBtnText: {
    color: colors.textInverse,
    fontSize: 12,
    fontWeight: '700',
  },
  luhnBadge: {
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  luhnValid: {
    color: colors.inStock,
    backgroundColor: colors.inStockBg,
  },
  luhnInvalid: {
    color: colors.outOfStock,
    backgroundColor: colors.outOfStockBg,
  },
  dateChipsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 8,
  },
  dateChip: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: borderRadius.full,
  },
  dateChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  conditionChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  conditionChip: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: borderRadius.full,
  },
  conditionChipActive: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.primary,
  },
  conditionChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  conditionChipTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  warrantyChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  warrantyChipTextActive: {
    color: colors.textInverse,
  },
  financialsRow: {
    flexDirection: 'row',
  },
  currencyPrefix: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textMuted,
    marginRight: 6,
  },
  balanceDueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.lowStockBg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  balanceDueText: {
    fontSize: 12,
    color: colors.lowStock,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    height: 48,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    ...shadows.card,
  },
  saveBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  saveBtnText: {
    color: colors.textInverse,
    fontSize: 15,
    fontWeight: '700',
  },
});
