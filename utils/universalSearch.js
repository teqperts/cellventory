import AsyncStorage from '@react-native-async-storage/async-storage';

const RECENT_SEARCHES_KEY = 'cellventory_universal_recent_searches_v1';
const MAX_RECENT_SEARCHES = 8;

export const SEARCH_SCOPES = [
  { id: 'all', label: 'All', icon: 'layers' },
  { id: 'repairs', label: 'Repairs', icon: 'tool' },
  { id: 'enquiries', label: 'Enquiries', icon: 'help-circle' },
  { id: 'customers', label: 'Customers', icon: 'users' },
  { id: 'items', label: 'Inventory', icon: 'package' },
  { id: 'devices', label: 'Devices', icon: 'smartphone' },
  { id: 'sales', label: 'Sales', icon: 'shopping-bag' },
];

const PREFIX_SCOPE_MAP = {
  job: 'repairs',
  jobs: 'repairs',
  repair: 'repairs',
  repairs: 'repairs',
  enq: 'enquiries',
  enquiry: 'enquiries',
  enquiries: 'enquiries',
  inquiry: 'enquiries',
  cust: 'customers',
  customer: 'customers',
  customers: 'customers',
  item: 'items',
  items: 'items',
  inv: 'items',
  inventory: 'items',
  stock: 'items',
  dev: 'devices',
  device: 'devices',
  devices: 'devices',
  sale: 'sales',
  sales: 'sales',
};

// Priority tiers ensure Open Repairs and Open Enquiries always surface first in All results.
const PRIORITY_TIER_WEIGHTS = {
  open_repair: 1000,
  open_enquiry: 900,
  customer: 600,
  item: 500,
  device: 400,
  sale: 300,
  closed_repair: 250,
  closed_enquiry: 200,
};

export function normalizeDigits(value) {
  if (!value) return '';
  return String(value).replace(/[^0-9]/g, '');
}

export function isRepairOpen(repair) {
  if (!repair) return false;
  const status = String(repair.status || '').trim().toLowerCase();
  return status !== 'delivered' && status !== 'cancelled' && status !== 'closed';
}

export function isEnquiryOpen(enquiry) {
  if (!enquiry) return false;
  const status = String(enquiry.status || 'Open').trim().toLowerCase();
  return status === 'open' && !enquiry.closed_at;
}

/**
 * Parse a user query into normalized tokens, digit strings, token IDs (#12),
 * and optional scope prefixes (e.g. "imei:123", "phone:98765", "job:screen").
 */
export function parseSearchQuery(rawQuery) {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) {
    return {
      raw: '',
      cleanText: '',
      tokens: [],
      digitsOnly: '',
      tokenId: null,
      inferredScope: null,
      fieldHint: null,
      statusIntent: null,
    };
  }

  let working = trimmed;
  let inferredScope = null;
  let fieldHint = null;
  let tokenId = null;

  // Check for #123 repair token syntax
  const hashMatch = working.match(/^#(\d+)$/);
  if (hashMatch) {
    tokenId = Number(hashMatch[1]);
  }

  // Check for prefix:value syntax (e.g. imei:1234, phone:9876, job:screen)
  const prefixMatch = working.match(/^([a-zA-Z]+):(.*)$/);
  if (prefixMatch) {
    const prefix = prefixMatch[1].toLowerCase();
    const rest = prefixMatch[2].trim();
    if (prefix === 'imei') {
      fieldHint = 'imei';
      working = rest;
    } else if (prefix === 'phone' || prefix === 'tel') {
      fieldHint = 'phone';
      working = rest;
    } else if (PREFIX_SCOPE_MAP[prefix]) {
      inferredScope = PREFIX_SCOPE_MAP[prefix];
      working = rest;
    }
  }

  const cleanText = working.toLowerCase();
  const tokens = cleanText
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const digitsOnly = normalizeDigits(working);

  // Detect smart status intents
  let statusIntent = null;
  if (/\blow\s*stock\b/.test(cleanText)) statusIntent = 'low_stock';
  else if (/\bout\s*of\s*stock\b/.test(cleanText)) statusIntent = 'out_of_stock';
  else if (/\bopen\s*(repair|repairs|job|jobs)\b/.test(cleanText)) statusIntent = 'open_repairs';
  else if (/\bopen\s*(enquir|inquir)/.test(cleanText)) statusIntent = 'open_enquiries';
  else if (/\bready\b/.test(cleanText)) statusIntent = 'ready_repairs';
  else if (/\boverdue\b/.test(cleanText)) statusIntent = 'overdue_repairs';

  return {
    raw: trimmed,
    cleanText,
    tokens,
    digitsOnly,
    tokenId,
    inferredScope,
    fieldHint,
    statusIntent,
  };
}

