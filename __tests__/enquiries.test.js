import {
  extractEnquiryPrefill,
  isUnconvertedEnquiry,
  partitionCustomerRecords,
} from '../utils/enquiries';

describe('enquiry lifecycle classification', () => {
  it('keeps open enquiry records and excludes closed or converted enquiries', () => {
    const records = [
      { id: 1, status: 'Open', closed_at: null },
      { id: 2, status: 'Closed', closed_at: '' },
      { id: 3, status: 'Follow-up', closed_at: '' },
      { id: 4, status: 'Converted', closed_at: '2026-11-30T10:00:00Z' },
      { id: 5, status: 'Open', converted_repair_id: 81 },
    ];

    expect(partitionCustomerRecords(records)).toEqual({
      enquiries: [records[0], records[2]],
      customers: [records[1], records[3], records[4]],
    });
  });

  it('recognizes enquiry rows as unconverted when Open and closed_at is empty', () => {
    expect(isUnconvertedEnquiry({ status: 'Open', closed_at: null })).toBe(true);
    expect(isUnconvertedEnquiry({ status: 'Follow-up', closed_at: '' })).toBe(true);
    expect(isUnconvertedEnquiry({ status: 'Converted', closed_at: '2026-11-30T10:00:00Z' })).toBe(false);
    expect(isUnconvertedEnquiry({ status: 'Closed', closed_at: '' })).toBe(false);
    expect(isUnconvertedEnquiry({ status: 'Open', converted_repair_id: 12 })).toBe(false);
  });

  it('extracts normalized conversion prefill values from an enquiry record', () => {
    expect(
      extractEnquiryPrefill({
        id: 7,
        customer_name: 'Riya',
        customer_phone: '9876543210',
        alt_phone: '9876500000',
        imei: '862900030123457',
        device_model: 'iPhone 14',
        notes: 'Battery replacement quote',
        estimated_cost: 2500,
      })
    ).toEqual({
      name: 'Riya',
      phone: '9876543210',
      altPhone: '9876500000',
      imei: '862900030123457',
      deviceModel: 'iPhone 14',
      issue: 'Battery replacement quote',
      estimatedCost: '2500',
      advancePaid: '',
      deliveryDate: '',
    });
  });

  it('ignores placeholder Device Inquiry model names when extracting prefill', () => {
    const prefill = extractEnquiryPrefill({
      device_model: 'Device Inquiry',
      estimated_cost: 0,
    });
    expect(prefill.deviceModel).toBe('');
    expect(prefill.estimatedCost).toBe('');
  });
});
