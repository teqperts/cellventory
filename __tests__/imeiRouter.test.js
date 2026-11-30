// __tests__/imeiRouter.test.js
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

describe('Smart Universal IMEI Router & Device Identifier', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('lookupIMEI()', () => {
    it('returns type: "empty" when imei is blank or falsy', async () => {
      const res = await dbHelper.lookupIMEI('');
      expect(res).toEqual({ type: 'empty' });
    });

    it('returns type: "inventory" when IMEI matches shop inventory stock', async () => {
      const mockItem = {
        id: 15,
        name: 'iPhone 13 128GB',
        brand: 'Apple',
        model: 'A2633',
        quantity: 2,
        selling_price: 49999,
        imei: '352099001761481',
      };

      // Mock getItemByIMEI returning item
      mockGetFirstAsync.mockResolvedValueOnce(mockItem);

      const res = await dbHelper.lookupIMEI('352099001761481');

      expect(res.type).toBe('inventory');
      expect(res.item).toEqual(mockItem);
      expect(mockGetFirstAsync).toHaveBeenCalledWith(
        expect.stringContaining('FROM items WHERE imei = ? OR notes LIKE ?'),
        ['352099001761481', '%352099001761481%']
      );
    });

    it('returns type: "customer" with device and history when IMEI matches an existing device', async () => {
      // 1. Inventory check returns null
      mockGetFirstAsync.mockResolvedValueOnce(null);

      // 2. Device check returns device
      const mockDevice = {
        id: 7,
        customer_id: 42,
        imei: '352099001761481',
        model: 'iPhone 13',
      };
      mockGetFirstAsync.mockResolvedValueOnce(mockDevice);

      // 3. getDeviceHistoryByIMEI returns repair + enquiry history
      const mockRepairHistory = [
        { id: 11, customer_id: 42, device_model: 'iPhone 13', imei: '352099001761481', record_type: 'repair' },
      ];
      const mockEnquiryHistory = [
        { id: 30, customer_name: 'Vikram Singh', customer_phone: '9876543210', imei: '352099001761481', record_type: 'enquiry' },
      ];
      mockGetAllAsync
        .mockResolvedValueOnce(mockRepairHistory)
        .mockResolvedValueOnce(mockEnquiryHistory);

      // 4. Customer lookup by device.customer_id
      const mockCustomer = {
        id: 42,
        name: 'Vikram Singh',
        phone: '9876543210',
      };
      mockGetFirstAsync.mockResolvedValueOnce(mockCustomer);

      const res = await dbHelper.lookupIMEI('352099001761481');

      expect(res.type).toBe('customer');
      expect(res.device).toEqual(mockDevice);
      expect(res.customer).toEqual(mockCustomer);
      expect(res.history).toHaveLength(2);
    });

    it('returns type: "new" when IMEI does not exist in inventory or customers', async () => {
      // 1. Inventory check returns null
      mockGetFirstAsync.mockResolvedValueOnce(null);
      // 2. Customer check returns null
      mockGetFirstAsync.mockResolvedValueOnce(null);

      const res = await dbHelper.lookupIMEI('862900030123457');

      expect(res.type).toBe('new');
      expect(res.imei).toBe('862900030123457');
    });
  });

  describe('getDeviceHistoryByIMEI()', () => {
    it('queries repairs and enquiries for a specific IMEI ordered by id DESC', async () => {
      const mockRepairs = [{ id: 10, imei: '352099001761481', record_type: 'repair' }];
      const mockEnquiries = [{ id: 4, imei: '352099001761481', record_type: 'enquiry' }];
      mockGetAllAsync
        .mockResolvedValueOnce(mockRepairs)
        .mockResolvedValueOnce(mockEnquiries);

      const history = await dbHelper.getDeviceHistoryByIMEI('352099001761481');

      expect(mockGetAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('FROM repairs r'),
        ['352099001761481']
      );
      expect(mockGetAllAsync).toHaveBeenCalledWith(
        expect.stringContaining('FROM enquiries e'),
        ['352099001761481']
      );
      expect(history).toEqual([...mockRepairs, ...mockEnquiries]);
    });

    it('returns empty array when imei is blank', async () => {
      const history = await dbHelper.getDeviceHistoryByIMEI('');
      expect(history).toEqual([]);
      expect(mockGetAllAsync).not.toHaveBeenCalled();
    });
  });
});
