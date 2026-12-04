// __tests__/customersUi.test.js
import {
  buildCustomerDevices,
  buildCustomerPaymentHistory,
  buildUnifiedCustomers,
  computeCustomerCounts,
  doesRepairMatchDevice,
  filterCustomers,
  formatINR,
  matchCustomerAllEnquiries,
  matchCustomerOpenEnquiries,
} from '../utils/customers';

describe('Customer UI Helpers', () => {
  const sampleCustomers = [
    { id: 1, name: 'Amit Sharma', phone: '9876543210', email: 'amit@example.com', notes: 'VIP' },
    { id: 2, name: 'Priya Verma', phone: '9123456789', alt_phone: '9988776655', notes: '' },
    { id: 3, name: 'Rahul Singh', phone: '9000011111', notes: 'Accessory buyer' },
  ];

  const sampleRepairs = [
    {
      id: 101,
      customer_id: 1,
      device_model: 'iPhone 13',
      issue: 'Screen crack',
      status: 'Ready for Delivery',
      estimated_cost: 5000,
      advance_paid: 2000,
      delivery_date: '2026-12-10',
    },
    {
      id: 102,
      customer_id: 2,
      device_model: 'Samsung S23',
      issue: 'Battery',
      status: 'In Progress',
      estimated_cost: 3000,
      advance_paid: 0,
      delivery_date: '2026-12-01',
    },
  ];

  const sampleSales = [
    { id: 201, customer_id: 1, item_name: 'Tempered Glass', sold_price: 499, quantity: 1 },
    { id: 202, customer_id: null, customer_phone: '9000011111', item_name: 'USB-C Cable', sold_price: 699, quantity: 1 },
  ];

  const sampleOpenEnquiries = [
    {
      id: 301,
      customer_id: 1,
      customer_name: 'Amit Sharma',
      customer_phone: '9876543210',
      device_model: 'MacBook Air',
      notes: 'Keyboard quote',
      status: 'Open',
      estimated_cost: 4500,
    },
    {
      id: 302,
      customer_id: null,
      customer_name: 'Rahul Singh',
      customer_phone: '9000011111',
      device_model: 'OnePlus 12',
      notes: 'Display price',
      status: 'Open',
      estimated_cost: 8000,
    },
    {
      id: 303,
      customer_id: 2,
      device_model: 'Pixel 7',
      status: 'Converted',
      closed_at: '2026-12-02',
    },
  ];

  it('formats INR amounts with Indian grouping', () => {
    expect(formatINR(0)).toBe('₹0');
    expect(formatINR(125000)).toBe('₹1,25,000');
  });

  it('matches open enquiries by customer_id or normalized phone and excludes closed ones', () => {
    const amitEnqs = matchCustomerOpenEnquiries(sampleOpenEnquiries, sampleCustomers[0]);
    expect(amitEnqs).toHaveLength(1);
    expect(amitEnqs[0].id).toBe(301);

    const rahulEnqs = matchCustomerOpenEnquiries(sampleOpenEnquiries, sampleCustomers[2]);
    expect(rahulEnqs).toHaveLength(1);
    expect(rahulEnqs[0].id).toBe(302);

    const priyaEnqs = matchCustomerOpenEnquiries(sampleOpenEnquiries, sampleCustomers[1]);
    expect(priyaEnqs).toHaveLength(0);
  });

  it('builds unified customer list including all customers, repairs, purchases, and open enquiries', () => {
    const unified = buildUnifiedCustomers(
      sampleCustomers,
      sampleRepairs,
      sampleSales,
      sampleOpenEnquiries,
      '2026-12-04'
    );

    expect(unified).toHaveLength(3);

    const amit = unified.find((c) => c.id === 1);
    expect(amit.statusCategory).toBe('ready');
    expect(amit.statusLabel).toBe('Ready');
    expect(amit.balanceDue).toBe(3000);
    expect(amit.purchaseCount).toBe(1);
    expect(amit.totalSpent).toBe(499);
    expect(amit.hasOpenEnquiry).toBe(true);
    expect(amit.openEnquiryCount).toBe(1);

    const priya = unified.find((c) => c.id === 2);
    expect(priya.statusCategory).toBe('overdue');
    expect(priya.hasOverdue).toBe(true);
    expect(priya.balanceDue).toBe(3000);

    const rahul = unified.find((c) => c.id === 3);
    expect(rahul.statusCategory).toBe('open_enquiry');
    expect(rahul.statusLabel).toBe('Open Enquiry');
    expect(rahul.purchaseCount).toBe(1);
    expect(rahul.totalSpent).toBe(699);
  });

  it('computes accurate filter counts and summary totals', () => {
    const unified = buildUnifiedCustomers(
      sampleCustomers,
      sampleRepairs,
      sampleSales,
      sampleOpenEnquiries,
      '2026-12-04'
    );
    const counts = computeCustomerCounts(unified);

    expect(counts.all).toBe(3);
    expect(counts.ready).toBe(1);
    expect(counts.overdue).toBe(1);
    expect(counts.khata_due).toBe(2);
    expect(counts.open_enquiry).toBe(2);
    expect(counts.totalKhataDue).toBe(6000);
    expect(counts.activeRepairsCount).toBe(2);
  });

  it('filters by chip and searches customer fields as well as linked devices/IMEIs', () => {
    const unified = buildUnifiedCustomers(
      sampleCustomers,
      sampleRepairs,
      sampleSales,
      sampleOpenEnquiries,
      '2026-12-04'
    );

    expect(filterCustomers(unified, { filter: 'open_enquiry' })).toHaveLength(2);
    expect(filterCustomers(unified, { search: 'Amit' })).toHaveLength(1);
    expect(filterCustomers(unified, { search: '9988776655' })).toHaveLength(1);
    expect(filterCustomers(unified, { search: '+91 98765-43210' })).toHaveLength(1);
    expect(filterCustomers(unified, { search: 'amit@example.com' })).toHaveLength(1);
    expect(filterCustomers(unified, { search: 'Accessory buyer' })).toHaveLength(1);

    // Linked repair & enquiry device models also match with a match reason hint
    const linkedDeviceMatch = filterCustomers(unified, { search: 'iPhone 13' });
    expect(linkedDeviceMatch).toHaveLength(1);
    expect(linkedDeviceMatch[0]._matchReason).toBe('Matched Linked Device');

    const linkedEnquiryMatch = filterCustomers(unified, { search: 'Amit MacBook' });
    expect(linkedEnquiryMatch).toHaveLength(1);
  });

  it('matches all enquiries (including converted/closed) for a customer', () => {
    const priyaAll = matchCustomerAllEnquiries(sampleOpenEnquiries, sampleCustomers[1]);
    expect(priyaAll).toHaveLength(1);
    expect(priyaAll[0].id).toBe(303);
    expect(priyaAll[0].status).toBe('Converted');
  });

  it('builds chronological payment history across repairs and purchases', () => {
    const repairs = [
      {
        id: 101,
        device_model: 'iPhone 13',
        status: 'Delivered',
        estimated_cost: 5000,
        advance_paid: 2000,
        updated_at: '2026-12-03T10:00:00Z',
      },
      {
        id: 102,
        device_model: 'Samsung S23',
        status: 'In Progress',
        estimated_cost: 3000,
        advance_paid: 1000,
        created_at: '2026-12-02T10:00:00Z',
      },
    ];
    const sales = [
      {
        id: 201,
        item_name: 'Tempered Glass',
        quantity: 1,
        sold_price: 499,
        payment_mode: 'UPI',
        created_at: '2026-12-04T10:00:00Z',
      },
    ];

    const summary = buildCustomerPaymentHistory(repairs, sales);
    expect(summary.totalRepairBilled).toBe(8000);
    expect(summary.totalRepairPaid).toBe(6000);
    expect(summary.totalRepairDue).toBe(2000);
    expect(summary.totalPurchasesSpend).toBe(499);
    expect(summary.totalBilled).toBe(8499);
    expect(summary.totalPaid).toBe(6499);
    expect(summary.entries).toHaveLength(3);
    expect(summary.entries[0].type).toBe('purchase');
    expect(summary.entries[1].type).toBe('repair_settlement');
    expect(summary.entries[2].type).toBe('repair_advance');
    expect(summary.entries[2].status).toBe('Partial');
  });

  it('builds customer devices from both registered devices and repairs without IMEI', () => {
    const registeredDevices = [
      { id: 10, customer_id: 1, brand: 'Apple', model: 'iPhone 13', imei: '111222333444555' },
    ];
    const repairs = [
      {
        id: 101,
        customer_id: 1,
        device_id: 10,
        device_model: 'iPhone 13',
        imei: '111222333444555',
        status: 'Delivered',
      },
      {
        id: 102,
        customer_id: 1,
        device_id: null,
        device_model: 'Samsung S23',
        imei: '',
        status: 'In Progress',
        created_at: '2026-12-02T10:00:00Z',
      },
      {
        id: 103,
        customer_id: 1,
        device_id: null,
        device_model: 'samsung s23',
        imei: '',
        status: 'Ready for Delivery',
        created_at: '2026-12-03T10:00:00Z',
      },
    ];

    const devices = buildCustomerDevices(registeredDevices, repairs);
    expect(devices).toHaveLength(2);
    expect(devices[0].model).toBe('iPhone 13');
    expect(devices[0].repairCount).toBe(1);
    expect(devices[0].activeRepairCount).toBe(0);

    expect(devices[1].model).toBe('Samsung S23');
    expect(devices[1].fromRepair).toBe(true);
    expect(devices[1].repairCount).toBe(2);
    expect(devices[1].activeRepairCount).toBe(2);
    expect(devices[1].repairIds).toEqual([102, 103]);
  });

  it('matches repairs against devices by device_id, IMEI, or model', () => {
    const device = { id: 10, brand: 'Apple', model: 'iPhone 13', imei: '111222333444555' };
    expect(doesRepairMatchDevice({ device_id: 10, device_model: 'Other' }, device)).toBe(true);
    expect(doesRepairMatchDevice({ imei: '111222333444555', device_model: 'Other' }, device)).toBe(true);
    expect(doesRepairMatchDevice({ device_model: 'Apple iPhone 13' }, device)).toBe(true);
    expect(doesRepairMatchDevice({ device_model: 'Pixel 8' }, device)).toBe(false);
  });
});