function getEntityPriorityTier(entityType, record) {
  if (entityType === 'repairs') {
    return isRepairOpen(record) ? 'open_repair' : 'closed_repair';
  }
  if (entityType === 'enquiries') {
    return isEnquiryOpen(record) ? 'open_enquiry' : 'closed_enquiry';
  }
  if (entityType === 'customers') return 'customer';
  if (entityType === 'items') return 'item';
  if (entityType === 'devices') return 'device';
  if (entityType === 'sales') return 'sale';
  return 'sale';
}

export function evaluateFieldMatches(record, fields, parsed) {
  const { cleanText, tokens, digitsOnly, tokenId, fieldHint } = parsed;
  let matchScore = 0;
  let matchReason = '';
  let matchedValue = '';

  if (tokenId !== null && Number(record.id) === tokenId) {
    return {
      matched: true,
      matchScore: 100,
      matchReason: `Token #${tokenId}`,
      matchedValue: `#${tokenId}`,
    };
  }

  const normalizedEntries = fields.map(({ label, key, value, isDigitField, isPrimary }) => ({
    label,
    key,
    raw: value == null ? '' : String(value),
    lower: value == null ? '' : String(value).toLowerCase(),
    digits: isDigitField && value != null ? normalizeDigits(value) : '',
    isDigitField: Boolean(isDigitField),
    isPrimary: Boolean(isPrimary),
  }));

  // 1. Digit-based exact or substring match (IMEI / Phone)
  if (digitsOnly.length >= 3) {
    for (const entry of normalizedEntries) {
      if (!entry.isDigitField || !entry.digits) continue;
      if (fieldHint && fieldHint !== entry.key && !(fieldHint === 'phone' && entry.key.includes('phone'))) {
        continue;
      }
      if (entry.digits === digitsOnly) {
        matchScore = Math.max(matchScore, 95);
        matchReason = `Exact ${entry.label}`;
        matchedValue = entry.raw;
      } else if (
        entry.digits.endsWith(digitsOnly) ||
        entry.digits.includes(digitsOnly) ||
        (entry.digits.length >= 10 && digitsOnly.endsWith(entry.digits))
      ) {
        const boost = entry.digits.startsWith(digitsOnly) ? 80 : 65;
        if (boost > matchScore) {
          matchScore = boost;
          matchReason = `${entry.label} Match`;
          matchedValue = entry.raw;
        }
      }
    }
  }

  // 2. Multi-token text match across all fields
  if (tokens.length > 0) {
    const combinedLower = normalizedEntries.map((e) => e.lower).join(' ');
    const allTokensMatch = tokens.every((tok) => combinedLower.includes(tok));

    if (allTokensMatch) {
      let bestFieldScore = 45;
      let bestLabel = '';
      let bestVal = '';

      for (const entry of normalizedEntries) {
        if (!entry.lower) continue;
        if (entry.isPrimary && entry.lower === cleanText) {
          bestFieldScore = 92;
          bestLabel = entry.label;
          bestVal = entry.raw;
          break;
        }
        if (entry.isPrimary && entry.lower.startsWith(cleanText)) {
          if (78 > bestFieldScore) {
            bestFieldScore = 78;
            bestLabel = entry.label;
            bestVal = entry.raw;
          }
        } else if (entry.lower.includes(cleanText)) {
          const s = entry.isPrimary ? 68 : 55;
          if (s > bestFieldScore) {
            bestFieldScore = s;
            bestLabel = entry.label;
            bestVal = entry.raw;
          }
        } else if (!bestLabel && tokens.some((tok) => entry.lower.includes(tok))) {
          bestLabel = entry.label;
          bestVal = entry.raw;
        }
      }

      if (bestFieldScore > matchScore) {
        matchScore = bestFieldScore;
        matchReason = bestLabel ? `Matched ${bestLabel}` : 'Keyword Match';
        matchedValue = bestVal;
      }
    }
  }

  return {
    matched: matchScore > 0,
    matchScore,
    matchReason,
    matchedValue,
  };
}

