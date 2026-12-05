// components/EnquiryActionModal.js
import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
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

import { borderRadius, colors, shadows } from '../constants/theme';
import { closeEnquiry, updateEnquiry } from '../database/Helper';

const CLOSE_REASONS = [
  'Price too high',
  'Part / Model unavailable',
  'Customer repaired elsewhere',
  'Customer postponed',
  'Other',
];

export default function EnquiryActionModal({
  visible,
  mode = 'edit', // 'edit' | 'close'
  enquiry = null,
  onClose,
  onSuccess,
}) {
  const insets = useSafeAreaInsets();
  const bottomSafePad = Math.max((insets?.bottom || 0) + 12, Platform.OS === 'android' ? 56 : 24);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deviceModel, setDeviceModel] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [notes, setNotes] = useState('');
  const [closedReason, setClosedReason] = useState('Price too high');
  const [customReason, setCustomReason] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !enquiry) return;
    setCustomerName(enquiry.customer_name || enquiry.name || '');
    setCustomerPhone(enquiry.customer_phone || enquiry.phone || '');
    setDeviceModel(enquiry.device_model || '');
    setEstimatedCost(
      enquiry.estimated_cost != null && Number(enquiry.estimated_cost) > 0
        ? String(enquiry.estimated_cost)
        : ''
    );
    setFollowUpDate(enquiry.follow_up_date || '');
    setNotes(enquiry.notes || '');
    setClosedReason('Price too high');
    setCustomReason('');
  }, [visible, enquiry]);

  if (!enquiry) return null;

  const setRelativeFollowUp = (daysOffset) => {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    setFollowUpDate(`${yyyy}-${mm}-${dd}`);
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      if (mode === 'close') {
        const finalReason =
          closedReason === 'Other' ? customReason.trim() || 'Closed' : closedReason;
        await closeEnquiry(enquiry.id, finalReason);
      } else {
        await updateEnquiry(enquiry.id, {
          ...enquiry,
          customer_name: customerName.trim() || 'Walk-in Customer',
          customer_phone: customerPhone.trim(),
          device_model: deviceModel.trim(),
          estimated_cost: estimatedCost,
          follow_up_date: followUpDate.trim(),
          notes: notes.trim(),
        });
      }
      onSuccess?.();
      onClose?.();
    } catch (err) {
      Alert.alert('Error', err?.message || 'Unable to update enquiry.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: bottomSafePad }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {mode === 'close' ? 'Close / Mark Enquiry Lost' : 'Edit Enquiry'}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {enquiry.customer_name || enquiry.name || 'Walk-in Enquiry'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            {mode === 'close' ? (
              <>
                <Text style={styles.label}>Select Closure Reason</Text>
                <View style={styles.reasonsWrap}>
                  {CLOSE_REASONS.map((reason) => {
                    const active = closedReason === reason;
                    return (
                      <TouchableOpacity
                        key={reason}
                        style={[styles.reasonChip, active && styles.reasonChipActive]}
                        onPress={() => setClosedReason(reason)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.reasonChipText, active && styles.reasonChipTextActive]}>
                          {reason}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {closedReason === 'Other' && (
                  <TextInput
                    style={styles.input}
                    value={customReason}
                    onChangeText={setCustomReason}
                    placeholder="Enter reason..."
                    placeholderTextColor={colors.textMuted}
                  />
                )}
              </>
            ) : (
              <>
                <Text style={styles.label}>Customer Name</Text>
                <TextInput
                  style={styles.input}
                  value={customerName}
                  onChangeText={setCustomerName}
                  placeholder="Customer name"
                  placeholderTextColor={colors.textMuted}
                />

                <Text style={styles.label}>Phone Number</Text>
                <TextInput
                  style={styles.input}
                  value={customerPhone}
                  onChangeText={setCustomerPhone}
                  placeholder="Phone number"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                />

                <Text style={styles.label}>Device / Item Requested</Text>
                <TextInput
                  style={styles.input}
                  value={deviceModel}
                  onChangeText={setDeviceModel}
                  placeholder="e.g. iPhone 14 Pro Screen"
                  placeholderTextColor={colors.textMuted}
                />

                <Text style={styles.label}>Quoted Amount (₹)</Text>
                <TextInput
                  style={styles.input}
                  value={estimatedCost}
                  onChangeText={setEstimatedCost}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />

                <Text style={styles.label}>Follow-Up Date</Text>
                <View style={styles.dateRow}>
                  <TouchableOpacity style={styles.dateChip} onPress={() => setRelativeFollowUp(0)}>
                    <Text style={styles.dateChipText}>Today</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.dateChip} onPress={() => setRelativeFollowUp(1)}>
                    <Text style={styles.dateChipText}>Tomorrow</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.dateChip} onPress={() => setRelativeFollowUp(3)}>
                    <Text style={styles.dateChipText}>+3 Days</Text>
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={styles.input}
                  value={followUpDate}
                  onChangeText={setFollowUpDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                />

                <Text style={styles.label}>Notes</Text>
                <TextInput
                  style={[styles.input, { height: 74, textAlignVertical: 'top', paddingTop: 10 }]}
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Enquiry notes or customer requirements..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                />
              </>
            )}

            <TouchableOpacity
              style={[
                styles.saveBtn,
                mode === 'close' && styles.closeEnquiryBtn,
                loading && { opacity: 0.7 },
              ]}
              onPress={handleSave}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color={colors.textInverse} size="small" />
              ) : (
                <Text style={styles.saveBtnText}>
                  {mode === 'close' ? 'Confirm Close Enquiry' : 'Save Enquiry Changes'}
                </Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    maxHeight: '88%',
    ...shadows.floating,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.primary,
  },
  subtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    padding: 18,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  input: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 12,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  dateChip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dateChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  reasonsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  reasonChip: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  reasonChipActive: {
    backgroundColor: colors.outOfStockBg,
    borderColor: colors.outOfStock,
  },
  reasonChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  reasonChipTextActive: {
    color: colors.outOfStock,
    fontWeight: '800',
  },
  saveBtn: {
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    marginBottom: 14,
    ...shadows.card,
  },
  closeEnquiryBtn: {
    backgroundColor: colors.outOfStock,
  },
  saveBtnText: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '800',
  },
});
