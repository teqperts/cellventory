// components/RepairPartsModal.js
import { Feather } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { borderRadius, colors, shadows } from '../constants/theme';
import { addRepairPart, getAllItems } from '../database/Helper';
import { formatINR } from '../utils/customers';

export default function RepairPartsModal({
  visible,
  repair = null,
  onClose,
  onSuccess,
}) {
  const insets = useSafeAreaInsets();
  const bottomSafePad = Math.max((insets?.bottom || 0) + 12, Platform.OS === 'android' ? 56 : 24);

  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [addToEstimate, setAddToEstimate] = useState(true);
  const [loadingList, setLoadingList] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setSelectedItem(null);
    setQty('1');
    setUnitPrice('');
    setAddToEstimate(true);
    setLoadingList(true);
    getAllItems()
      .then((all) => {
        const available = (all || []).filter((i) => Number(i.quantity) > 0);
        available.sort((a, b) => {
          const aPart = a.category === 'Spare Part' ? 0 : 1;
          const bPart = b.category === 'Spare Part' ? 0 : 1;
          return aPart - bPart || b.id - a.id;
        });
        setItems(available);
      })
      .catch(() => setItems([]))
      .finally(() => setLoadingList(false));
  }, [visible]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      [item.name, item.brand, item.model, item.part_type, item.category]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [items, search]);

  const handleSelectItem = (item) => {
    setSelectedItem(item);
    setQty('1');
    setUnitPrice(item.selling_price != null ? String(item.selling_price) : '0');
  };

  const handleSave = async () => {
    if (!repair?.id || !selectedItem) return;
    const parsedQty = parseInt(qty, 10) || 1;
    if (parsedQty <= 0 || parsedQty > Number(selectedItem.quantity)) {
      Alert.alert('Invalid Quantity', `Only ${selectedItem.quantity} unit(s) available.`);
      return;
    }

    setSaving(true);
    try {
      await addRepairPart({
        repair_id: repair.id,
        item_id: selectedItem.id,
        quantity: parsedQty,
        unit_price: unitPrice,
        addToEstimate,
      });
      onSuccess?.();
      onClose?.();
    } catch (err) {
      Alert.alert('Error', err?.message || 'Unable to attach part to repair.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: bottomSafePad }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Attach Spare Part</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {repair?.device_model || 'Repair Job'} · Deducts from inventory
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {!selectedItem ? (
            <View style={styles.body}>
              <View style={styles.searchWrap}>
                <Feather name="search" size={16} color={colors.textMuted} style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.searchInput}
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search part name, model, brand..."
                  placeholderTextColor={colors.textMuted}
                />
              </View>

              {loadingList ? (
                <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 28 }} />
              ) : (
                <FlatList
                  data={filteredItems}
                  keyExtractor={(item) => `part-pick-${item.id}`}
                  style={{ maxHeight: 360 }}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <Text style={styles.emptyText}>No in-stock items match your search.</Text>
                  }
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={styles.itemRow}
                      onPress={() => handleSelectItem(item)}
                      activeOpacity={0.75}
                    >
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={styles.itemName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={styles.itemMeta} numberOfLines={1}>
                          {[item.category, item.brand, item.model].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.itemPrice}>{formatINR(item.selling_price || 0)}</Text>
                        <Text style={styles.itemStock}>{item.quantity} in stock</Text>
                      </View>
                    </TouchableOpacity>
                  )}
                />
              )}
            </View>
          ) : (
            <View style={styles.body}>
              <View style={styles.selectedCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.selectedTitle}>{selectedItem.name}</Text>
                  <Text style={styles.itemMeta}>Available: {selectedItem.quantity} unit(s)</Text>
                </View>
                <TouchableOpacity onPress={() => setSelectedItem(null)}>
                  <Text style={styles.changeLink}>Change</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.rowFields}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.label}>Quantity</Text>
                  <TextInput
                    style={styles.input}
                    value={qty}
                    onChangeText={(v) => setQty(v.replace(/[^0-9]/g, ''))}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Customer Price (₹)</Text>
                  <TextInput
                    style={styles.input}
                    value={unitPrice}
                    onChangeText={setUnitPrice}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <TouchableOpacity
                style={styles.toggleRow}
                onPress={() => setAddToEstimate((v) => !v)}
                activeOpacity={0.75}
              >
                <Feather
                  name={addToEstimate ? 'check-square' : 'square'}
                  size={18}
                  color={addToEstimate ? colors.primary : colors.textMuted}
                />
                <Text style={styles.toggleText}>
                  Add part price to repair estimated cost
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.confirmBtn, saving && { opacity: 0.7 }]}
                onPress={handleSave}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color={colors.textInverse} size="small" />
                ) : (
                  <Text style={styles.confirmBtnText}>Use Part & Deduct Stock</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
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
    padding: 16,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  itemMeta: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  itemPrice: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.primary,
  },
  itemStock: {
    fontSize: 11,
    color: colors.inStock,
    fontWeight: '600',
  },
  emptyText: {
    textAlign: 'center',
    color: colors.textMuted,
    paddingVertical: 24,
    fontSize: 13,
  },
  selectedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 14,
  },
  selectedTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  changeLink: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  rowFields: {
    flexDirection: 'row',
    marginBottom: 12,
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
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    marginBottom: 12,
  },
  toggleText: {
    marginLeft: 8,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  confirmBtn: {
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.card,
  },
  confirmBtnText: {
    color: colors.textInverse,
    fontSize: 14,
    fontWeight: '800',
  },
});
