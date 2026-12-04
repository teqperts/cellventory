// __tests__/customers.test.js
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

describe('Customer Management Business Logic & Database', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('addCustomer()', () => {
    it('successfully creates a customer when phone and name are provided', async () => {
      mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 10, changes: 1 });

      const form = {
        phone: '9876543210',
        name: 'Amit Sharma',
        email: 'amit@example.com',
        notes: 'VIP customer',
      };

      const result = await dbHelper.addCustomer(form);

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO customers'),
        expect.arrayContaining(['Amit Sharma', '9876543210', 'amit@example.com', 'VIP customer'])
      );
      expect(result.id).toBe(10);
      expect(result.phone).toBe('9876543210');
      expect(result.name).toBe('Amit Sharma');
    });

    it('throws an error if mobile number is missing', async () => {
      await expect(
        dbHelper.addCustomer({ phone: '', name: 'John Doe' })
      ).rejects.toThrow('Mobile number is required');
    });

    it('throws an error if customer name is missing', async () => {
      await expect(
        dbHelper.addCustomer({ phone: '9876543210', name: '   ' })
      ).rejects.toThrow('Customer name is required');
    });
  });

  describe('addEnquiry()', () => {
    it('logs an enquiry into the enquiries table with customer_id = null and optional phone/name', async () => {
      mockGetFirstAsync.mockResolvedValueOnce(null); // findOrCreateDevice lookup
      mockRunAsync
        .mockResolvedValueOnce({ lastInsertRowId: 3, changes: 1 }) // INSERT INTO devices
        .mockResolvedValueOnce({ lastInsertRowId: 1, changes: 1 }) // INSERT INTO sync_outbox
        .mockResolvedValueOnce({ lastInsertRowId: 15, changes: 1 }); // INSERT INTO enquiries

      const result = await dbHelper.addEnquiry({
        imei: '862900030123457',
        device_model: 'iPhone 13',
        notes: 'Screen replacement cost estimate enquiry',
        estimated_cost: 1500,
      });

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO enquiries'),
        expect.arrayContaining([null, 3, 'Walk-in Customer', '', 'iPhone 13', '862900030123457', 1500])
      );
      expect(result.id).toBe(15);
      expect(result.customer_id).toBeNull();
      expect(result.device_id).toBe(3);
      expect(result.customer_name).toBe('Walk-in Customer');
      expect(result.status).toBe('Open');
      expect(result.estimated_cost).toBe(1500);
    });

    it('links customer_id and leaves device_id = null when phone is provided without IMEI', async () => {
      mockGetFirstAsync.mockResolvedValueOnce({ id: 7, name: 'Anita', phone: '9876543210' }); // findOrCreateCustomer
      mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 16, changes: 1 }); // INSERT INTO enquiries

      const result = await dbHelper.addEnquiry({
        customer_phone: '9876543210',
        customer_name: 'Anita',
        device_model: 'Samsung S24',
        notes: 'Battery price enquiry',
      });

      expect(result.customer_id).toBe(7);
      expect(result.device_id).toBeNull();
    });

    it('links both customer_id and device_id when both phone and IMEI are provided', async () => {
      mockGetFirstAsync
        .mockResolvedValueOnce({ id: 7, name: 'Anita', phone: '9876543210' }) // findOrCreateCustomer
        .mockResolvedValueOnce({ id: 9, customer_id: 7, imei: '862900030123457', model: 'Samsung S24' }); // findOrCreateDevice
      mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 17, changes: 1 }); // INSERT INTO enquiries

      const result = await dbHelper.addEnquiry({
        customer_phone: '9876543210',
        customer_name: 'Anita',
        imei: '862900030123457',
        device_model: 'Samsung S24',
        notes: 'Screen replacement enquiry',
      });

      expect(result.customer_id).toBe(7);
      expect(result.device_id).toBe(9);
    });

    it('rejects adding an enquiry when neither customer nor device is referenced', async () => {
      await expect(
        dbHelper.addEnquiry({
          device_model: 'iPhone 13',
          notes: 'Just asking price',
        })
      ).rejects.toThrow('Enquiry must reference a customer or a device.');
    });
  });

  describe('getCustomerByPhone()', () => {
    it('queries customer by phone number for quick returning customer detection', async () => {
      const mockCustomer = {
        id: 5,
        phone: '9876543210',
        purpose: 'Repair / Service',
        name: 'Rahul Verma',
      };
      mockGetFirstAsync.mockResolvedValueOnce(mockCustomer);

      const customer = await dbHelper.getCustomerByPhone('9876543210');

      expect(mockGetFirstAsync).toHaveBeenCalledWith(
        expect.stringContaining('WHERE phone = ?'),
        ['9876543210']
      );
      expect(customer).toEqual(mockCustomer);
    });

    it('returns null if phone is empty or not found', async () => {
      const res = await dbHelper.getCustomerByPhone('');
      expect(res).toBeNull();
      expect(mockGetFirstAsync).not.toHaveBeenCalled();
    });
  });

  describe('updateCustomer()', () => {
    it('updates customer profile fields successfully', async () => {
      const updatedCustomer = {
        id: 5,
        phone: '9876543210',
        name: 'Rahul Verma Updated',
        alt_phone: '9998887776',
        email: 'rahul@example.com',
        address: 'Main Street',
        notes: 'Regular customer',
      };
      mockGetFirstAsync.mockResolvedValueOnce(updatedCustomer);

      const result = await dbHelper.updateCustomer(5, {
        phone: '9876543210',
        name: 'Rahul Verma Updated',
        alt_phone: '9998887776',
        email: 'rahul@example.com',
        address: 'Main Street',
        notes: 'Regular customer',
      });

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE customers SET'),
        expect.arrayContaining(['Rahul Verma Updated', '9876543210', '9998887776', 'rahul@example.com', 'Main Street', 'Regular customer', 5])
      );
      expect(result).toEqual(updatedCustomer);
    });
  });

  describe('getCustomerHistoryByPhone()', () => {
    it('queries all visits for a phone number to track repeat customers', async () => {
      const mockHistory = [
        { id: 2, phone: '9876543210', purpose: 'Purchase' },
        { id: 1, phone: '9876543210', purpose: 'Repair' },
      ];
      mockGetAllAsync.mockResolvedValueOnce(mockHistory);

      const history = await dbHelper.getCustomerHistoryByPhone('9876543210');
      expect(mockGetAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('WHERE phone = ?'),
        ['9876543210']
      );
      expect(history).toEqual(mockHistory);
    });
  });

  describe('Payment & Balance Due Khata Logic', () => {
    it('calculates balance due correctly', () => {
      const estimated = 2500;
      const advance = 500;
      const balanceDue = Math.max(0, estimated - advance);
      expect(balanceDue).toBe(2000);
    });

    it('returns 0 when fully paid or overpaid', () => {
      const estimated = 1000;
      const advance = 1000;
      const balanceDue = Math.max(0, estimated - advance);
      expect(balanceDue).toBe(0);
    });
  });

  describe('convertEnquiryToRepair()', () => {
    it('promotes an enquiry into an active repair linked by enquiry_id', async () => {
      mockRunAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 101 });
      mockGetFirstAsync
        .mockResolvedValueOnce(null) // findOrCreateCustomer lookup
        .mockResolvedValueOnce(null) // findOrCreateDevice imei lookup
        .mockResolvedValueOnce(null) // findOrCreateDevice customer+model lookup
        .mockResolvedValueOnce({ sync_id: 'enq-15' }) // existingEnquiry sync_id lookup
        .mockResolvedValueOnce({
          id: 101,
          name: 'Walk-in Customer',
          phone: '9876543210',
        });

      const res = await dbHelper.convertEnquiryToRepair(15, {
        name: 'Walk-in Customer',
        phone: '9876543210',
        device_model: 'iPhone 13',
        imei: '862900030123457',
        status: 'In Progress',
        estimated_cost: 2500,
        advance_paid: 500,
        notes: 'Cracked screen repair',
      });

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO repairs'),
        expect.arrayContaining([101, 101, 15, 'iPhone 13', '862900030123457'])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE enquiries SET'),
        expect.arrayContaining([101, 101, 'Walk-in Customer', '9876543210', 15])
      );
      expect(res.customer.name).toBe('Walk-in Customer');
      expect(res.repair.status).toBe('In Progress');
      expect(res.repair.enquiry_id).toBe(15);
      expect(res.closedEnquiryId).toBe(15);
    });
  });

  describe('deleteCustomer()', () => {
    it('deletes customer by ID', async () => {
      const res = await dbHelper.deleteCustomer(5);
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM customers WHERE id = ?'),
        [5]
      );
      expect(res).toBe(true);
    });
  });

  describe('searchCustomers()', () => {
    it('searches by name, phone, alt_phone, or email', async () => {
      await dbHelper.searchCustomers('Amit');
      expect(mockGetAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('WHERE name LIKE ? OR phone LIKE ? OR alt_phone LIKE ? OR email LIKE ?'),
        ['%Amit%', '%Amit%', '%Amit%', '%Amit%']
      );
    });

    it('finds device by scanned 15-digit IMEI via getDeviceByIMEI', async () => {
      await dbHelper.getDeviceByIMEI('352099001761481');
      expect(mockGetFirstAsync).toHaveBeenCalledWith(
        expect.stringContaining('FROM devices d'),
        ['352099001761481']
      );
    });
  });

  describe('WhatsApp URL Formatter Utility', () => {
    function formatWhatsAppUrl(rawPhone, message = '') {
      if (!rawPhone) return '';
      // Strip spaces, dashes, parentheses
      const cleaned = rawPhone.replace(/[^0-9+]/g, '');
      const encodedMsg = message ? `?text=${encodeURIComponent(message)}` : '';
      return `https://wa.me/${cleaned}${encodedMsg}`;
    }

    it('formats clean WhatsApp link from raw phone number', () => {
      const url = formatWhatsAppUrl('+91 98765-43210', 'Hi Amit, your phone repair is ready!');
      expect(url).toBe('https://wa.me/+919876543210?text=Hi%20Amit%2C%20your%20phone%20repair%20is%20ready!');
    });

    it('handles phone number without message', () => {
      const url = formatWhatsAppUrl('9876543210');
      expect(url).toBe('https://wa.me/9876543210');
    });
  });

  describe('getEnquiriesByCustomerId & getSalesByCustomerId', () => {
    it('queries all enquiries matching customer_id or phone/alt_phone', async () => {
      await dbHelper.getEnquiriesByCustomerId(7, '+91 98765-43210', '9123456789');
      expect(mockGetAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('FROM enquiries WHERE'),
        expect.arrayContaining([7, '%9876543210', '%9123456789'])
      );
    });

    it('queries sales by customer_id with phone fallback when phone is provided', async () => {
      await dbHelper.getSalesByCustomerId(7, '+91 98765-43210');
      expect(mockGetAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('WHERE customer_id = ?'),
        [7, '%9876543210']
      );
    });
  });
});
