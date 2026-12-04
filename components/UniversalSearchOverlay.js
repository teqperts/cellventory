import { Feather } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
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

import { borderRadius, colors, layout, shadows } from '../constants/theme';
import { SEARCH_SCOPES } from '../utils/universalSearch';
import UniversalSearchResults from './UniversalSearchResults';

const QUICK_PROMPTS = [
  { label: 'Open Repairs', query: 'open repairs', icon: 'tool' },
  { label: 'Open Enquiries', query: 'open enquiries', icon: 'help-circle' },
  { label: 'Ready for Pickup', query: 'ready', icon: 'check-circle' },
  { label: 'Overdue', query: 'overdue', icon: 'clock' },
  { label: 'Low Stock', query: 'low stock', icon: 'alert-triangle' },
  { label: 'Out of Stock', query: 'out of stock', icon: 'x-octagon' },
];

const PREFIX_HELPERS = [
  { label: '#Token', prefix: '#' },
  { label: 'imei:', prefix: 'imei:' },
  { label: 'phone:', prefix: 'phone:' },
  { label: 'job:', prefix: 'job:' },
];

export default function UniversalSearchOverlay({
  visible,
  query,
  scope,
  counts = {},
  results = [],
  loading = false,
  recentSearches = [],
  onOpen,
  onClose,
  onChangeQuery,
  onChangeScope,
  onScanPress,
  onSelectResult,
  onSelectRecentOrPrompt,
  onClearRecent,
  onCall,
  onWhatsApp,
  onCreateFromQuery,
  onSubmitSearch,
}) {
  const insets = useSafeAreaInsets();
  const inputRef = useRef(null);
  const popAnim = useRef(new Animated.Value(0)).current;
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const activeScopeMeta = SEARCH_SCOPES.find((s) => s.id === scope) || SEARCH_SCOPES[0];

  useEffect(() => {
    if (visible) {
      setDropdownOpen(false);
      popAnim.setValue(0);
      Animated.spring(popAnim, {
        toValue: 1,
        tension: 68,
        friction: 9,
        useNativeDriver: false,
      }).start();

      const focusTimer = setTimeout(() => {
        inputRef.current?.focus();
      }, 120);
      return () => clearTimeout(focusTimer);
    }
  }, [visible, popAnim]);

  const animatedScale = popAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1],
  });

  const animatedGlowOpacity = popAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.15, 0.45],
  });

  const hasQuery = String(query || '').trim().length > 0;

  return (
    <>
      {/* Idle Hero Search Bar on Home Screen */}
      <View style={styles.heroWrapper}>
        <View style={styles.heroBrandRow}>
          <View style={styles.engineBadge}>
            <Feather name="zap" size={11} color={colors.primary} style={{ marginRight: 5 }} />
            <Text style={styles.engineBadgeText}>UNIVERSAL SEARCH</Text>
          </View>
          <Text style={styles.heroScopeSummary} numberOfLines={1}>
            Repairs • Enquiries • Customers • Stock • Sales
          </Text>
        </View>

        <View style={styles.idleBar}>
          <TouchableOpacity
            style={styles.idleTouchArea}
            activeOpacity={0.85}
            onPress={onOpen}
            accessibilityRole="search"
            accessibilityLabel="Open universal search"
          >
            <Feather name="search" size={17} color={colors.primary} style={{ marginRight: 10 }} />
            <Text style={styles.idlePlaceholder} numberOfLines={1}>
              {hasQuery ? query : 'Search repairs, enquiries, IMEI, #token, sales...'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.scopePillIdle}
            onPress={onOpen}
            activeOpacity={0.8}
          >
            <Text style={styles.scopePillText}>{activeScopeMeta.label}</Text>
            <Feather name="chevron-down" size={13} color={colors.textSecondary} style={{ marginLeft: 3 }} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.scanBtn}
            onPress={onScanPress}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityLabel="Scan Barcode or IMEI"
          >
            <Feather name="camera" size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Glowing Pop-Out Universal Search Modal */}
      <Modal
        visible={visible}
        animationType="fade"
        transparent
        statusBarTranslucent
        onRequestClose={onClose}
      >
        <View
          style={[
            styles.modalBackdrop,
            { paddingTop: Math.max(insets.top + 8, Platform.OS === 'android' ? 32 : 16) },
          ]}
        >
          {/* Animated Glowing Pop-Out Search Container */}
          <Animated.View
            style={[
              styles.glowContainer,
              {
                transform: [{ scale: animatedScale }],
                shadowOpacity: animatedGlowOpacity,
              },
            ]}
          >
            <View style={styles.activeBar}>
              <TouchableOpacity
                onPress={onClose}
                style={styles.backBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Close search"
              >
                <Feather name="arrow-left" size={18} color={colors.primary} />
              </TouchableOpacity>

              <TextInput
                ref={inputRef}
                style={styles.activeInput}
                value={query}
                onChangeText={onChangeQuery}
                placeholder="Search anything across system..."
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                returnKeyType="search"
                onSubmitEditing={() => onSubmitSearch?.(query)}
              />

              {loading && (
                <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 6 }} />
              )}

              {hasQuery && (
                <TouchableOpacity
                  onPress={() => onChangeQuery('')}
                  style={styles.clearBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel="Clear search"
                >
                  <Feather name="x-circle" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              )}

              {/* Scope Dropdown Trigger */}
              <TouchableOpacity
                style={[styles.scopeDropdownBtn, dropdownOpen && styles.scopeDropdownBtnActive]}
                onPress={() => setDropdownOpen((prev) => !prev)}
                activeOpacity={0.8}
                accessibilityLabel="Select search scope"
              >
                <Feather name={activeScopeMeta.icon} size={12} color={colors.primary} style={{ marginRight: 5 }} />
                <Text style={styles.scopeDropdownText}>{activeScopeMeta.label}</Text>
                <Feather
                  name={dropdownOpen ? 'chevron-up' : 'chevron-down'}
                  size={13}
                  color={colors.textSecondary}
                  style={{ marginLeft: 3 }}
                />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.scanBtn}
                onPress={onScanPress}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                accessibilityLabel="Scan IMEI"
              >
                <Feather name="camera" size={16} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </Animated.View>

          {/* Scope Dropdown Menu */}
          {dropdownOpen && (
            <View style={styles.dropdownMenu}>
              {SEARCH_SCOPES.map((item) => {
                const isSelected = item.id === scope;
                const count = counts[item.id];
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.dropdownItem, isSelected && styles.dropdownItemActive]}
                    onPress={() => {
                      onChangeScope(item.id);
                      setDropdownOpen(false);
                    }}
                    activeOpacity={0.75}
                  >
                    <View style={styles.dropdownItemLeft}>
                      <Feather
                        name={item.icon}
                        size={15}
                        color={isSelected ? colors.primary : colors.textSecondary}
                        style={{ marginRight: 10 }}
                      />
                      <Text style={[styles.dropdownLabel, isSelected && styles.dropdownLabelActive]}>
                        {item.label}
                      </Text>
                    </View>
                    <View style={styles.dropdownRight}>
                      {hasQuery && typeof count === 'number' && (
                        <View style={[styles.dropdownCountBadge, isSelected && styles.dropdownCountBadgeActive]}>
                          <Text style={styles.dropdownCountText}>{count}</Text>
                        </View>
                      )}
                      {isSelected && <Feather name="check" size={15} color={colors.primary} style={{ marginLeft: 8 }} />}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Priority Status & Result Summary Strip */}
          {hasQuery && (
            <View style={styles.summaryStrip}>
              <Text style={styles.summaryCountText}>
                {results.length} result{results.length === 1 ? '' : 's'} in {activeScopeMeta.label}
              </Text>
              {scope === 'all' && results.length > 0 && (
                <Text style={styles.priorityHintText}>Open Repairs & Enquiries first</Text>
              )}
            </View>
          )}

          {/* Body: Discovery Prompts or Live Results */}
          {hasQuery ? (
            <UniversalSearchResults
              query={query}
              results={results}
              onSelectResult={onSelectResult}
              onCall={onCall}
              onWhatsApp={onWhatsApp}
              onCreateFromQuery={onCreateFromQuery}
            />
          ) : (
            <ScrollView
              contentContainerStyle={styles.discoveryContent}
              keyboardShouldPersistTaps="handled"
            >
              {recentSearches.length > 0 && (
                <View style={styles.discoverySection}>
                  <View style={styles.discoveryHeader}>
                    <Text style={styles.discoveryTitle}>RECENT SEARCHES</Text>
                    <TouchableOpacity onPress={onClearRecent}>
                      <Text style={styles.clearRecentText}>Clear</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.chipWrap}>
                    {recentSearches.map((item) => (
                      <TouchableOpacity
                        key={item}
                        style={styles.discoveryChip}
                        onPress={() => onSelectRecentOrPrompt(item)}
                        activeOpacity={0.75}
                      >
                        <Feather name="clock" size={12} color={colors.textSecondary} style={{ marginRight: 6 }} />
                        <Text style={styles.discoveryChipText}>{item}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              <View style={styles.discoverySection}>
                <Text style={styles.discoveryTitle}>QUICK POWER FILTERS</Text>
                <View style={styles.chipWrap}>
                  {QUICK_PROMPTS.map((prompt) => (
                    <TouchableOpacity
                      key={prompt.query}
                      style={styles.discoveryChip}
                      onPress={() => onSelectRecentOrPrompt(prompt.query)}
                      activeOpacity={0.75}
                    >
                      <Feather name={prompt.icon} size={12} color={colors.primary} style={{ marginRight: 6 }} />
                      <Text style={styles.discoveryChipText}>{prompt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.discoverySection}>
                <Text style={styles.discoveryTitle}>SMART PREFIXES</Text>
                <View style={styles.chipWrap}>
                  {PREFIX_HELPERS.map((helper) => (
                    <TouchableOpacity
                      key={helper.prefix}
                      style={styles.discoveryChip}
                      onPress={() => onChangeQuery(helper.prefix)}
                      activeOpacity={0.75}
                    >
                      <Text style={styles.discoveryChipText}>{helper.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.tipsCard}>
                <Text style={styles.tipsTitle}>Power Search Tips</Text>
                <Text style={styles.tipsLine}>• Type `#12` to jump directly to Repair Token #12</Text>
                <Text style={styles.tipsLine}>• Use `imei:`, `phone:`, `job:`, `enq:`, `sale:` to target a field</Text>
                <Text style={styles.tipsLine}>• Combine words in any order, e.g. `iphone 13 screen`</Text>
              </View>
            </ScrollView>
          )}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  heroWrapper: {
    backgroundColor: colors.surface,
    paddingHorizontal: layout.screenPaddingH,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  heroBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  engineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(226, 232, 240, 0.10)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  engineBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.6,
  },
  heroScopeSummary: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
    flexShrink: 1,
  },
  idleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingLeft: 12,
    paddingRight: 8,
    height: 50,
    ...shadows.card,
  },
  idleTouchArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
  },
  idlePlaceholder: {
    flex: 1,
    fontSize: 13.5,
    color: colors.textSecondary,
  },
  scopePillIdle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 6,
  },
  scopePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  scanBtn: {
    width: 34,
    height: 34,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 14, 21, 0.96)',
  },
  glowContainer: {
    marginHorizontal: layout.screenPaddingH,
    borderRadius: borderRadius.lg,
    shadowColor: '#E2E8F0',
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 16,
    elevation: 12,
  },
  activeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1.5,
    borderColor: colors.borderFocus,
    paddingHorizontal: 8,
    height: 54,
  },
  backBtn: {
    padding: 6,
    marginRight: 2,
  },
  activeInput: {
    flex: 1,
    fontSize: 14.5,
    color: colors.textPrimary,
    paddingVertical: 0,
    height: '100%',
  },
  clearBtn: {
    padding: 6,
  },
  scopeDropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginRight: 6,
  },
  scopeDropdownBtnActive: {
    borderColor: colors.borderFocus,
  },
  scopeDropdownText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  dropdownMenu: {
    marginHorizontal: layout.screenPaddingH,
    marginTop: 8,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
    ...shadows.floating,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dropdownItemActive: {
    backgroundColor: colors.surfaceElevated,
  },
  dropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dropdownLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  dropdownLabelActive: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  dropdownRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dropdownCountBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
  },
  dropdownCountBadgeActive: {
    backgroundColor: 'rgba(226, 232, 240, 0.16)',
  },
  dropdownCountText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: layout.screenPaddingH,
    paddingTop: 12,
    paddingBottom: 4,
  },
  summaryCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  priorityHintText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.lowStock,
  },
  discoveryContent: {
    paddingHorizontal: layout.screenPaddingH,
    paddingTop: 18,
    paddingBottom: 40,
  },
  discoverySection: {
    marginBottom: 20,
  },
  discoveryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  discoveryTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.7,
    marginBottom: 10,
  },
  clearRecentText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 10,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  discoveryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  discoveryChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  tipsCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  tipsTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 8,
  },
  tipsLine: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 20,
  },
});