function getSearchableFields(entityType, record) {
  switch (entityType) {
    case 'repairs':
      return [
        { label: 'Customer', key: 'customer_name', value: record.customer_name || record.name, isPrimary: true },
        { label: 'Device', key: 'device_model', value: record.device_model, isPrimary: true },
        { label: 'Phone', key: 'phone', value: record.customer_phone || record.phone, isDigitField: true },
        { label: 'Alt Phone', key: 'alt_phone', value: record.alt_phone, isDigitField: true },
        { label: 'IMEI', key: 'imei', value: record.imei, isDigitField: true },
        { label: 'Issue', key: 'issue', value: record.issue },
        { label: 'Status', key: 'status', value: record.status },
        { label: 'Notes', key: 'notes', value: record.notes },
      ];
    case 'enquiries':
      return [
        { label: 'Customer', key: 'customer_name', value: record.customer_name, isPrimary: true },
        { label: 'Device', key: 'device_model', value: record.device_model, isPrimary: true },
        { label: 'Phone', key: 'phone', value: record.customer_phone, isDigitField: true },
        { label: 'Alt Phone', key: 'alt_phone', value: record.alt_phone, isDigitField: true },
        { label: 'IMEI', key: 'imei', value: record.imei, isDigitField: true },
        { label: 'Status', key: 'status', value: record.status },
        { label: 'Notes', key: 'notes', value: record.notes },
      ];
    case 'customers':
      return [
        { label: 'Name', key: 'name', value: record.name, isPrimary: true },
        { label: 'Phone', key: 'phone', value: record.phone, isDigitField: true },
        { label: 'Alt Phone', key: 'alt_phone', value: record.alt_phone, isDigitField: true },
        { label: 'Email', key: 'email', value: record.email },
        { label: 'Address', key: 'address', value: record.address },
        { label: 'Notes', key: 'notes', value: record.notes },
      ];
    case 'items':
      return [
        { label: 'Item Name', key: 'name', value: record.name, isPrimary: true },
        { label: 'Brand', key: 'brand', value: record.brand },
        { label: 'Model', key: 'model', value: record.model, isPrimary: true },
        { label: 'Category', key: 'category', value: record.category },
        { label: 'Part Type', key: 'part_type', value: record.part_type },
        { label: 'IMEI', key: 'imei', value: record.imei, isDigitField: true },
        { label: 'Notes', key: 'notes', value: record.notes },
      ];
    case 'devices':
      return [
        { label: 'Model', key: 'model', value: record.model, isPrimary: true },
        { label: 'Brand', key: 'brand', value: record.brand },
        { label: 'IMEI', key: 'imei', value: record.imei, isDigitField: true },
        { label: 'Serial', key: 'serial_number', value: record.serial_number },
        { label: 'Owner', key: 'customer_name', value: record.customer_name },
        { label: 'Phone', key: 'phone', value: record.customer_phone, isDigitField: true },
        { label: 'Notes', key: 'notes', value: record.notes },
      ];
    case 'sales':
      return [
        { label: 'Item', key: 'item_name', value: record.item_name, isPrimary: true },
        { label: 'Customer', key: 'customer_name', value: record.customer_name, isPrimary: true },
        { label: 'Phone', key: 'phone', value: record.customer_phone, isDigitField: true },
        { label: 'Category', key: 'category', value: record.category },
        { label: 'Payment', key: 'payment_mode', value: record.payment_mode },
        { label: 'Notes', key: 'notes', value: record.notes },
      ];
    default:
      return [];
  }
}

