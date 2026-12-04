// utils/customers.js
import { evaluateFieldMatches, parseSearchQuery } from './universalSearch';

const normalizeDigits = (val) => String(val || '').replace(/\D/g, '');

const isClosedEnquiryStatus = (status, closedAt, convertedRepairId) => {
  const lower = String(status || '').toLowerCase();
  return (
    lower === 'converted' ||
    lower === 'closed' ||
    Boolean(closedAt) ||
    Boolean(convertedRepairId)
  );
};

/**
 * Formats an amount in Indian numbering format with rupee symbol.
 */
export function formatINR(amount) {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
}

/**
 * Matches open enquiries belonging to a customer by customer_id or normalized phone.
 */
export function matchCustomerOpenEnquiries(openEnquiries = [], customer = null) {
  if (!customer || !Array.isArray(openEnquiries) || openEnquiries.length === 0) {
    return [];
  }

  const custId = customer.id != null ? String(customer.id) : null;
  const custPhones = new Set(
    [normalizeDigits(customer.phone), normalizeDigits(customer.alt_phone)].filter(
      (p) => p.length >= 6
    )
  );

  return openEnquiries.filter((enq) => {
    if (!enq) return false;
    if (isClosedEnquiryStatus(enq.status, enq.closed_at, enq.converted_repair_id)) {
      return false;
    }

    if (custId && enq.customer_id != null && String(enq.customer_id) === custId) {
      return true;
    }

    const enqPhone = normalizeDigits(enq.customer_phone || enq.phone);
    const enqAlt = normalizeDigits(enq.alt_phone);
    return (
      (enqPhone.length >= 6 && custPhones.has(enqPhone)) ||
      (enqAlt.length >= 6 && custPhones.has(enqAlt))
    );
  });
}

/**
 * Builds unified customer view-models combining directory records, repairs,
 * purchases (sales), and open enquiries.
 */
