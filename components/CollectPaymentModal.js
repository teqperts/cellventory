// components/CollectPaymentModal.js
import { Feather, FontAwesome5 } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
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

import { borderRadius, colors, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import {
  deliverRepairWithPayment,
  formatTokenNumber,
  recordCustomerPayment,
} from '../database/Helper';
import { formatINR } from '../utils/customers';

const DELIVERY_MODES = ['Cash', 'UPI', 'Card', 'Khata'];
const SETTLEMENT_MODES = ['Cash', 'UPI', 'Card'];

export default function CollectPaymentModal({
  visible,
  mode = 'settlement', // 'delivery' | 'settlement'
  customer = null,
  repair = null,
  defaultAmount = 0,
  onClose,
  onSuccess,
}) {
  const insets = useSafeAreaInsets();
  const bottomSafePad = Math.max((insets?.bottom || 0) + 12, Platform.OS === 'android' ? 56 : 24);
  let shopContext = {};
  try {
    shopContext = useShop() || {};
  } catch {
    shopContext = {};
  }
  const shopName = shopContext.shopName || 'Cellventory';

  const isDelivery = mode === 'delivery' && Boolean(repair);
  const availableModes = isDelivery ? DELIVERY_MODES : SETTLEMENT_MODES;

  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [notes, setNotes] = useState('');
  const [shareWhatsApp, setShareWhatsApp] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const initAmt = Number(defaultAmount) > 0 ? String(Number(defaultAmount)) : '';
    setAmount(initAmt);
    setPaymentMode('Cash');
    setNotes('');
    setShareWhatsApp(false);
  }, [visible, defaultAmount, mode, repair?.id, customer?.id]);

  const parsedAmount = parseFloat(amount) || 0;
  const isKhataMode = paymentMode === 'Khata';

  const sendWhatsAppReceipt = (paidAmt, usedMode) => {
    const rawPhone = customer?.phone || repair?.customer?.phone || repair?.customer_phone || '';
    const digits = String(rawPhone).replace(/\D/g, '');
    const waNum = digits.length === 10 ? `91${digits}` : digits;
    if (!waNum) return;

    const custName = customer?.name || repair?.customer?.name || repair?.customer_name || 'Customer';
    const lines = [
      isDelivery ? `✅ *DEVICE DELIVERED — RECEIPT*` : `💳 *PAYMENT RECEIPT*`,
      `🏪 *${shopName}*`,
      repair?.id ? `🎟️ *Token:* #${formatTokenNumber(repair.id)}` : null,
      repair?.device_model ? `📱 *Device:* ${repair.device_model}` : null,
      `👤 *Customer:* ${custName}`,
      usedMode === 'Khata'
        ? `📒 *Status:* Delivered on Khata (Due: ${formatINR(defaultAmount)})`
        : `💰 *Paid:* ${formatINR(paidAmt)} (${usedMode})`,
      notes.trim() ? `📝 *Notes:* ${notes.trim()}` : null,
      `Thank you for choosing ${shopName}!`,
    ].filter(Boolean);

    Linking.openURL(`https://wa.me/${waNum}?text=${encodeURIComponent(lines.join('\n'))}`).catch(
      () => {
        Alert.alert('WhatsApp Unavailable', 'Could not open WhatsApp on this device.');
      }
    );
  };

  const handleConfirm = async () => {
    if (!isDelivery && parsedAmount <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a payment amount greater than zero.');
      return;
    }

    if (isDelivery && !isKhataMode && Number(defaultAmount) > 0 && parsedAmount < 0) {
      Alert.alert('Invalid Amount', 'Payment amount cannot be negative.');
      return;
    }

    setLoading(true);
    try {
      if (isDelivery) {
        const collected = isKhataMode ? 0 : parsedAmount;
        await deliverRepairWithPayment(repair.id, {
          collectedAmount: collected,
          paymentMode,
          notes: notes.trim(),
        });
        if (shareWhatsApp) {
          sendWhatsAppReceipt(collected, paymentMode);
        }
        onSuccess?.();
        onClose?.();
      } else {
        const targetCustomerId = customer?.id || repair?.customer_id;
        await recordCustomerPayment({
          customer_id: targetCustomerId,
          repair_id: repair?.id || null,
          amount: parsedAmount,
          payment_mode: paymentMode,
          notes: notes.trim(),
        });
        if (shareWhatsApp) {
          sendWhatsAppReceipt(parsedAmount, paymentMode);
        }
        onSuccess?.();
        onClose?.();
      }
    } catch (err) {
      Alert.alert('Error', err?.message || 'Unable to save payment.');
    } finally {
      setLoading(false);
    }
  };

  const title = isDelivery
    ? 'Deliver & Collect Payment'
    : repair
    ? 'Record Repair Payment'
    : 'Settle Khata Balance';

  const subtitle = isDelivery
    ? `${repair?.device_model || 'Device'} · ${formatTokenNumber(repair?.id)}`
    : `${customer?.name || 'Customer'}${Number(defaultAmount) > 0 ? ` · Due ${formatINR(defaultAmount)}` : ''}`;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: bottomSafePad }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Payment Mode</Text>
              <View style={styles.modesRow}>
                {availableModes.map((m) => {
                  const active = paymentMode === m;
                  return (
                    <TouchableOpacity
                      key={m}
                      style={[
                        styles.modeBtn,
                        active && (m === 'Khata' ? styles.modeBtnKhataActive : styles.modeBtnActive),
                      ]}
                      onPress={() => setPaymentMode(m)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.modeText,
                          active && (m === 'Khata' ? styles.modeTextKhataActive : styles.modeTextActive),
                        ]}
                      >
                        {m}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {!isKhataMode ? (
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Amount Collected (₹)</Text>
                <View style={styles.inputWrap}>
                  <Text style={styles.prefix}>₹</Text>
                  <TextInput
                    style={styles.input}
                    value={amount}
                    onChangeText={setAmount}
                    placeholder="0"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                  />
                </View>
                {Number(defaultAmount) > 0 && (
                  <View style={styles.quickRow}>
                    <TouchableOpacity
                      style={styles.quickChip}
                      onPress={() => setAmount(String(Number(defaultAmount)))}
                    >
                      <Text style={styles.quickChipText}>Full ({formatINR(defaultAmount)})</Text>
                    </TouchableOpacity>
                    {Number(defaultAmount) >= 200 && (
                      <TouchableOpacity
                        style={styles.quickChip}
                        onPress={() => setAmount(String(Math.round(Number(defaultAmount) / 2)))}
                      >
                        <Text style={styles.quickChipText}>
                          Half ({formatINR(Math.round(Number(defaultAmount) / 2))})
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.khataNotice}>
                <Feather name="book-open" size={15} color={colors.lowStock} style={{ marginRight: 8 }} />
                <Text style={styles.khataNoticeText}>
                  Device will be marked Delivered and {formatINR(defaultAmount)} will remain in the customer&apos;s Khata balance.
                </Text>
              </View>
            )}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={styles.notesInput}
                value={notes}
                onChangeText={setNotes}
                placeholder="e.g. UPI ref, partial payment..."
                placeholderTextColor={colors.textMuted}
              />
            </View>

            {(customer?.phone || repair?.customer?.phone || repair?.customer_phone) ? (
              <TouchableOpacity
                style={styles.waToggleRow}
                onPress={() => setShareWhatsApp((v) => !v)}
                activeOpacity={0.75}
              >
                <Feather
                  name={shareWhatsApp ? 'check-square' : 'square'}
                  size={18}
                  color={shareWhatsApp ? colors.inStock : colors.textMuted}
                />
                <FontAwesome5 name="whatsapp" size={15} color={colors.inStock} style={{ marginLeft: 8 }} />
                <Text style={styles.waToggleText}>Send receipt on WhatsApp</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[styles.confirmBtn, loading && { opacity: 0.7 }]}
              onPress={handleConfirm}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color={colors.textInverse} size="small" />
              ) : (
                <Text style={styles.confirmBtnText}>
                  {isDelivery
                    ? isKhataMode
                      ? 'Deliver on Khata'
                      : `Confirm Delivery (${formatINR(parsedAmount)})`
                    : `Save Payment (${formatINR(parsedAmount)})`}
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
    maxHeight: '85%',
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
  fieldGroup: {
    marginBottom: 14,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  modesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
  },
  modeBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modeBtnKhataActive: {
    backgroundColor: colors.lowStockBg,
    borderColor: colors.lowStock,
  },
  modeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modeTextActive: {
    color: colors.textInverse,
  },
  modeTextKhataActive: {
    color: colors.lowStock,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    height: 46,
  },
  prefix: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primary,
    marginRight: 6,
  },
  input: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  quickChip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  quickChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  khataNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.lowStockBg,
    borderWidth: 1,
    borderColor: colors.lowStock,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 14,
  },
  khataNoticeText: {
    flex: 1,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 17,
  },
  notesInput: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 13,
    color: colors.textPrimary,
  },
  waToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    marginBottom: 10,
  },
  waToggleText: {
    marginLeft: 8,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  confirmBtn: {
    backgroundColor: colors.inStock,
    borderRadius: borderRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    marginBottom: 12,
    ...shadows.card,
  },
  confirmBtnText: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '800',
  },
});