/**
 * Score, filter, and rank candidate records across all 6 domains.
 * Open Repairs and Open Enquiries are strictly prioritized first.
 */
export function scoreAndRankResults(candidatesByEntity, parsed) {
  const ranked = [];

  for (const [entityType, records] of Object.entries(candidatesByEntity || {})) {
    for (const record of records || []) {
      const fields = getSearchableFields(entityType, record);
      let evalResult = evaluateFieldMatches(record, fields, parsed);

      // Handle smart status-intent queries (e.g. "low stock", "open repairs")
      if (!evalResult.matched && parsed.statusIntent) {
        if (parsed.statusIntent === 'low_stock' && entityType === 'items' && record.quantity > 0 && record.quantity < 10) {
          evalResult = { matched: true, matchScore: 70, matchReason: 'Low Stock Alert', matchedValue: `${record.quantity} left` };
        } else if (parsed.statusIntent === 'out_of_stock' && entityType === 'items' && Number(record.quantity) === 0) {
          evalResult = { matched: true, matchScore: 70, matchReason: 'Out of Stock', matchedValue: '0 left' };
        } else if (parsed.statusIntent === 'open_repairs' && entityType === 'repairs' && isRepairOpen(record)) {
          evalResult = { matched: true, matchScore: 80, matchReason: 'Open Repair', matchedValue: record.status };
        } else if (parsed.statusIntent === 'open_enquiries' && entityType === 'enquiries' && isEnquiryOpen(record)) {
          evalResult = { matched: true, matchScore: 80, matchReason: 'Open Enquiry', matchedValue: 'Open' };
        } else if (
          parsed.statusIntent === 'ready_repairs' &&
          entityType === 'repairs' &&
          String(record.status || '').toLowerCase() === 'ready for delivery'
        ) {
          evalResult = { matched: true, matchScore: 85, matchReason: 'Ready for Pickup', matchedValue: record.status };
        } else if (
          parsed.statusIntent === 'overdue_repairs' &&
          entityType === 'repairs' &&
          isRepairOpen(record) &&
          Boolean(record.delivery_date) &&
          record.delivery_date < new Date().toISOString().slice(0, 10)
        ) {
          evalResult = { matched: true, matchScore: 85, matchReason: 'Overdue Repair', matchedValue: record.delivery_date };
        }
      }

      if (!evalResult.matched) continue;

      const tier = getEntityPriorityTier(entityType, record);
      const tierWeight = PRIORITY_TIER_WEIGHTS[tier] || 0;
      const totalScore = tierWeight + evalResult.matchScore;

      ranked.push({
        uid: `${entityType}-${record.id}`,
        entityType,
        priorityTier: tier,
        isPriorityOpen: tier === 'open_repair' || tier === 'open_enquiry',
        score: totalScore,
        matchScore: evalResult.matchScore,
        matchReason: evalResult.matchReason,
        matchedValue: evalResult.matchedValue,
        data: record,
      });
    }
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.data?.id || 0) - (a.data?.id || 0);
  });

  return ranked;
}

export async function getRecentSearches() {
  try {
    const raw = await AsyncStorage.getItem(RECENT_SEARCHES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

export async function saveRecentSearch(query) {
  const clean = String(query || '').trim();
  if (clean.length < 2) return [];
  try {
    const existing = await getRecentSearches();
    const deduped = [clean, ...existing.filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(
      0,
      MAX_RECENT_SEARCHES
    );
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(deduped));
    return deduped;
  } catch (err) {
    return [];
  }
}

export async function clearRecentSearches() {
  try {
    await AsyncStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch (err) {
    // ignore storage errors
  }
  return [];
}
