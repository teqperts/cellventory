import { isUnconvertedEnquiry, partitionCustomerRecords } from '../utils/enquiries';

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
});
