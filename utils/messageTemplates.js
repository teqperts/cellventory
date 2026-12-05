// utils/messageTemplates.js
import AsyncStorage from '@react-native-async-storage/async-storage';

const TEMPLATES_KEY = '@cellventory_wa_templates';

export const DEFAULT_TEMPLATES = {
  ready:
    'Hello {customer}, your {device} is ready for pickup at {shop}! Please visit our shop to collect it.',
  khataReminder:
    'Hello {customer}, friendly payment reminder from {shop}. Your pending Khata balance is {amount}. Thank you!',
  overdue:
    'Hello {customer}, this is {shop} updating you regarding your {device}. Our technician is working on it and will notify you as soon as it is ready.',
};

export async function getMessageTemplates() {
  try {
    const raw = await AsyncStorage.getItem(TEMPLATES_KEY);
    if (!raw) return { ...DEFAULT_TEMPLATES };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_TEMPLATES, ...(parsed || {}) };
  } catch {
    return { ...DEFAULT_TEMPLATES };
  }
}

export async function saveMessageTemplates(templates) {
  const merged = { ...DEFAULT_TEMPLATES, ...(templates || {}) };
  await AsyncStorage.setItem(TEMPLATES_KEY, JSON.stringify(merged));
  return merged;
}

export function renderMessageTemplate(template, vars = {}) {
  let output = String(template || '');
  for (const [key, val] of Object.entries(vars || {})) {
    output = output.split(`{${key}}`).join(String(val ?? ''));
  }
  return output;
}
