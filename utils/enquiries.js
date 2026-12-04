import { evaluateFieldMatches, parseSearchQuery } from './universalSearch';

export function isUnconvertedEnquiry(record) {
  if (!record) return false;

  const status = String(record.status || '').toLowerCase();
  if (status === 'converted' || status === 'closed') return false;
  if (record.closed_at) return false;
  if (Number(record.converted_repair_id) > 0) return false;

  return true;
}

export function partitionCustomerRecords(records = []) {
  return records.reduce(
    (result, record) => {
      result[isUnconvertedEnquiry(record) ? 'enquiries' : 'customers'].push(record);
      return result;
    },
    { customers: [], enquiries: [] }
  );
}

const DEFAULT_WALKIN_NAMES = new Set([
  'walk-in customer',
  'walk-in enquiry',
  'walk-in',
]);

/**
 * Returns true if the given customer name is a default walk-in placeholder.
 */
export function isDefaultWalkInName(name) {
  return DEFAULT_WALKIN_NAMES.has(String(name || '').trim().toLowerCase());
}

/**
 * Clears default walk-in placeholder names to an empty string, preserving real names.
 */
export function normalizeIdentifiedCustomerName(name) {
  const trimmed = String(name || '').trim();
  return isDefaultWalkInName(trimmed) ? '' : trimmed;
}

/**
 * Extracts normalized form prefill values from an enquiry or customer record
 * for converting an enquiry into a Repair or Purchase.
 */
export function extractEnquiryPrefill(record) {
  if (!record) {
    return {
      name: '',
      phone: '',
      altPhone: '',
      imei: '',
      deviceModel: '',
      issue: '',
      estimatedCost: '',
      advancePaid: '',
      deliveryDate: '',
    };
  }

  const rawDev = record.device_model ?? record.displayDevice ?? '';
  const deviceModel = rawDev && rawDev !== 'Device Inquiry' && rawDev !== 'Device' ? rawDev : '';
  const issue = record.notes ?? record.issue ?? record.displayIssue ?? '';
  const estimatedCost =
    record.estimated_cost && Number(record.estimated_cost) > 0
      ? String(record.estimated_cost)
      : record.totalEstimated && Number(record.totalEstimated) > 0
      ? String(record.totalEstimated)
      : '';
  const advancePaid =
    record.advance_paid && Number(record.advance_paid) > 0
      ? String(record.advance_paid)
      : record.totalAdvance && Number(record.totalAdvance) > 0
      ? String(record.totalAdvance)
      : '';

  return {
    name: normalizeIdentifiedCustomerName(record.customer_name || record.name),
    phone: record.customer_phone || record.phone || '',
    altPhone: record.alt_phone || '',
    imei: record.imei || record.displayImei || '',
    deviceModel,
    issue,
    estimatedCost,
    advancePaid,
    deliveryDate: record.delivery_date ?? record.displayDueDate ?? '',
  };
}

function getEnquirySearchFields(enquiry) {
  return [
    { label: 'Customer', key: 'customer_name', value: enquiry.customer_name || enquiry.name, isPrimary: true },
    { label: 'Device', key: 'device_model', value: enquiry.device_model, isPrimary: true },
    { label: 'Phone', key: 'phone', value: enquiry.customer_phone || enquiry.phone, isDigitField: true },
    { label: 'Alt Phone', key: 'alt_phone', value: enquiry.alt_phone, isDigitField: true },
    { label: 'IMEI', key: 'imei', value: enquiry.imei, isDigitField: true },
    { label: 'Status', key: 'status', value: enquiry.status },
    { label: 'Notes', key: 'notes', value: enquiry.notes },
  ];
}

/**
 * Filters and ranks enquiries with multi-token, #id, prefix (phone:/imei:),
 * and digit-normalized matching.
 */
export function filterEnquiries(enquiries = [], { search = '' } = {}) {
  const parsed = parseSearchQuery(search);
  if (!parsed.raw) return enquiries;

  const matched = [];
  enquiries.forEach((enquiry, index) => {
    const evalResult = evaluateFieldMatches(enquiry, getEnquirySearchFields(enquiry), parsed);
    if (!evalResult.matched) return;
    matched.push({
      enquiry: {
        ...enquiry,
        _matchReason: evalResult.matchReason || null,
      },
      matchScore: evalResult.matchScore,
      index,
    });
  });

  matched.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return a.index - b.index;
  });

  return matched.map((entry) => entry.enquiry);
}
