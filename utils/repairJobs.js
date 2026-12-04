function isInquiry(record) {
  const purpose = (record.purpose || '').toLowerCase();
  const status = (record.status || '').toLowerCase();
  return purpose.includes('inquiry') || purpose.includes('enquiry') || status === 'inquiry' || status === 'enquiry';
}

function isRepairPurpose(record) {
  const purpose = (record.purpose || '').toLowerCase();
  return !purpose || purpose.includes('repair') || purpose.includes('service');
}

function withJobSummary(record, customer, today) {
  const estimatedCost = parseFloat(record.estimated_cost) || 0;
  const advancePaid = parseFloat(record.advance_paid) || 0;
  const status = record.status || 'In Progress';
  const isDelivered = status === 'Delivered';
  const receivedAmount = isDelivered ? Math.max(estimatedCost, advancePaid) : advancePaid;

  return {
    ...record,
    customer,
    customer_id: record.customer_id ?? customer.id,
    issue: record.issue || record.notes || '',
    status,
    estimated_cost: estimatedCost,
    advance_paid: advancePaid,
    receivedAmount,
    balanceDue: isDelivered ? 0 : Math.max(0, estimatedCost - advancePaid),
    isReady: status === 'Ready for Delivery',
    isDelivered,
    isOverdue:
      Boolean(record.delivery_date) &&
      record.delivery_date < today &&
      status !== 'Delivered',
    jobKey: `repair-${record.id}`,
  };
}

function compareNewestFirst(a, b) {
  const aTime = Date.parse(a.created_at || '') || 0;
  const bTime = Date.parse(b.created_at || '') || 0;
  return bTime - aTime || Number(b.id) - Number(a.id);
}

export function buildRepairJobs(customers = [], repairs = [], today = new Date().toISOString().slice(0, 10)) {
  const customersById = new Map(customers.map((customer) => [String(customer.id), customer]));

  const jobs = repairs
    .filter((repair) => !isInquiry(repair) && isRepairPurpose(repair))
    .map((repair) => {
      const customer =
        customersById.get(String(repair.customer_id)) || {
          id: repair.customer_id,
          name: repair.customer_name || '',
          phone: repair.customer_phone || '',
        };
      return withJobSummary(repair, customer, today);
    });

  return jobs.sort(compareNewestFirst);
}

export function filterRepairJobs(
  jobs,
  { search = '', statusFilter = 'all', showAll = false } = {}
) {
  const query = search.trim().toLowerCase();
  const filtered = jobs.filter((job) => {
    if (statusFilter === 'in_progress' && job.status !== 'In Progress') return false;
    if (statusFilter === 'ready' && !job.isReady) return false;
    if (statusFilter === 'overdue' && !job.isOverdue) return false;
    if (statusFilter === 'due' && job.balanceDue <= 0) return false;

    if (!query) return true;
    const searchable = [
      job.device_model,
      job.issue,
      job.imei,
      job.id,
      job.purpose,
    ];
    return searchable.some((value) => String(value || '').toLowerCase().includes(query));
  });

  return showAll ? filtered : filtered.slice(0, 10);
}
