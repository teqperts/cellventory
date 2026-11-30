import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import { borderRadius, colors, shadows } from '../constants/theme';

/**
 * Dark-themed dropdown selector modal that replaces native Picker
 * to ensure consistent item visibility across light and dark OS themes.
 */
export default function FormPicker({
  selectedValue,
  onValueChange,
  options = [],
  placeholder = 'Select',
}) {
  const [visible, setVisible] = useState(false);

  const normalizedOptions = options.map((opt) =>
    typeof opt === 'object' && opt !== null
      ? { label: String(opt.label ?? opt.value ?? ''), value: opt.value }
      : { label: String(opt), value: opt }
  );

  const selectedOption = normalizedOptions.find((opt) => opt.value === selectedValue);
  const displayLabel = selectedOption ? selectedOption.label : selectedValue || placeholder;
  const hasValue = Boolean(selectedValue);

  const handleSelect = (value) => {
    setVisible(false);
    if (onValueChange) {
      onValueChange(value);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={styles.wrapper}
        onPress={() => setVisible(true)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={placeholder}
      >
        <Text
          style={[styles.valueText, !hasValue && styles.placeholderText]}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {displayLabel}
        </Text>
        <Feather name="chevron-down" size={18} color={colors.textSecondary} />
      </TouchableOpacity>

      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={() => setVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setVisible(false)}>
          <View style={styles.overlay}>
            <TouchableWithoutFeedback>
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle} numberOfLines={1}>
                    {placeholder}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setVisible(false)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Close dropdown"
                  >
                    <Feather name="x" size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.optionsList} showsVerticalScrollIndicator={false}>
                  {normalizedOptions.length === 0 ? (
                    <Text style={styles.emptyText}>No options available</Text>
                  ) : (
                    normalizedOptions.map((opt) => {
                      const isSelected = opt.value === selectedValue;
                      return (
                        <TouchableOpacity
                          key={String(opt.value)}
                          style={[styles.optionRow, isSelected && styles.optionRowActive]}
                          onPress={() => handleSelect(opt.value)}
                          activeOpacity={0.75}
                        >
                          <Text
                            style={[styles.optionText, isSelected && styles.optionTextActive]}
                          >
                            {opt.label}
                          </Text>
                          {isSelected && (
                            <Feather name="check" size={16} color={colors.primary} />
                          )}
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 50,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  valueText: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    marginRight: 8,
  },
  placeholderText: {
    color: colors.textMuted,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 16,
    ...shadows.floating,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginRight: 12,
  },
  optionsList: {
    maxHeight: 340,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: borderRadius.sm,
    marginBottom: 4,
  },
  optionRowActive: {
    backgroundColor: colors.surfaceElevated,
  },
  optionText: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    marginRight: 8,
  },
  optionTextActive: {
    fontWeight: '700',
    color: colors.primary,
  },
  emptyText: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 16,
  },
});