export function buildUnifiedCustomers(
  customers = [],
  repairs = [],
  sales = [],
  openEnquiries = [],
  todayStr = new Date().toISOString().split('T')[0]
) {
  const repairsByCust = {};
  (repairs || []).forEach((r) => {
    if (!r || !r.customer_id) return;
    const isRInquiry =
      r.status === 'Inquiry' ||
      r.status === 'Enquiry' ||
      (r.purpose &&
        (r.purpose.toLowerCase().includes('inquiry') ||
          r.purpose.toLowerCase().includes('enquiry')));
    if (!isRInquiry) {
      const key = String(r.customer_id);
      if (!repairsByCust[key]) repairsByCust[key] = [];
      repairsByCust[key].push(r);
    }
  });

  const salesByCust = {};
  const salesByPhone = {};
  (sales || []).forEach((s) => {
    if (!s) return;
    if (s.customer_id != null) {
      const key = String(s.customer_id);
      if (!salesByCust[key]) salesByCust[key] = [];
      salesByCust[key].push(s);
    } else {
      const phone = normalizeDigits(s.customer_phone);
      if (phone.length >= 6) {
        if (!salesByPhone[phone]) salesByPhone[phone] = [];
        salesByPhone[phone].push(s);
      }
    }
  });

  return (customers || []).map((c) => {
    const custKey = c.id != null ? String(c.id) : '';
    const custRepairs = repairsByCust[custKey] || [];

    const custPhone = normalizeDigits(c.phone);
    const custSales = [
      ...(salesByCust[custKey] || []),
      ...(custPhone.length >= 6 ? salesByPhone[custPhone] || [] : []),
    ];
    const totalSpent = custSales.reduce(
      (sum, s) => sum + (parseFloat(s.sold_price) || 0),
      0
    );

    const matchedOpenEnquiries = matchCustomerOpenEnquiries(openEnquiries, c);
    const hasLegacyInquiry =
      ((c.purpose &&
        (c.purpose.toLowerCase().includes('inquiry') ||
          c.purpose.toLowerCase().includes('enquiry'))) ||
        c.status === 'Inquiry' ||
        c.status === 'Enquiry') &&
      !isClosedEnquiryStatus(c.status, c.closed_at, c.converted_repair_id);

    const openEnquiryCount =
      matchedOpenEnquiries.length > 0
        ? matchedOpenEnquiries.length
        : hasLegacyInquiry
        ? 1
        : 0;
    const hasOpenEnquiry = openEnquiryCount > 0;
    const isInquiry = hasOpenEnquiry && custRepairs.length === 0;

    let totalEst = 0;
    let totalAdv = 0;
    const activeRepairs = [];
    let hasReady = false;
    let hasOverdue = false;

    custRepairs.forEach((r) => {
      const isDelivered = r.status === 'Delivered';
      const isReady = r.status === 'Ready for Delivery';
      const est = parseFloat(r.estimated_cost) || 0;
      const rawAdv = parseFloat(r.advance_paid) || 0;
      const adv = isDelivered ? Math.max(est, rawAdv) : rawAdv;
      totalEst += est;
      totalAdv += adv;

      if (!isDelivered) {
        activeRepairs.push(r);
        if (isReady) hasReady = true;
        if (r.delivery_date && r.delivery_date < todayStr && r.delivery_date !== '') {
          hasOverdue = true;
        }
      }
    });

    const balanceDue = Math.max(0, totalEst - totalAdv);
    const primaryRepair = activeRepairs[0] || custRepairs[0] || null;
    const primaryEnquiry = matchedOpenEnquiries[0] || null;

    const displayDevice = primaryRepair
      ? primaryRepair.device_model
      : primaryEnquiry
      ? primaryEnquiry.device_model || 'Device Enquiry'
      : c.device_model || (isInquiry ? 'Device Enquiry' : '');
    const displayIssue = primaryRepair
      ? primaryRepair.issue || primaryRepair.notes || ''
      : primaryEnquiry
      ? primaryEnquiry.notes || ''
      : c.notes || '';
    const displayImei = primaryRepair
      ? primaryRepair.imei
      : primaryEnquiry
      ? primaryEnquiry.imei || ''
      : c.imei || '';
    const displayDueDate = primaryRepair
      ? primaryRepair.delivery_date
      : c.delivery_date || '';

    let statusCategory = 'settled';
    let statusLabel = 'Settled';
    let statusTone = 'neutral';

    if (hasOverdue) {
      statusCategory = 'overdue';
      statusLabel = 'Overdue';
      statusTone = 'danger';
    } else if (hasReady) {
      statusCategory = 'ready';
      statusLabel = 'Ready';
      statusTone = 'success';
    } else if (activeRepairs.length > 0) {
      statusCategory = 'in_progress';
      statusLabel = 'In Progress';
      statusTone = 'warning';
    } else if (hasOpenEnquiry) {
      statusCategory = 'open_enquiry';
      statusLabel = 'Open Enquiry';
      statusTone = 'warning';
    } else if (custRepairs.length === 0 && custSales.length > 0) {
      statusCategory = 'settled';
      statusLabel = 'Buyer';
      statusTone = 'neutral';
    } else if (custRepairs.length === 0 && custSales.length === 0) {
      statusCategory = 'settled';
      statusLabel = 'Saved';
      statusTone = 'neutral';
    }

    return {
      ...c,
      custRepairs,
      activeRepairs,
      activeCount: activeRepairs.length,
      totalCount: custRepairs.length || (c.device_model ? 1 : 0),
      purchaseCount: custSales.length,
      totalSpent,
      openEnquiries: matchedOpenEnquiries,
      openEnquiryCount,
      hasOpenEnquiry,
      totalEstimated: totalEst,
      totalAdvance: totalAdv,
      balanceDue,
      isInquiry,
      hasReady,
      hasOverdue,
      statusCategory,
      statusLabel,
      statusTone,
      primaryRepair,
      primaryEnquiry,
      displayDevice,
      displayIssue,
      displayImei,
      displayDueDate,
    };
  });
}

/**
 * Computes filter pill counts and aggregate summary totals.
 */
