function isEnquiryPurpose(purpose = '') {
  const normalized = String(purpose).toLowerCase();
  return normalized.includes('inquiry') || normalized.includes('enquiry');
}

export function isUnconvertedEnquiry(record) {
  if (!record) return false;

  const status = String(record.status || '').toLowerCase();
  if (status === 'converted' || status === 'closed') return false;
  if (record.closed_at) return false;

  if (record.purpose) {
    return isEnquiryPurpose(record.purpose) && !(Number(record.converted_repair_id) > 0);
  }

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
    name: record.customer_name || record.name || '',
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
