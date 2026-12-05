// constants/theme.js

export const colors = {
  // Brand / Monochromatic Brushed Metal
  primary: '#E2E8F0',       // Brushed Silver (primary CTAs, active highlights)
  primaryLight: '#F8FAFC',
  primaryDark: '#CBD5E1',
  primaryTint: 'rgba(226, 232, 240, 0.12)', // Translucent highlight for selected cards & pills
  accent: '#94A3B8',        // Steel Slate accent
  teqperts: '#CBD5E1',
  teqpertsLight: 'rgba(226, 232, 240, 0.10)',

  // Surfaces & Backgrounds
  background: '#141821',    // Obsidian Canvas (matches app.json & KeyAccessScreen)
  surface: '#1B202B',       // Elevated Card / Header / Tab Bar
  surfaceElevated: '#232938', // Inputs, pills, secondary buttons
  surfaceSubtle: '#0F131A', // Recessed wells, summary strips
  border: 'rgba(226, 232, 240, 0.12)',
  borderStrong: 'rgba(226, 232, 240, 0.22)',
  borderFocus: '#E2E8F0',

  // Typography
  textPrimary: '#F8FAFC',   // Crisp Silver-White
  textSecondary: '#94A3B8', // Slate 400
  textMuted: '#64748B',     // Slate 500
  textInverse: '#0F131A',   // Dark text on primary silver buttons

  // Dark-mode Status Health (muted translucent pills)
  inStock: '#34D399',       // Emerald 400
  inStockBg: 'rgba(16, 185, 129, 0.14)',
  lowStock: '#FBBF24',      // Amber 400
  lowStockBg: 'rgba(245, 158, 11, 0.14)',
  outOfStock: '#F87171',    // Red 400
  outOfStockBg: 'rgba(239, 68, 68, 0.14)',
};

export const shadows = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 3,
  },
  floating: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 6,
  },
  header: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
};

export const borderRadius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
};

export const layout = {
  screenPaddingH: 16,
  cardGap: 10,
  cardPadding: 14,
  searchBarHeight: 46,
};

export default {
  colors,
  shadows,
  borderRadius,
  layout,
};
