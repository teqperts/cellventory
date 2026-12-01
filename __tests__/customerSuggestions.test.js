// __tests__/customerSuggestions.test.js
import * as dbHelper from '../database/Helper';

// Mock expo-sqlite
const mockExecAsync = jest.fn().mockResolvedValue(undefined);
const mockRunAsync = jest.fn().mockResolvedValue({ lastInsertRowId: 1, changes: 1 });
const mockGetAllAsync = jest.fn().mockResolvedValue([]);
const mockGetFirstAsync = jest.fn().mockResolvedValue(null);
const mockWithTransactionAsync = jest.fn(async (callback) => callback());

const mockDbInstance = {
  execAsync: mockExecAsync,
  runAsync: mockRunAsync,
  getAllAsync: mockGetAllAsync,
  getFirstAsync: mockGetFirstAsync,
  withTransactionAsync: mockWithTransactionAsync,
};

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn().mockImplementation(() => Promise.resolve(mockDbInstance)),
}));

jest.mock('@expo/vector-icons', () => ({
  Feather: 'Feather',
  FontAwesome5: 'FontAwesome5',
  Ionicons: 'Ionicons',
}));

describe('Customer Phone Auto-Suggestions & Inquiry Conversion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('searchCustomersByPhonePrefix()', () => {
    it('queries customers matching partial phone digits with limit', async () => {
      const mockMatches = [
        { id: 1, name: 'Amit Sharma', phone: '9876543210', purpose: 'Inquiry / Quotation' },
        { id: 2, name: 'Anil Kumar', phone: '9876511111', purpose: 'Repair / Service' },
      ];
      mockGetAllAsync.mockResolvedValueOnce(mockMatches);

      const results = await dbHelper.searchCustomersByPhonePrefix('98765', 5);

      expect(mockGetAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('WHERE phone LIKE ? ORDER BY id DESC LIMIT ?'),
        ['%98765%', 5]
      );
      expect(results).toEqual(mockMatches);
    });

    it('returns empty array when input is blank', async () => {
      const results = await dbHelper.searchCustomersByPhonePrefix('   ');
      expect(results).toEqual([]);
      expect(mockGetAllAsync).not.toHaveBeenCalled();
    });
  });

  describe('convertEnquiryToRepair()', () => {
    it('converts an enquiry into a customer, device, and repair with enquiry_id when IMEI is provided', async () => {
      const mockCust = { id: 12, name: 'Rahul Verma', phone: '9812345678' };
      const mockDevice = { id: 5, customer_id: 12, model: 'iPhone 13', imei: '862900030123457' };

      // findOrCreateCustomer -> existing customer
      mockGetFirstAsync.mockResolvedValueOnce(mockCust);
      // findOrCreateDevice -> existing device
      mockGetFirstAsync.mockResolvedValueOnce(mockDevice);
      // addRepair -> insert
      mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 88 });
      // update enquiries -> converted
      mockRunAsync.mockResolvedValueOnce({ changes: 1 });
      // final getCustomerById
      mockGetFirstAsync.mockResolvedValueOnce(mockCust);

      const result = await dbHelper.convertEnquiryToRepair(21, {
        name: 'Rahul Verma',
        phone: '9812345678',
        device_model: 'iPhone 13',
        imei: '862900030123457',
        notes: 'OLED screen replacement',
      });

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO repairs'),
        expect.arrayContaining([12, 5, 21, 'iPhone 13'])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE enquiries SET'),
        expect.arrayContaining([12, 5, 21])
      );
      expect(result.closedEnquiryId).toBe(21);
      expect(result.repair.id).toBe(88);
    });

    it('converts an enquiry without IMEI into a customer and repair with device_id = null', async () => {
      const mockCust = { id: 12, name: 'Rahul Verma', phone: '9812345678' };

      mockGetFirstAsync.mockResolvedValueOnce(mockCust);
      mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 89 });
      mockRunAsync.mockResolvedValueOnce({ changes: 1 });
      mockGetFirstAsync.mockResolvedValueOnce(mockCust);

      const result = await dbHelper.convertEnquiryToRepair(22, {
        name: 'Rahul Verma',
        phone: '9812345678',
        device_model: 'iPhone 13',
        notes: 'OLED screen replacement',
      });

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO repairs'),
        expect.arrayContaining([12, null, 22, 'iPhone 13'])
      );
      expect(result.repair.device_id).toBeNull();
    });

    it('throws error if enquiry ID is missing', async () => {
      await expect(dbHelper.convertEnquiryToRepair(null, {})).rejects.toThrow(
        'Enquiry ID is required'
      );
    });
  });

  describe('Inquiry Detection Helper', () => {
    function isInquiryCategory(purpose) {
      if (!purpose || typeof purpose !== 'string') return false;
      return purpose.toLowerCase().includes('inquiry');
    }

    it('accurately identifies Inquiry categories', () => {
      expect(isInquiryCategory('Inquiry / Quotation')).toBe(true);
      expect(isInquiryCategory('General Inquiry')).toBe(true);
      expect(isInquiryCategory('Repair / Service')).toBe(false);
      expect(isInquiryCategory('Purchase / Accessory')).toBe(false);
      expect(isInquiryCategory('')).toBe(false);
    });
  });

  describe('Inquiry Conversion Autofill Mapping', () => {
    function extractInquiryAutoFill(routeParams) {
      const params = routeParams || {};
      const init = params.initialValues || {};
      const cust = params.customer || {};

      const convertInquiryId =
        params.convertInquiryId ||
        init.convertInquiryId ||
        cust.convertInquiryId ||
        (cust.id && ((cust.purpose && cust.purpose.toLowerCase().includes('inquiry')) || cust.status === 'Inquiry') ? cust.id : null);

      const targetPhone = init.phone ?? cust.phone ?? params.phone ?? '';
      const targetName = init.name ?? cust.name ?? params.name ?? '';
      const rawModel = init.device_model ?? cust.device_model ?? cust.displayDevice ?? params.device_model ?? '';
      const targetModel = (rawModel && rawModel !== 'Device Inquiry' && rawModel !== 'Device') ? rawModel : '';
      const targetImei = init.imei ?? cust.imei ?? cust.displayImei ?? params.imei ?? '';
      const targetNotes = init.notes ?? cust.notes ?? cust.issue ?? cust.displayIssue ?? params.notes ?? '';
      const targetEmail = init.email ?? cust.email ?? params.email ?? '';
      const targetAddress = init.address ?? cust.address ?? params.address ?? '';
      const pickValidNumber = (...vals) => {
        for (const v of vals) {
          if (v !== undefined && v !== null && v !== '') {
            const clean = String(v).replace(/[^0-9.]/g, '');
            if (clean && !isNaN(clean) && parseFloat(clean) > 0) {
              return clean;
            }
          }
        }
        for (const v of vals) {
          if (v !== undefined && v !== null && v !== '') {
            const clean = String(v).replace(/[^0-9.]/g, '');
            if (clean && !isNaN(clean)) {
              return clean;
            }
          }
        }
        return '';
      };

      let targetCost = pickValidNumber(
        init.estimated_cost,
        cust.estimated_cost,
        cust.totalEstimated,
        params.estimated_cost
      );

      if ((!targetCost || targetCost === '0') && targetNotes) {
        const match = String(targetNotes).match(
          /(?:quote|estimate|cost|price)[:\s]*(?:₹|rs\.?|inr)?[:\s]*(\d+(?:\.\d+)?)|(?:₹|rs\.?|inr)[:\s]*(\d+(?:\.\d+)?)/i
        );
        if (match) {
          targetCost = match[1] || match[2];
        }
      }

      const targetAdvance = pickValidNumber(
        init.advance_paid,
        cust.advance_paid,
        cust.totalAdvance,
        params.advance_paid
      );
      const targetDeliveryDate = init.delivery_date ?? cust.delivery_date ?? cust.displayDueDate ?? params.delivery_date ?? '';
      const rawTargetPurpose = init.purpose ?? (convertInquiryId ? 'Repair' : (cust.purpose ?? params.purpose ?? ''));
      const targetPurpose = rawTargetPurpose ? (
        rawTargetPurpose.toLowerCase().includes('repair') ? 'Repair' :
        (rawTargetPurpose.toLowerCase().includes('inquiry') || rawTargetPurpose.toLowerCase().includes('enquiry')) ? 'Enquiry' :
        rawTargetPurpose.toLowerCase().includes('purchase') ? 'Purchase' : rawTargetPurpose
      ) : (convertInquiryId ? 'Repair' : '');

      return {
        convertInquiryId,
        phone: String(targetPhone),
        name: targetName,
        device_model: targetModel,
        imei: targetImei,
        notes: targetNotes,
        email: targetEmail,
        address: targetAddress,
        estimated_cost: targetCost,
        advance_paid: targetAdvance,
        delivery_date: targetDeliveryDate,
        purpose: targetPurpose,
      };
    }

    it('correctly autofills all available fields from customer inquiry object', () => {
      const inquiryCustomer = {
        id: 42,
        name: 'Rahul Sharma',
        phone: '9876543210',
        device_model: 'iPhone 13 Pro',
        imei: '862900030123457',
        notes: 'Cracked screen quotation',
        email: 'rahul@example.com',
        address: 'Sector 14, Gurgaon',
        estimated_cost: 4500,
        advance_paid: 500,
        delivery_date: '2026-11-25',
        purpose: 'Inquiry / Quotation',
      };

      const autofilled = extractInquiryAutoFill({
        convertInquiryId: 42,
        customer: inquiryCustomer,
      });

      expect(autofilled.convertInquiryId).toBe(42);
      expect(autofilled.name).toBe('Rahul Sharma');
      expect(autofilled.phone).toBe('9876543210');
      expect(autofilled.device_model).toBe('iPhone 13 Pro');
      expect(autofilled.imei).toBe('862900030123457');
      expect(autofilled.notes).toBe('Cracked screen quotation');
      expect(autofilled.email).toBe('rahul@example.com');
      expect(autofilled.address).toBe('Sector 14, Gurgaon');
      expect(autofilled.estimated_cost).toBe('4500');
      expect(autofilled.advance_paid).toBe('500');
      expect(autofilled.delivery_date).toBe('2026-11-25');
      expect(autofilled.purpose).toBe('Repair');
    });

    it('correctly falls back to customer.estimated_cost when init.estimated_cost is empty string', () => {
      const autofilled = extractInquiryAutoFill({
        convertInquiryId: 55,
        customer: {
          id: 55,
          name: 'Vikram',
          phone: '9988776655',
          estimated_cost: 3200,
        },
        initialValues: {
          convertInquiryId: 55,
          name: 'Vikram',
          phone: '9988776655',
          estimated_cost: '', // empty string from callers that checked totalEstimated
        },
      });

      expect(autofilled.estimated_cost).toBe('3200');
    });

    it('extracts estimate from notes if estimated_cost is not explicitly set', () => {
      const autofilled = extractInquiryAutoFill({
        convertInquiryId: 77,
        customer: {
          id: 77,
          name: 'Anjali',
          phone: '9870000000',
          notes: 'Display combo change quote: ₹2800',
          estimated_cost: 0,
        },
      });

      expect(autofilled.estimated_cost).toBe('2800');
    });

    it('correctly autofills from initialValues wrapped object', () => {
      const autofilled = extractInquiryAutoFill({
        initialValues: {
          convertInquiryId: 99,
          name: 'Priya Verma',
          phone: '9811223344',
          device_model: 'Samsung S22',
          imei: '356938035643803',
          notes: 'Battery replacement quote',
          estimated_cost: '2200',
          advance_paid: '0',
          purpose: 'Repair / Service',
        },
      });

      expect(autofilled.convertInquiryId).toBe(99);
      expect(autofilled.name).toBe('Priya Verma');
      expect(autofilled.phone).toBe('9811223344');
      expect(autofilled.device_model).toBe('Samsung S22');
      expect(autofilled.imei).toBe('356938035643803');
      expect(autofilled.notes).toBe('Battery replacement quote');
      expect(autofilled.estimated_cost).toBe('2200');
      expect(autofilled.advance_paid).toBe('0');
      expect(autofilled.purpose).toBe('Repair');
    });
  });

  describe('Purpose of Visit strictly 3 options', () => {
    it('exposes strictly 3 purpose options: Enquiry, Repair, and Purchase', () => {
      expect(dbHelper.PURPOSE_OPTIONS).toHaveLength(3);
      expect(dbHelper.PURPOSE_OPTIONS).toEqual(['Enquiry', 'Repair', 'Purchase']);
    });
  });

  describe('Global Customer Entry Identifier Validation (validateEntryIdentifier)', () => {
    it('allows Phone-only (10 digits) when IMEI is empty', () => {
      const result = dbHelper.validateEntryIdentifier({ phone: '9876543210', imei: '' });
      expect(result.valid).toBe(true);
      expect(result.identifierType).toBe('phone');
      expect(result.phone).toBe('9876543210');
    });

    it('allows IMEI-only (15 digits) when Phone is empty', () => {
      const result = dbHelper.validateEntryIdentifier({ phone: '', imei: '862900030123457' });
      expect(result.valid).toBe(true);
      expect(result.identifierType).toBe('imei');
      expect(result.imei).toBe('862900030123457');
    });

    it('allows both valid Phone and valid IMEI', () => {
      const result = dbHelper.validateEntryIdentifier({ phone: '9876543210', imei: '862900030123457' });
      expect(result.valid).toBe(true);
      expect(result.identifierType).toBe('both');
    });

    it('blocks and returns descriptive error when both phone and IMEI are empty', () => {
      const result = dbHelper.validateEntryIdentifier({ phone: '', imei: '' });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('At least one of Phone Number');
    });

    it('blocks when phone is partial and IMEI is empty', () => {
      const result = dbHelper.validateEntryIdentifier({ phone: '12345', imei: '' });
      expect(result.valid).toBe(false);
    });
  });

  describe('Quick Customer Entry Strictly 3 Action Types', () => {
    it('exposes strictly 3 actions: Enquiry, Repair, and Purchase', () => {
      const actionIds = dbHelper.ACTION_TYPES.map(a => a.id);
      expect(actionIds).toHaveLength(3);
      expect(actionIds).toEqual(['Enquiry', 'Repair', 'Purchase']);
    });
  });

  describe('Enquiry-to-Repair Conversion and Atomic Closure', () => {
    it('atomically marks enquiry status as Converted, sets closed_at, and links enquiry_id on repair', async () => {
      const existingCustomer = {
        id: 55,
        name: 'Karan Mehra',
        phone: '9876500000',
      };
      const existingDevice = {
        id: 12,
        customer_id: 55,
        model: 'OnePlus 9',
        imei: '862900030123457',
      };
      mockGetFirstAsync
        .mockResolvedValueOnce(existingCustomer)
        .mockResolvedValueOnce(existingDevice)
        .mockResolvedValueOnce(existingCustomer);

      const repairPayload = {
        name: 'Karan Mehra',
        phone: '9876500000',
        device_model: 'OnePlus 9',
        imei: '862900030123457',
        notes: 'Screen flicker issue',
        estimated_cost: 3500,
        advance_paid: 500,
        status: 'In Progress',
      };

      const result = await dbHelper.convertEnquiryToRepair(88, repairPayload);

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO repairs'),
        expect.arrayContaining([55, 12, 88, 'OnePlus 9'])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining("status = 'Converted'"),
        expect.arrayContaining([55, 12, 'Karan Mehra', '9876500000', 88])
      );
      expect(result).toHaveProperty('repair');
      expect(result).toHaveProperty('closedEnquiryId', 88);
    });

    it('excludes converted and closed enquiries from getNextActionSuggestions', async () => {
      mockGetAllAsync.mockResolvedValueOnce([]); // pending enquiries
      mockGetAllAsync.mockResolvedValueOnce([]); // critical stock
      mockGetAllAsync.mockResolvedValueOnce([]); // overdue repairs

      await dbHelper.getNextActionSuggestions();

      const inquiryCall = mockGetAllAsync.mock.calls.find(call =>
        call[0] && call[0].includes('FROM enquiries') && call[0].includes('Converted')
      );
      expect(inquiryCall).toBeDefined();
      expect(inquiryCall[0]).toContain("status NOT IN ('converted', 'Converted', 'closed', 'Closed')");
      expect(inquiryCall[0]).toContain('closed_at IS NULL');
    });
  });

  describe('Conditional Call & WhatsApp Visibility Logic', () => {
    function getCommunicationVisibility(phone) {
      const cleanPhone = phone ? String(phone).replace(/[^0-9]/g, '') : '';
      const hasValidPhone = cleanPhone.length >= 6;
      return {
        showCall: hasValidPhone,
        showWhatsApp: hasValidPhone,
        showAddPhonePrompt: !hasValidPhone,
      };
    }

    it('shows Call & WhatsApp when phone number is valid (>= 6 digits)', () => {
      const visibility = getCommunicationVisibility('9876543210');
      expect(visibility.showCall).toBe(true);
      expect(visibility.showWhatsApp).toBe(true);
      expect(visibility.showAddPhonePrompt).toBe(false);
    });

    it('hides Call & WhatsApp and shows + Add Phone when phone number is missing, empty, or short', () => {
      expect(getCommunicationVisibility('')).toEqual({
        showCall: false,
        showWhatsApp: false,
        showAddPhonePrompt: true,
      });

      expect(getCommunicationVisibility(null)).toEqual({
        showCall: false,
        showWhatsApp: false,
        showAddPhonePrompt: true,
      });

      expect(getCommunicationVisibility('123')).toEqual({
        showCall: false,
        showWhatsApp: false,
        showAddPhonePrompt: true,
      });
    });
  });

  describe('UI Label Unification: Inquiry to Enquiry Mapping', () => {
    function mapRecordLabel(record) {
      const status = (record.status || '').toLowerCase();
      const purpose = (record.purpose || '').toLowerCase();
      if (status === 'inquiry' || status === 'enquiry' || purpose.includes('inquiry') || purpose.includes('enquiry')) {
        return 'Enquiry';
      }
      return record.status || record.purpose || 'Other';
    }

    it('maps legacy database status "Inquiry" and purpose "Inquiry / Quotation" cleanly to UI "Enquiry"', () => {
      expect(mapRecordLabel({ status: 'Inquiry' })).toBe('Enquiry');
      expect(mapRecordLabel({ status: 'inquiry' })).toBe('Enquiry');
      expect(mapRecordLabel({ purpose: 'Inquiry / Quotation' })).toBe('Enquiry');
      expect(mapRecordLabel({ status: 'Enquiry' })).toBe('Enquiry');
      expect(mapRecordLabel({ status: 'In Progress' })).toBe('In Progress');
    });
  });
});
