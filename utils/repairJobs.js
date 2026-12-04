import { evaluateFieldMatches, parseSearchQuery } from './universalSearch';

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

function getRepairSearchFields(job) {
  return [
    { label: 'Device', key: 'device_model', value: job.device_model, isPrimary: true },
    { label: 'Customer', key: 'customer_name', value: job.customer?.name || job.customer_name, isPrimary: true },
    { label: 'Phone', key: 'phone', value: job.customer?.phone || job.customer_phone, isDigitField: true },
    { label: 'Alt Phone', key: 'alt_phone', value: job.alt_phone, isDigitField: true },
    { label: 'IMEI', key: 'imei', value: job.imei, isDigitField: true },
    { label: 'Issue', key: 'issue', value: job.issue },
    { label: 'Purpose', key: 'purpose', value: job.purpose },
    { label: 'Status', key: 'status', value: job.status },
    { label: 'Notes', key: 'notes', value: job.notes },
  ];
}

export function filterRepairJobs(
  jobs,
  { search = '', statusFilter = 'all', sortBy = 'newest', showAll = false, limit = 10 } = {}
) {
  const parsed = parseSearchQuery(search);
  const hasSearch = parsed.raw.length > 0;
  const matched = [];

  for (const job of jobs) {
    if (statusFilter === 'in_progress' && (job.isDelivered || job.isReady)) continue;
    if (statusFilter === 'ready' && !job.isReady) continue;
    if (statusFilter === 'overdue' && !job.isOverdue) continue;
    if (statusFilter === 'due' && job.balanceDue <= 0) continue;
    if (statusFilter === 'delivered' && !job.isDelivered) continue;

    if (!hasSearch) {
      matched.push({ job, matchScore: 0 });
      continue;
    }

    let evalResult = evaluateFieldMatches(job, getRepairSearchFields(job), parsed);

    if (!evalResult.matched && parsed.statusIntent) {
      if (parsed.statusIntent === 'ready_repairs' && job.isReady) {
        evalResult = { matched: true, matchScore: 85, matchReason: 'Ready for Pickup' };
      } else if (parsed.statusIntent === 'overdue_repairs' && job.isOverdue) {
        evalResult = { matched: true, matchScore: 85, matchReason: 'Overdue Repair' };
      } else if (parsed.statusIntent === 'open_repairs' && !job.isDelivered) {
        evalResult = { matched: true, matchScore: 80, matchReason: 'Open Repair' };
      }
    }

    if (!evalResult.matched) continue;

    matched.push({
      job: {
        ...job,
        _matchReason: evalResult.matchReason || null,
      },
      matchScore: evalResult.matchScore,
    });
  }

  const sortedByPref = sortRepairJobs(
    matched.map((entry) => entry.job),
    sortBy
  );

  let finalList = sortedByPref;
  if (hasSearch) {
    const scoreByKey = new Map(matched.map((entry) => [entry.job.jobKey || entry.job.id, entry.matchScore]));
    const indexMap = new Map(sortedByPref.map((job, idx) => [job.jobKey || job.id, idx]));
    finalList = [...sortedByPref].sort((a, b) => {
      const scoreDiff =
        (scoreByKey.get(b.jobKey || b.id) || 0) - (scoreByKey.get(a.jobKey || a.id) || 0);
      if (scoreDiff !== 0) return scoreDiff;
      return (indexMap.get(a.jobKey || a.id) || 0) - (indexMap.get(b.jobKey || b.id) || 0);
    });
  }

  return showAll ? finalList : finalList.slice(0, limit);
}
