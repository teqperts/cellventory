// components/MessageTemplatesModal.js
import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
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
import {
  DEFAULT_TEMPLATES,
  getMessageTemplates,
  saveMessageTemplates,
} from '../utils/messageTemplates';

export default function MessageTemplatesModal({ visible, onClose }) {
  const insets = useSafeAreaInsets();
  const bottomSafePad = Math.max((insets?.bottom || 0) + 12, Platform.OS === 'android' ? 56 : 24);
  const [templates, setTemplates] = useState(DEFAULT_TEMPLATES);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      getMessageTemplates().then(setTemplates).catch(() => {});
    }
  }, [visible]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveMessageTemplates(templates);
      Alert.alert('Saved', 'WhatsApp message templates updated.');
      onClose?.();
    } catch {
      Alert.alert('Error', 'Could not save message templates.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setTemplates({ ...DEFAULT_TEMPLATES });
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: bottomSafePad }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>WhatsApp Templates</Text>
              <Text style={styles.subtitle}>
                Placeholders: {'{customer}'}, {'{device}'}, {'{shop}'}, {'{amount}'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Feather name="x" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Repair Ready Message</Text>
            <TextInput
              style={styles.input}
              multiline
              value={templates.ready}
              onChangeText={(v) => setTemplates((p) => ({ ...p, ready: v }))}
            />

            <Text style={styles.label}>Khata Payment Reminder</Text>
            <TextInput
              style={styles.input}
              multiline
              value={templates.khataReminder}
              onChangeText={(v) => setTemplates((p) => ({ ...p, khataReminder: v }))}
            />

            <Text style={styles.label}>Overdue Repair Update</Text>
            <TextInput
              style={styles.input}
              multiline
              value={templates.overdue}
              onChangeText={(v) => setTemplates((p) => ({ ...p, overdue: v }))}
            />

            <View style={styles.actionsRow}>
              <TouchableOpacity style={styles.resetBtn} onPress={handleReset}>
                <Text style={styles.resetBtnText}>Reset Defaults</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
                onPress={handleSave}
                disabled={saving}
              >
                <Text style={styles.saveBtnText}>Save Templates</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end' },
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
  title: { fontSize: 17, fontWeight: '800', color: colors.primary },
  subtitle: { fontSize: 11.5, color: colors.textSecondary, marginTop: 2 },
  closeBtn: { padding: 4 },
  body: { padding: 18 },
  label: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 },
  input: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: 12,
    minHeight: 74,
    textAlignVertical: 'top',
    fontSize: 13,
    color: colors.textPrimary,
    marginBottom: 14,
  },
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 4, marginBottom: 12 },
  resetBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  resetBtnText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  saveBtn: {
    flex: 2,
    paddingVertical: 13,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  saveBtnText: { fontSize: 13.5, fontWeight: '800', color: colors.textInverse },
});
