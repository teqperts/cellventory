import { buildRepairJobs, computeRepairSummary, filterRepairJobs } from '../utils/repairJobs';

describe('job-centric repair list data', () => {
  const today = '2026-11-28';

  it('creates a separate job row for each repair and calculates each balance independently', () => {
    const jobs = buildRepairJobs(
      [{ id: 5, name: 'Asha Patel', phone: '9876543210' }],
      [
        {
          id: 12,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'Pixel 8',
          status: 'Ready for Delivery',
          delivery_date: '2026-11-20',
          estimated_cost: 1500,
          advance_paid: 500,
          created_at: '2026-11-20T12:00:00.000Z',
        },
        {
          id: 11,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'iPhone 13',
          status: 'In Progress',
          estimated_cost: 900,
          advance_paid: 900,
          created_at: '2026-11-19T12:00:00.000Z',
        },
      ],
      today
    );

    expect(jobs.map((job) => job.id)).toEqual([12, 11]);
    expect(jobs.map((job) => job.balanceDue)).toEqual([1000, 0]);
    expect(jobs[0]).toMatchObject({ isReady: true, isOverdue: true });
    expect(jobs[0].customer.name).toBe('Asha Patel');
  });

  it('excludes enquiry and purchase records from Jobs', () => {
    const jobs = buildRepairJobs(
      [],
      [
        { id: 3, customer_id: 3, purpose: 'Enquiry', status: 'Enquiry' },
        { id: 2, customer_id: 2, purpose: 'Purchase', device_model: 'Used Phone' },
        { id: 1, customer_id: 1, purpose: 'Repair / Service', device_model: 'Galaxy S22' },
      ],
      today
    );

    expect(jobs.map((job) => job.id)).toEqual([1]);
  });

  it('builds repair jobs strictly from repairs without synthesizing legacy customer rows', () => {
    const jobs = buildRepairJobs(
      [
        {
          id: 5,
          name: 'Customer Without Repair Row',
          purpose: 'Repair / Service',
          device_model: 'iPhone 11',
          notes: 'Battery replacement',
        },
        {
          id: 6,
          name: 'Existing Repair',
          purpose: 'Repair / Service',
          device_model: 'Pixel 7',
        },
      ],
      [
        { id: 21, customer_id: 6, purpose: 'Repair / Service', device_model: 'Pixel 7' },
        { id: 22, customer_id: 8, purpose: 'Purchase', device_model: 'Used Phone' },
      ],
      today
    );

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: 21,
      jobKey: 'repair-21',
      customer_id: 6,
      device_model: 'Pixel 7',
    });
  });

  it('shows only ten matching jobs by default and can reveal all older jobs', () => {
    const jobs = Array.from({ length: 12 }, (_, index) => ({
      id: 12 - index,
      jobKey: `repair-${12 - index}`,
      status: 'In Progress',
      balanceDue: 0,
    }));

    expect(filterRepairJobs(jobs)).toHaveLength(10);
    expect(filterRepairJobs(jobs, { showAll: true })).toHaveLength(12);
  });

  it('searches repair details as well as customer name and phone', () => {
    const jobs = buildRepairJobs(
      [{ id: 5, name: 'Asha Patel', phone: '9876543210' }],
      [
        {
          id: 12,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'Pixel 8',
          issue: 'Screen replacement',
        },
      ],
      today
    );

    expect(filterRepairJobs(jobs, { search: 'Pixel 8', showAll: true })).toHaveLength(1);
    expect(filterRepairJobs(jobs, { search: 'Asha Patel', showAll: true })).toHaveLength(1);
    expect(filterRepairJobs(jobs, { search: '9876543210', showAll: true })).toHaveLength(1);
    expect(filterRepairJobs(jobs, { search: 'nonexistent', showAll: true })).toHaveLength(0);
  });

  it('filters delivered repairs, supports sorting, and computes summary counts', () => {
    const jobs = buildRepairJobs(
      [{ id: 5, name: 'Asha Patel', phone: '9876543210' }],
      [
        {
          id: 1,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'iPhone 12',
          status: 'Delivered',
          estimated_cost: 2000,
          advance_paid: 2000,
          created_at: '2026-11-18T10:00:00.000Z',
        },
        {
          id: 2,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'Pixel 8',
          status: 'Ready for Delivery',
          delivery_date: '2026-11-29',
          estimated_cost: 3000,
          advance_paid: 500,
          created_at: '2026-11-19T10:00:00.000Z',
        },
        {
          id: 3,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'Galaxy S23',
          status: 'In Progress',
          delivery_date: '2026-11-20',
          estimated_cost: 1200,
          advance_paid: 200,
          created_at: '2026-11-20T10:00:00.000Z',
        },
      ],
      today
    );

    expect(filterRepairJobs(jobs, { statusFilter: 'delivered', showAll: true }).map((j) => j.id)).toEqual([1]);
    expect(filterRepairJobs(jobs, { sortBy: 'balance_desc', showAll: true }).map((j) => j.id)).toEqual([2, 3, 1]);
    expect(filterRepairJobs(jobs, { sortBy: 'overdue_first', showAll: true }).map((j) => j.id)).toEqual([3, 2, 1]);
    expect(filterRepairJobs(jobs, { limit: 2 }).map((j) => j.id)).toEqual([3, 2]);

    expect(computeRepairSummary(jobs)).toEqual({
      total: 3,
      inProgress: 1,
      ready: 1,
      overdue: 1,
      delivered: 1,
      balanceDueCount: 2,
      totalBalanceDue: 3500,
    });
  });

  it('supports #token IDs, multi-token queries, digit normalization, and status intents', () => {
    const jobs = buildRepairJobs(
      [{ id: 5, name: 'Asha Patel', phone: '9876543210' }],
      [
        {
          id: 12,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'Pixel 8',
          imei: '356789012345678',
          issue: 'Screen replacement',
          notes: 'Urgent pickup',
          status: 'Ready for Delivery',
          delivery_date: '2026-11-28',
        },
        {
          id: 15,
          customer_id: 5,
          purpose: 'Repair / Service',
          device_model: 'iPhone 13',
          status: 'In Progress',
          delivery_date: '2026-11-25',
        },
      ],
      today
    );

    expect(filterRepairJobs(jobs, { search: '#12', showAll: true }).map((j) => j.id)).toEqual([12]);
    expect(filterRepairJobs(jobs, { search: 'Asha Pixel', showAll: true }).map((j) => j.id)).toEqual([12]);
    expect(filterRepairJobs(jobs, { search: 'phone:+91 98765-43210', showAll: true })).toHaveLength(2);
    expect(filterRepairJobs(jobs, { search: 'imei:356789', showAll: true }).map((j) => j.id)).toEqual([12]);
    expect(filterRepairJobs(jobs, { search: 'Urgent', showAll: true }).map((j) => j.id)).toEqual([12]);
    expect(filterRepairJobs(jobs, { search: 'ready', showAll: true }).map((j) => j.id)).toEqual([12]);
    expect(filterRepairJobs(jobs, { search: 'overdue', showAll: true }).map((j) => j.id)).toEqual([15]);
  });
});
