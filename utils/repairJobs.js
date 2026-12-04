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

function compareDueSoon(a, b) {
  const aDate = a.delivery_date || '';
  const bDate = b.delivery_date || '';
  if (aDate && bDate) return aDate.localeCompare(bDate) || compareNewestFirst(a, b);
  if (aDate) return -1;
  if (bDate) return 1;
  return compareNewestFirst(a, b);
}

function getUrgencyRank(job) {
  if (job.isOverdue) return 0;
  if (job.isReady) return 1;
  if (!job.isDelivered) return 2;
  return 3;
}

function sortRepairJobs(jobs, sortBy = 'newest') {
  if (sortBy === 'due_soon') {
    return [...jobs].sort(compareDueSoon);
  }
  if (sortBy === 'balance_desc') {
    return [...jobs].sort((a, b) => (b.balanceDue || 0) - (a.balanceDue || 0) || compareNewestFirst(a, b));
  }
  if (sortBy === 'overdue_first') {
    return [...jobs].sort((a, b) => getUrgencyRank(a) - getUrgencyRank(b) || compareDueSoon(a, b));
  }
  return jobs;
}

export function computeRepairSummary(jobs = []) {
  let inProgress = 0;
  let ready = 0;
  let overdue = 0;
  let delivered = 0;
  let balanceDueCount = 0;
  let totalBalanceDue = 0;

  jobs.forEach((job) => {
    if (job.isDelivered) {
      delivered += 1;
    } else if (job.isReady) {
      ready += 1;
    } else {
      inProgress += 1;
    }

    if (job.isOverdue) overdue += 1;
    if (job.balanceDue > 0) {
      balanceDueCount += 1;
      totalBalanceDue += job.balanceDue;
    }
  });

  return {
    total: jobs.length,
    inProgress,
    ready,
    overdue,
    delivered,
    balanceDueCount,
    totalBalanceDue,
  };
}

export function filterRepairJobs(
  jobs,
  { search = '', statusFilter = 'all', sortBy = 'newest', showAll = false, limit = 10 } = {}
) {
  const query = search.trim().toLowerCase();
  const filtered = jobs.filter((job) => {
    if (statusFilter === 'in_progress' && (job.isDelivered || job.isReady)) return false;
    if (statusFilter === 'ready' && !job.isReady) return false;
    if (statusFilter === 'overdue' && !job.isOverdue) return false;
    if (statusFilter === 'due' && job.balanceDue <= 0) return false;
    if (statusFilter === 'delivered' && !job.isDelivered) return false;

    if (!query) return true;
    const searchable = [
      job.device_model,
      job.issue,
      job.imei,
      job.id,
      job.purpose,
      job.customer?.name,
      job.customer?.phone,
      job.alt_phone,
    ];
    return searchable.some((value) => String(value || '').toLowerCase().includes(query));
  });

  const sorted = sortRepairJobs(filtered, sortBy);
  return showAll ? sorted : sorted.slice(0, limit);
}
