// components/MultiSaleModal.js
import { Feather, FontAwesome5 } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useState } from 'react';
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
  getAllItems,
  recordMultiItemSale,
  searchCustomersByPhonePrefix,
} from '../database/Helper';
import { formatINR } from '../utils/customers';
import { validateQuickSaleCustomer } from './QuickSaleModal';

const PAYMENT_MODES = ['Cash', 'UPI', 'Card', 'Khata'];

export default function MultiSaleModal({ visible, onClose, onSuccess }) {
  const insets = useSafeAreaInsets();
  const bottomSafePad = Math.max((insets?.bottom || 0) + 12, Platform.OS === 'android' ? 56 : 24);
  let shopContext = {};
  try {
    shopContext = useShop() || {};
  } catch {
    shopContext = {};
  }
  const shopName = shopContext.shopName || 'Cellventory';

  const [inventory, setInventory] = useState([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState([]); // [{ item_id, name, category, maxQty, quantity, cost_price, sold_price }]
  const [discount, setDiscount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phoneSuggestions, setPhoneSuggestions] = useState([]);
  const [notes, setNotes] = useState('');
  const [shareWhatsApp, setShareWhatsApp] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setCart([]);
    setDiscount('');
    setPaymentMode('Cash');
    setCustomerPhone('');
    setCustomerName('');
    setPhoneSuggestions([]);
    setNotes('');
    setShareWhatsApp(false);
    getAllItems()
      .then((all) => setInventory((all || []).filter((i) => Number(i.quantity) > 0)))
      .catch(() => setInventory([]));
  }, [visible]);

  const filteredInventory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const inCartIds = new Set(cart.map((c) => c.item_id));
    return inventory
      .filter((i) => !inCartIds.has(i.id))
      .filter((i) => {
        if (!q) return true;
        return [i.name, i.brand, i.model, i.category]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      })
      .slice(0, 15);
  }, [inventory, search, cart]);

  const grossSubtotal = useMemo(
    () => cart.reduce((sum, c) => sum + (parseFloat(c.sold_price) || 0) * c.quantity, 0),
    [cart]
  );
  const parsedDiscount = Math.min(Math.max(0, parseFloat(discount) || 0), grossSubtotal);
  const netTotal = Math.max(0, grossSubtotal - parsedDiscount);

  const handleAddToCart = (item) => {
    setCart((prev) => [
      ...prev,
      {
        item_id: item.id,
        name: item.name,
        category: item.category || '',
        maxQty: Number(item.quantity) || 1,
        quantity: 1,
        cost_price: Number(item.cost_price) || 0,
        sold_price: String(item.selling_price ?? 0),
      },
    ]);
    setSearch('');
  };

  const updateCartLine = (itemId, patch) => {
    setCart((prev) =>
      prev.map((line) => (line.item_id === itemId ? { ...line, ...patch } : line))
    );
  };

  const removeCartLine = (itemId) => {
    setCart((prev) => prev.filter((line) => line.item_id !== itemId));
  };

  const handlePhoneChange = async (val) => {
    setCustomerPhone(val);
    const digits = String(val || '').replace(/\D/g, '');
    if (digits.length < 3) {
      setPhoneSuggestions([]);
      return;
    }
    try {
      const matches = await searchCustomersByPhonePrefix(digits, 5);
      setPhoneSuggestions(matches || []);
    } catch {
      setPhoneSuggestions([]);
    }
  };

  const buildCombinedReceiptText = (billResult) => {
    const dateStr = new Date().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const itemLines = billResult.sales.map(
      (s, idx) => `${idx + 1}. ${s.item_name} x${s.quantity} — ${formatINR(s.line_total)}`
    );
    return [
      `🧾 *${shopName}* — Bill Receipt`,
      `🆔 *Bill No:* ${billResult.billId}`,
      `📅 *Date:* ${dateStr}`,
      customerName.trim() ? `👤 *Customer:* ${customerName.trim()}` : null,
      `--------------------------------`,
      ...itemLines,
      `--------------------------------`,
      billResult.discount > 0 ? `Subtotal: ${formatINR(billResult.grossSubtotal)}` : null,
      billResult.discount > 0 ? `Discount: -${formatINR(billResult.discount)}` : null,
      `💰 *Total (${paymentMode}):* ${formatINR(billResult.netTotal)}`,
      `Thank you for your business!`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleConfirmBill = async () => {
    if (cart.length === 0) {
      Alert.alert('Empty Bill', 'Add at least one item to the bill.');
      return;
    }

    const custCheck = validateQuickSaleCustomer(paymentMode, customerName, customerPhone);
    if (!custCheck.valid) {
      Alert.alert('Customer Required for Khata', custCheck.error);
      return;
    }

    setLoading(true);
    try {
      const result = await recordMultiItemSale({
        cartItems: cart,
        payment_mode: paymentMode,
        customer_name: customerName,
        customer_phone: customerPhone,
        discount: parsedDiscount,
        notes,
      });

      const receipt = buildCombinedReceiptText(result);
      if (shareWhatsApp) {
        const cleanDigits = customerPhone.replace(/\D/g, '');
        const url = cleanDigits
          ? `https://wa.me/${cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits}?text=${encodeURIComponent(receipt)}`
          : `whatsapp://send?text=${encodeURIComponent(receipt)}`;
        Linking.openURL(url).catch(() => {});
      }

      Alert.alert(
        '✅ Bill Saved',
        `Bill ${result.billId} recorded for ${formatINR(result.netTotal)} (${paymentMode}).`,
        [
          {
            text: 'Copy Receipt',
            onPress: async () => {
              await Clipboard.setStringAsync(receipt);
              onSuccess?.();
              onClose?.();
            },
          },
          {
            text: 'Done',
            onPress: () => {
              onSuccess?.();
              onClose?.();
            },
          },
        ]
      );
    } catch (err) {
      Alert.alert('Checkout Failed', err?.message || 'Unable to complete multi-item sale.');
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
              <Text style={styles.title}>New Multi-Item Bill</Text>
              <Text style={styles.subtitle}>Combine multiple items into one receipt</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            {/* Search & Add Item */}
            <Text style={styles.sectionLabel}>1. ADD ITEMS TO BILL</Text>
            <View style={styles.searchWrap}>
              <Feather name="search" size={15} color={colors.textMuted} style={{ marginRight: 8 }} />
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder="Search item to add..."
                placeholderTextColor={colors.textMuted}
              />
            </View>

            {(search.trim().length > 0 || cart.length === 0) && (
              <View style={styles.pickerBox}>
                {filteredInventory.length === 0 ? (
                  <Text style={styles.emptySearchText}>No matching in-stock items.</Text>
                ) : (
                  filteredInventory.slice(0, 6).map((item) => (
                    <TouchableOpacity
                      key={`pick-${item.id}`}
                      style={styles.pickRow}
                      onPress={() => handleAddToCart(item)}
                    >
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={styles.pickName} numberOfLines={1}>{item.name}</Text>
                        <Text style={styles.pickMeta}>{item.quantity} left · {item.category}</Text>
                      </View>
                      <Text style={styles.pickPrice}>{formatINR(item.selling_price || 0)}</Text>
                      <Feather name="plus-circle" size={16} color={colors.primary} style={{ marginLeft: 8 }} />
                    </TouchableOpacity>
                  ))
                )}
              </View>
            )}

            {/* Cart Items */}
            {cart.length > 0 && (
              <View style={styles.cartBox}>
                <Text style={styles.sectionLabel}>BILL ITEMS ({cart.length})</Text>
                {cart.map((line) => (
                  <View key={`cart-${line.item_id}`} style={styles.cartLine}>
                    <View style={styles.cartLineTop}>
                      <Text style={styles.cartItemName} numberOfLines={1}>{line.name}</Text>
                      <TouchableOpacity onPress={() => removeCartLine(line.item_id)}>
                        <Feather name="trash-2" size={14} color={colors.outOfStock} />
                      </TouchableOpacity>
                    </View>
                    <View style={styles.cartControls}>
                      <View style={styles.qtyStepper}>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() =>
                            updateCartLine(line.item_id, { quantity: Math.max(1, line.quantity - 1) })
                          }
                        >
                          <Text style={styles.stepText}>−</Text>
                        </TouchableOpacity>
                        <Text style={styles.qtyVal}>{line.quantity}</Text>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() =>
                            updateCartLine(line.item_id, {
                              quantity: Math.min(line.maxQty, line.quantity + 1),
                            })
                          }
                        >
                          <Text style={styles.stepText}>+</Text>
                        </TouchableOpacity>
                      </View>
                      <View style={styles.priceInputWrap}>
                        <Text style={styles.currency}>₹</Text>
                        <TextInput
                          style={styles.priceInput}
                          value={line.sold_price}
                          onChangeText={(val) => updateCartLine(line.item_id, { sold_price: val })}
                          keyboardType="numeric"
                        />
                      </View>
                      <Text style={styles.lineTotal}>
                        {formatINR((parseFloat(line.sold_price) || 0) * line.quantity)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Discount & Payment */}
            <Text style={styles.sectionLabel}>2. PAYMENT & CUSTOMER</Text>
            <View style={styles.rowFields}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.fieldLabel}>Discount (₹)</Text>
                <TextInput
                  style={styles.textInput}
                  value={discount}
                  onChangeText={setDiscount}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Customer Phone</Text>
                <TextInput
                  style={styles.textInput}
                  value={customerPhone}
                  onChangeText={handlePhoneChange}
                  placeholder="Optional (req. Khata)"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                />
              </View>
            </View>

            {phoneSuggestions.length > 0 && (
              <View style={styles.suggestionsBox}>
                {phoneSuggestions.map((cust) => (
                  <TouchableOpacity
                    key={`ms-cust-${cust.id}`}
                    style={styles.suggestionRow}
                    onPress={() => {
                      setCustomerName(cust.name || '');
                      setCustomerPhone(cust.phone || '');
                      setPhoneSuggestions([]);
                    }}
                  >
                    <Text style={styles.suggestionText}>
                      {cust.name} · {cust.phone}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <Text style={styles.fieldLabel}>Customer Name</Text>
            <TextInput
              style={styles.textInput}
              value={customerName}
              onChangeText={setCustomerName}
              placeholder="Customer name (optional)"
              placeholderTextColor={colors.textMuted}
            />

            <Text style={styles.fieldLabel}>Payment Mode</Text>
            <View style={styles.modesRow}>
              {PAYMENT_MODES.map((m) => {
                const active = paymentMode === m;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[styles.modeBtn, active && styles.modeBtnActive]}
                    onPress={() => setPaymentMode(m)}
                  >
                    <Text style={[styles.modeText, active && styles.modeTextActive]}>{m}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.waRow}
              onPress={() => setShareWhatsApp((v) => !v)}
              activeOpacity={0.75}
            >
              <Feather
                name={shareWhatsApp ? 'check-square' : 'square'}
                size={18}
                color={shareWhatsApp ? colors.inStock : colors.textMuted}
              />
              <FontAwesome5 name="whatsapp" size={14} color={colors.inStock} style={{ marginLeft: 8 }} />
              <Text style={styles.waText}>Send combined receipt on WhatsApp</Text>
            </TouchableOpacity>

            <View style={styles.totalBar}>
              <View>
                <Text style={styles.totalLabel}>Net Bill Total</Text>
                {parsedDiscount > 0 && (
                  <Text style={styles.discountSub}>Includes {formatINR(parsedDiscount)} discount</Text>
                )}
              </View>
              <Text style={styles.totalValue}>{formatINR(netTotal)}</Text>
            </View>

            <TouchableOpacity
              style={[styles.checkoutBtn, (loading || cart.length === 0) && { opacity: 0.6 }]}
              onPress={handleConfirmBill}
              disabled={loading || cart.length === 0}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color={colors.textInverse} size="small" />
              ) : (
                <Text style={styles.checkoutBtnText}>Complete Bill ({formatINR(netTotal)})</Text>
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
    maxHeight: '92%',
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
  closeBtn: { padding: 4 },
  body: { padding: 16 },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.textPrimary },
  pickerBox: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    marginBottom: 14,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pickName: { fontSize: 13.5, fontWeight: '700', color: colors.textPrimary },
  pickMeta: { fontSize: 11, color: colors.textSecondary },
  pickPrice: { fontSize: 13, fontWeight: '800', color: colors.primary },
  emptySearchText: { padding: 14, textAlign: 'center', color: colors.textMuted, fontSize: 12 },
  cartBox: { marginBottom: 14 },
  cartLine: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: 10,
    marginBottom: 8,
  },
  cartLineTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  cartItemName: { flex: 1, fontSize: 13.5, fontWeight: '800', color: colors.textPrimary, marginRight: 8 },
  cartControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  qtyStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.sm,
  },
  stepBtn: { paddingHorizontal: 10, paddingVertical: 5 },
  stepText: { fontSize: 15, fontWeight: '800', color: colors.primary },
  qtyVal: { fontSize: 13, fontWeight: '800', color: colors.textPrimary, paddingHorizontal: 6 },
  priceInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 8,
    height: 32,
    minWidth: 84,
  },
  currency: { fontSize: 12, fontWeight: '700', color: colors.textMuted, marginRight: 3 },
  priceInput: { fontSize: 13, fontWeight: '700', color: colors.textPrimary, minWidth: 50 },
  lineTotal: { fontSize: 13.5, fontWeight: '800', color: colors.primary },
  rowFields: { flexDirection: 'row' },
  fieldLabel: { fontSize: 11.5, fontWeight: '700', color: colors.textSecondary, marginBottom: 5 },
  textInput: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    height: 42,
    fontSize: 13.5,
    color: colors.textPrimary,
    marginBottom: 10,
  },
  suggestionsBox: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.md,
    marginBottom: 10,
  },
  suggestionRow: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  suggestionText: { fontSize: 12.5, fontWeight: '700', color: colors.primary },
  modesRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  modeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
  },
  modeBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  modeTextActive: { color: colors.textInverse },
  waRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  waText: { marginLeft: 8, fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  totalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 12,
  },
  totalLabel: { fontSize: 13, fontWeight: '800', color: colors.primary },
  discountSub: { fontSize: 11, color: colors.inStock, marginTop: 2 },
  totalValue: { fontSize: 18, fontWeight: '900', color: colors.primary },
  checkoutBtn: {
    backgroundColor: colors.inStock,
    borderRadius: borderRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    ...shadows.card,
  },
  checkoutBtnText: { color: colors.textInverse, fontSize: 14.5, fontWeight: '800' },
});
