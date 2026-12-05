import { evaluateFieldMatches, parseSearchQuery } from './universalSearch';

export function getItemLowStockThreshold(item) {
  const parsed = Number(item?.min_stock);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.floor(parsed);
  }
  return 10;
}

function getInventorySearchFields(item) {
  return [
    { label: 'Item Name', key: 'name', value: item.name, isPrimary: true },
    { label: 'Brand', key: 'brand', value: item.brand },
    { label: 'Model', key: 'model', value: item.model, isPrimary: true },
    { label: 'Category', key: 'category', value: item.category },
    { label: 'Part Type', key: 'part_type', value: item.part_type },
    { label: 'IMEI', key: 'imei', value: item.imei, isDigitField: true },
    { label: 'Notes', key: 'notes', value: item.notes },
  ];
}

function compareBySort(a, b, sortBy) {
  if (sortBy === 'stock_asc') return a.quantity - b.quantity;
  if (sortBy === 'stock_desc') return b.quantity - a.quantity;
  if (sortBy === 'price_desc') return (b.selling_price || 0) - (a.selling_price || 0);
  if (sortBy === 'price_asc') return (a.selling_price || 0) - (b.selling_price || 0);
  if (sortBy === 'name_asc') return (a.name || '').localeCompare(b.name || '');
  return (b.id || 0) - (a.id || 0);
}

/**
 * Filters and sorts inventory items with smart multi-token, IMEI digit-normalized,
 * prefix (imei:), and stock-intent (low stock, out of stock) matching.
 */
export function filterAndSortInventory(
  items = [],
  { search = '', category = 'All', brand = 'All', sortBy = 'newest' } = {}
) {
  const parsed = parseSearchQuery(search);
  const hasSearch = parsed.raw.length > 0;
  const normalizedBrandFilter = String(brand || 'All').trim().toLowerCase();

  const matchedEntries = [];

  for (const item of items) {
    const threshold = getItemLowStockThreshold(item);
    if (category === 'Low Stock' && (item.quantity <= 0 || item.quantity >= threshold)) {
      continue;
    }
    if (category === 'Out of Stock' && item.quantity > 0) {
      continue;
    }
    if (
      !['All', 'Low Stock', 'Out of Stock'].includes(category) &&
      item.category !== category
    ) {
      continue;
    }

    if (
      normalizedBrandFilter !== 'all' &&
      (item.brand || '').trim().toLowerCase() !== normalizedBrandFilter
    ) {
      continue;
    }

    if (!hasSearch) {
      matchedEntries.push({ item, matchScore: 0 });
      continue;
    }

    let evalResult = evaluateFieldMatches(item, getInventorySearchFields(item), parsed);

    if (!evalResult.matched && parsed.statusIntent) {
      if (parsed.statusIntent === 'low_stock' && item.quantity > 0 && item.quantity < threshold) {
        evalResult = { matched: true, matchScore: 75, matchReason: 'Low Stock' };
      } else if (parsed.statusIntent === 'out_of_stock' && Number(item.quantity) === 0) {
        evalResult = { matched: true, matchScore: 75, matchReason: 'Out of Stock' };
      }
    }

    if (!evalResult.matched) continue;

    matchedEntries.push({
      item: {
        ...item,
        _matchReason: evalResult.matchReason || null,
      },
      matchScore: evalResult.matchScore,
    });
  }

  matchedEntries.sort((a, b) => {
    if (hasSearch && b.matchScore !== a.matchScore) {
      return b.matchScore - a.matchScore;
    }
    return compareBySort(a.item, b.item, sortBy);
  });

  return matchedEntries.map((entry) => entry.item);
}
