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
