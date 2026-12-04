import { parseSearchQuery, scoreAndRankResults } from '../utils/universalSearch';
import * as dbHelper from '../database/Helper';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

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

describe('Universal Search Engine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('parseSearchQuery()', () => {
    it('parses multi-word tokens and normalizes digits', () => {
      const parsed = parseSearchQuery('iPhone 13 Screen');
      expect(parsed.tokens).toEqual(['iphone', '13', 'screen']);
      expect(parsed.digitsOnly).toBe('13');
      expect(parsed.tokenId).toBeNull();
    });

    it('parses #token repair ID syntax', () => {
      const parsed = parseSearchQuery('#42');
      expect(parsed.tokenId).toBe(42);
    });

    it('parses scope and field prefixes like imei: and sale:', () => {
      const imeiParsed = parseSearchQuery('imei:356789012345678');
      expect(imeiParsed.fieldHint).toBe('imei');
      expect(imeiParsed.digitsOnly).toBe('356789012345678');

      const saleParsed = parseSearchQuery('sale:charger');
      expect(saleParsed.inferredScope).toBe('sales');
      expect(saleParsed.tokens).toEqual(['charger']);
    });
  });

  describe('scoreAndRankResults() priority ordering', () => {
    it('prioritizes Open Repairs and Open Enquiries ahead of Customers, Inventory, Devices, Sales, and Closed records', () => {
      const parsed = parseSearchQuery('iphone');
      const ranked = scoreAndRankResults(
        {
          sales: [{ id: 1, item_name: 'iPhone Case', customer_name: 'Amit', sold_price: 500 }],
          devices: [{ id: 2, brand: 'Apple', model: 'iPhone 14', imei: '111222333444555' }],
          items: [{ id: 3, name: 'iPhone 13 Screen', brand: 'Apple', model: 'iPhone 13', quantity: 5 }],
          customers: [{ id: 4, name: 'iPhone Buyer', phone: '9876543210' }],
          enquiries: [
            { id: 5, customer_name: 'Closed Enq', device_model: 'iPhone 11', status: 'Converted', closed_at: '2026-12-01' },
            { id: 6, customer_name: 'Open Enq', device_model: 'iPhone 12', status: 'Open', closed_at: null },
          ],
          repairs: [
            { id: 7, customer_name: 'Delivered Job', device_model: 'iPhone X', status: 'Delivered' },
            { id: 8, customer_name: 'Active Job', device_model: 'iPhone 15', status: 'In Progress' },
          ],
        },
        parsed
      );

      const order = ranked.map((r) => `${r.entityType}:${r.data.id}`);
      expect(order[0]).toBe('repairs:8'); // Open Repair first
      expect(order[1]).toBe('enquiries:6'); // Open Enquiry second
      expect(order.indexOf('customers:4')).toBeLessThan(order.indexOf('items:3'));
      expect(order.indexOf('items:3')).toBeLessThan(order.indexOf('devices:2'));
      expect(order.indexOf('devices:2')).toBeLessThan(order.indexOf('sales:1'));
      expect(order.indexOf('sales:1')).toBeLessThan(order.indexOf('repairs:7'));
      expect(order.indexOf('repairs:7')).toBeLessThan(order.indexOf('enquiries:5'));
    });
  });

  describe('universalSearch() in Helper.js', () => {
    it('queries all 6 tables including sales and returns counts and priority-ranked results', async () => {
      mockGetAllAsync
        .mockResolvedValueOnce([{ id: 10, customer_name: 'Rahul', device_model: 'Pixel 8', status: 'In Progress' }]) // repairs
        .mockResolvedValueOnce([{ id: 11, customer_name: 'Rahul', device_model: 'Pixel 7', status: 'Open', closed_at: null }]) // enquiries
        .mockResolvedValueOnce([{ id: 12, name: 'Rahul Sharma', phone: '9876543210' }]) // customers
        .mockResolvedValueOnce([{ id: 13, name: 'Pixel Rahul Case', brand: 'Google', model: 'Pixel', quantity: 4 }]) // items
        .mockResolvedValueOnce([{ id: 14, model: 'Pixel 8', customer_name: 'Rahul', imei: '999888777666555' }]) // devices
        .mockResolvedValueOnce([{ id: 15, item_name: 'USB Cable', customer_name: 'Rahul', sold_price: 299 }]); // sales

      const res = await dbHelper.universalSearch('Rahul', { scope: 'all' });

      expect(res.counts).toEqual({
        all: 6,
        repairs: 1,
        enquiries: 1,
        customers: 1,
        items: 1,
        devices: 1,
        sales: 1,
      });
      expect(res.results.length).toBe(6);
      expect(res.results[0].entityType).toBe('repairs');
      expect(res.results[1].entityType).toBe('enquiries');
      expect(res.results[5].entityType).toBe('sales');
    });

    it('filters results when a specific scope is selected while keeping full counts', async () => {
      mockGetAllAsync
        .mockResolvedValueOnce([{ id: 10, customer_name: 'Rahul', device_model: 'Pixel 8', status: 'In Progress' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 15, item_name: 'USB Cable', customer_name: 'Rahul', sold_price: 299 }]);

      const res = await dbHelper.universalSearch('Rahul', { scope: 'sales' });

      expect(res.counts.all).toBe(2);
      expect(res.counts.sales).toBe(1);
      expect(res.results).toHaveLength(1);
      expect(res.results[0].entityType).toBe('sales');
    });

    it('detects overdue status intent in parseSearchQuery and scoreAndRankResults', () => {
      const parsed = parseSearchQuery('overdue');
      expect(parsed.statusIntent).toBe('overdue_repairs');

      const ranked = scoreAndRankResults(
        {
          repairs: [
            { id: 1, customer_name: 'Amit', device_model: 'Pixel 7', status: 'In Progress', delivery_date: '2020-01-01' },
            { id: 2, customer_name: 'Neha', device_model: 'iPhone 14', status: 'Delivered', delivery_date: '2020-01-01' },
          ],
        },
        parsed
      );
      expect(ranked).toHaveLength(1);
      expect(ranked[0].data.id).toBe(1);
      expect(ranked[0].matchReason).toBe('Overdue Repair');
    });
  });
});
