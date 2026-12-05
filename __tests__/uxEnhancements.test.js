// __tests__/uxEnhancements.test.js

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Linking: { openURL: jest.fn().mockResolvedValue(true) },
  Platform: { OS: 'android' },
  Dimensions: { get: jest.fn().mockReturnValue({ width: 375, height: 812 }) },
  StyleSheet: { create: (s) => s },
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  ScrollView: 'ScrollView',
  Modal: 'Modal',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  ActivityIndicator: 'ActivityIndicator',
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }),
}));

jest.mock('../config/firebase', () => ({
  auth: { currentUser: null },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

jest.mock('expo-camera', () => ({
  CameraView: 'CameraView',
  useCameraPermissions: () => [{ granted: true }, jest.fn()],
}));

jest.mock('@expo/vector-icons', () => ({
  Feather: 'Feather',
  FontAwesome5: 'FontAwesome5',
  Ionicons: 'Ionicons',
}));

jest.mock('@react-native-picker/picker', () => ({
  Picker: 'Picker',
}));

import { appendIssuePreset } from '../components/CustomerModal';
import { computeItemMargin, validateItemQuantity } from '../components/ItemModal';
import { validateQuickSaleCustomer } from '../components/QuickSaleModal';

describe('UX Enhancements Helpers', () => {
  describe('appendIssuePreset (CustomerModal)', () => {
    it('sets preset when issue is empty', () => {
      expect(appendIssuePreset('', 'Battery')).toBe('Battery');
      expect(appendIssuePreset('   ', 'Screen / Display')).toBe('Screen / Display');
    });

    it('appends new preset separated by comma', () => {
      expect(appendIssuePreset('Screen / Display', 'Battery')).toBe('Screen / Display, Battery');
    });

    it('does not duplicate an already-selected preset (case-insensitive)', () => {
      expect(appendIssuePreset('Screen / Display, battery', 'Battery')).toBe(
        'Screen / Display, battery'
      );
    });
  });

  describe('computeItemMargin & validateItemQuantity (ItemModal)', () => {
    it('computes profit and margin percentage when both prices are provided', () => {
      const margin = computeItemMargin('1500', '2000');
      expect(margin).toEqual({
        profit: 500,
        marginPct: 25,
        isLoss: false,
      });
    });

    it('flags loss when selling price is below cost price', () => {
      const margin = computeItemMargin('2000', '1600');
      expect(margin).toEqual({
        profit: -400,
        marginPct: -25,
        isLoss: true,
      });
    });

    it('returns null when either price is blank', () => {
      expect(computeItemMargin('', '2000')).toBeNull();
      expect(computeItemMargin('1500', '')).toBeNull();
    });

    it('allows 0 and positive quantities, and rejects blank/negative/non-numeric', () => {
      expect(validateItemQuantity('0')).toEqual({ valid: true, qty: 0 });
      expect(validateItemQuantity('12')).toEqual({ valid: true, qty: 12 });
      expect(validateItemQuantity('').valid).toBe(false);
      expect(validateItemQuantity('-1').valid).toBe(false);
      expect(validateItemQuantity('abc').valid).toBe(false);
    });
  });

  describe('validateQuickSaleCustomer (QuickSaleModal)', () => {
    it('allows anonymous customer for Cash and UPI sales', () => {
      expect(validateQuickSaleCustomer('Cash', '', '').valid).toBe(true);
      expect(validateQuickSaleCustomer('UPI', '', '').valid).toBe(true);
    });

    it('requires customer name or 6+ digit phone for Khata sales', () => {
      expect(validateQuickSaleCustomer('Khata', '', '').valid).toBe(false);
      expect(validateQuickSaleCustomer('Khata', '  ', '123').valid).toBe(false);
      expect(validateQuickSaleCustomer('Khata', 'Amit', '').valid).toBe(true);
      expect(validateQuickSaleCustomer('Khata', '', '9876543210').valid).toBe(true);
    });
  });
});