export function computeCustomerCounts(unifiedCustomers = []) {
  let inProgress = 0;
  let ready = 0;
  let overdue = 0;
  let khata = 0;
  let openEnquiry = 0;
  let totalKhataDue = 0;
  let activeRepairsCount = 0;

  unifiedCustomers.forEach((c) => {
    if (c.statusCategory === 'in_progress') inProgress++;
    if (c.hasReady) ready++;
    if (c.hasOverdue) overdue++;
    if (c.balanceDue > 0) {
      khata++;
      totalKhataDue += c.balanceDue;
    }
    if (c.hasOpenEnquiry) openEnquiry++;
    activeRepairsCount += c.activeCount || 0;
  });

  return {
    all: unifiedCustomers.length,
    in_progress: inProgress,
    ready,
    overdue,
    khata_due: khata,
    open_enquiry: openEnquiry,
    totalKhataDue,
    activeRepairsCount,
  };
}

function getCustomerSearchFields(item) {
  const fields = [
    { label: 'Name', key: 'name', value: item.name, isPrimary: true },
    { label: 'Phone', key: 'phone', value: item.phone, isDigitField: true },
    { label: 'Alt Phone', key: 'alt_phone', value: item.alt_phone, isDigitField: true },
    { label: 'Email', key: 'email', value: item.email },
    { label: 'Address', key: 'address', value: item.address },
    { label: 'Notes', key: 'notes', value: item.notes },
  ];

  if (item.displayDevice) {
    fields.push({ label: 'Linked Device', key: 'device_model', value: item.displayDevice });
  }
  if (item.displayImei) {
    fields.push({ label: 'Linked IMEI', key: 'imei', value: item.displayImei, isDigitField: true });
  }
  if (item.displayIssue) {
    fields.push({ label: 'Linked Issue', key: 'issue', value: item.displayIssue });
  }

  for (const repair of item.custRepairs || []) {
    if (repair.device_model) {
      fields.push({ label: 'Linked Device', key: 'device_model', value: repair.device_model });
    }
    if (repair.imei) {
      fields.push({ label: 'Linked IMEI', key: 'imei', value: repair.imei, isDigitField: true });
    }
    if (repair.issue) {
      fields.push({ label: 'Linked Issue', key: 'issue', value: repair.issue });
    }
  }

  for (const enquiry of item.openEnquiries || []) {
    if (enquiry.device_model) {
      fields.push({ label: 'Linked Device', key: 'device_model', value: enquiry.device_model });
    }
    if (enquiry.imei) {
      fields.push({ label: 'Linked IMEI', key: 'imei', value: enquiry.imei, isDigitField: true });
    }
    if (enquiry.notes) {
      fields.push({ label: 'Enquiry Notes', key: 'notes', value: enquiry.notes });
    }
  }

  return fields;
}

/**
 * Filters unified customers by status chip and smart search query
 * (customer fields + linked repair/enquiry devices and IMEIs).
 */
export function filterCustomers(unifiedCustomers = [], { search = '', filter = 'all' } = {}) {
  const parsed = parseSearchQuery(search);
  const hasSearch = parsed.raw.length > 0;
  const matched = [];

  unifiedCustomers.forEach((item, index) => {
    if (filter === 'in_progress' && item.statusCategory !== 'in_progress') return;
    if (filter === 'ready' && !item.hasReady) return;
    if (filter === 'overdue' && !item.hasOverdue) return;
    if (filter === 'khata_due' && item.balanceDue <= 0) return;
    if (filter === 'open_enquiry' && !item.hasOpenEnquiry) return;

    if (!hasSearch) {
      matched.push({ item, matchScore: 0, index });
      return;
    }

    const evalResult = evaluateFieldMatches(item, getCustomerSearchFields(item), parsed);
    if (!evalResult.matched) return;

    matched.push({
      item: {
        ...item,
        _matchReason: evalResult.matchReason || null,
      },
      matchScore: evalResult.matchScore,
      index,
    });
  });

  if (hasSearch) {
    matched.sort((a, b) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      return a.index - b.index;
    });
  }

  return matched.map((entry) => entry.item);
}
