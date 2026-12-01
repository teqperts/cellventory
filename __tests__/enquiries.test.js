import {
  extractEnquiryPrefill,
  isUnconvertedEnquiry,
  partitionCustomerRecords,
} from '../utils/enquiries';

describe('enquiry lifecycle classification', () => {
  it('keeps open enquiry records and excludes closed or converted enquiries', () => {
    const records = [
      { id: 1, purpose: 'Enquiry', status: 'Enquiry' },
      { id: 2, purpose: 'Inquiry / Quotation', status: 'Closed' },
      { id: 3, purpose: 'Repair / Service', status: 'In Progress' },
      { id: 4, purpose: 'Purchase', status: 'Converted' },
      { id: 5, purpose: 'Enquiry', status: 'converted', converted_repair_id: 81 },
      { id: 6, purpose: 'Enquiry', status: 'Converted' },
    ];

    expect(partitionCustomerRecords(records)).toEqual({
      enquiries: [records[0]],
      customers: [records[1], records[2], records[3], records[4], records[5]],
    });
  });

  it('recognizes v2 enquiry rows as unconverted when Open and closed_at is empty', () => {
    expect(isUnconvertedEnquiry({ status: 'Open', closed_at: null })).toBe(true);
    expect(isUnconvertedEnquiry({ status: 'Follow-up', closed_at: '' })).toBe(true);
    expect(isUnconvertedEnquiry({ status: 'Converted', closed_at: '2026-11-30T10:00:00Z' })).toBe(false);
    expect(isUnconvertedEnquiry({ status: 'Closed', closed_at: '' })).toBe(false);
  });

  it('excludes records whose purpose was converted to Repair or Purchase even if status is stale', () => {
    expect(isUnconvertedEnquiry({ purpose: 'Repair', status: 'Enquiry' })).toBe(false);
    expect(isUnconvertedEnquiry({ purpose: 'Purchase', status: 'Inquiry' })).toBe(false);
    expect(isUnconvertedEnquiry({ purpose: 'Repair / Service', status: 'Enquiry' })).toBe(false);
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
