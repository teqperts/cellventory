// __tests__/enhancements.test.js
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as dbHelper from '../database/Helper';
import { buildCustomerPaymentHistory, buildUnifiedCustomers } from '../utils/customers';
import { filterAndSortInventory, getItemLowStockThreshold } from '../utils/inventory';
import {
  DEFAULT_TEMPLATES,
  getMessageTemplates,
  renderMessageTemplate,
  saveMessageTemplates,
} from '../utils/messageTemplates';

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

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

describe('P0–P3 Enhancements & New Features', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRunAsync.mockResolvedValue({ lastInsertRowId: 1, changes: 1 });
    mockGetAllAsync.mockResolvedValue([]);
    mockGetFirstAsync.mockResolvedValue(null);
  });

  describe('P0: Repair Delivery Payment & Khata Settlement', () => {
    it('delivers repair on Khata without inflating advance_paid', async () => {
      mockGetFirstAsync
        .mockResolvedValueOnce({
          id: 10,
          customer_id: 3,
          device_model: 'iPhone 14',
          estimated_cost: 4000,
          advance_paid: 1000,
          sync_id: 'rep-10',
        })
        .mockResolvedValueOnce({
          id: 10,
          customer_id: 3,
          status: 'Delivered',
          payment_mode: 'Khata',
          estimated_cost: 4000,
          advance_paid: 1000,
        });

      const updated = await dbHelper.deliverRepairWithPayment(10, {
        collectedAmount: 0,
        paymentMode: 'Khata',
      });

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining("status = 'Delivered'"),
        [1000, 'Khata', expect.any(String), expect.any(String), 'local', 10]
      );
      expect(mockRunAsync).not.toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO customer_payments'),
        expect.anything()
      );
      expect(updated.payment_mode).toBe('Khata');
    });

    it('records customer payment and increments repair advance_paid when repair_id provided', async () => {
      mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 55, changes: 1 });
      mockGetFirstAsync.mockResolvedValueOnce({ sync_id: 'rep-10' });

      const payment = await dbHelper.recordCustomerPayment({
        customer_id: 3,
        repair_id: 10,
        amount: 1500,
        payment_mode: 'UPI',
        notes: 'Balance cleared',
      });

      expect(payment.id).toBe(55);
      expect(payment.amount).toBe(1500);
      expect(payment.payment_mode).toBe('UPI');
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO customer_payments'),
        expect.arrayContaining([3, 10, null, 1500, 'UPI', 'Balance cleared'])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE repairs SET advance_paid = COALESCE(advance_paid, 0) + ?'),
        [1500, expect.any(String), expect.any(String), 'local', 10]
      );
    });

    it('includes Khata sales and settlements in unified customer balances and payment history', () => {
      const customers = [{ id: 1, name: 'Karan', phone: '9876543210' }];
      const repairs = [
        {
          id: 21,
          customer_id: 1,
          device_model: 'Pixel 7',
          estimated_cost: 2000,
          advance_paid: 500,
          status: 'Delivered',
          payment_mode: 'Khata',
        },
      ];
      const sales = [
        {
          id: 31,
          customer_id: 1,
          item_name: 'Tempered Glass',
          quantity: 2,
          sold_price: 300,
          payment_mode: 'Khata',
          status: 'Completed',
        },
      ];
      const payments = [
        {
          id: 41,
          customer_id: 1,
          repair_id: null,
          amount: 200,
          payment_mode: 'Cash',
          created_at: '2026-12-05T10:00:00.000Z',
        },
      ];

      const unified = buildUnifiedCustomers(customers, repairs, sales, [], '2026-12-05', payments);
      // Repair balance = 2000 - 500 = 1500; Khata sales = 600 - 200 = 400 -> Total 1900
      expect(unified[0].balanceDue).toBe(1900);

      const history = buildCustomerPaymentHistory(repairs, sales, payments);
      expect(history.totalRepairDue).toBe(1500);
      expect(history.khataSalesDue).toBe(400);
      expect(history.totalBalanceDue).toBe(1900);
    });

    it('closes enquiry with reason', async () => {
      mockGetFirstAsync.mockResolvedValueOnce({
        id: 8,
        status: 'Closed',
        closed_reason: 'Price too high',
        sync_id: 'enq-8',
      });

      const closed = await dbHelper.closeEnquiry(8, 'Price too high');
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining("status = 'Closed'"),
        [expect.any(String), 'Price too high', expect.any(String), expect.any(String), 'local', 8]
      );
      expect(closed.closed_reason).toBe('Price too high');
    });
  });

  describe('P1: Repair Parts, Multi-Item Sale, Returns & Reports', () => {
    it('attaches spare part to repair, deducts stock, and logs inventory movement', async () => {
      mockGetFirstAsync
        .mockResolvedValueOnce({
          id: 7,
          name: 'iPhone 13 OLED',
          quantity: 5,
          cost_price: 3000,
          selling_price: 5500,
          sync_id: 'item-7',
        })
        .mockResolvedValueOnce({ id: 12, sync_id: 'rep-12' });
      mockRunAsync.mockResolvedValueOnce({ lastInsertRowId: 91, changes: 1 });

      const part = await dbHelper.addRepairPart({
        repair_id: 12,
        item_id: 7,
        quantity: 1,
        unit_price: 5500,
        addToEstimate: true,
      });

      expect(part.id).toBe(91);
      expect(part.unit_cost).toBe(3000);
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO repair_parts'),
        expect.arrayContaining([12, 7, 'iPhone 13 OLED', 1, 3000, 5500])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE items SET quantity = quantity - ?'),
        [1, expect.any(String), 'local', 7]
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE repairs SET estimated_cost = COALESCE(estimated_cost, 0) + ?'),
        [5500, expect.any(String), expect.any(String), 'local', 12]
      );
    });

    it('records a multi-item bill with pro-rated discount and bill_id', async () => {
      mockGetFirstAsync
        .mockResolvedValueOnce({ id: 1, name: 'Phone Case', quantity: 10, sync_id: 'item-1' })
        .mockResolvedValueOnce({ id: 2, name: 'Charger', quantity: 5, sync_id: 'item-2' });
      mockRunAsync
        .mockResolvedValueOnce({ lastInsertRowId: 101, changes: 1 }) // sale 1
        .mockResolvedValueOnce({ changes: 1 }) // bill_id update 1
        .mockResolvedValueOnce({ lastInsertRowId: 1, changes: 1 }) // sync outbox
        .mockResolvedValueOnce({ changes: 1 }) // item 1 qty
        .mockResolvedValueOnce({ lastInsertRowId: 1, changes: 1 }) // sync outbox
        .mockResolvedValueOnce({ lastInsertRowId: 1, changes: 1 }) // movement 1
        .mockResolvedValueOnce({ lastInsertRowId: 1, changes: 1 }) // sync outbox
        .mockResolvedValueOnce({ lastInsertRowId: 102, changes: 1 }); // sale 2

      const result = await dbHelper.recordMultiItemSale({
        cartItems: [
          { item_id: 1, item_name: 'Phone Case', quantity: 1, cost_price: 100, sold_price: 300 },
          { item_id: 2, item_name: 'Charger', quantity: 1, cost_price: 400, sold_price: 700 },
        ],
        payment_mode: 'UPI',
        discount: 100,
      });

      expect(result.billId).toMatch(/^INV-/);
      expect(result.grossSubtotal).toBe(1000);
      expect(result.discount).toBe(100);
      expect(result.netTotal).toBe(900);
      expect(result.sales).toHaveLength(2);
    });

    it('voids/returns a sale and restores item stock', async () => {
      mockGetFirstAsync
        .mockResolvedValueOnce({
          id: 50,
          item_id: 5,
          quantity: 2,
          status: 'Completed',
          notes: '',
          sync_id: 'sale-50',
        })
        .mockResolvedValueOnce({ id: 5, name: 'Earbuds', quantity: 3, sync_id: 'item-5' })
        .mockResolvedValueOnce(null); // no linked item_unit

      await dbHelper.returnOrVoidSale(50, 'Defective');

      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE sales SET status = 'Returned'"),
        expect.arrayContaining(['Returned: Defective', 50])
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE items SET quantity = quantity + ?'),
        [2, expect.any(String), 'local', 5]
      );
      expect(mockRunAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO inventory_movements'),
        expect.arrayContaining([5, 'Earbuds', 'return', 2, 3, 5, 'sale_return', 50])
      );
    });

    it('computes sales and profit report excluding returned sales', async () => {
      mockGetAllAsync
        .mockResolvedValueOnce([
          { id: 1, quantity: 2, cost_price: 200, sold_price: 350, payment_mode: 'Cash', status: 'Completed' },
          { id: 2, quantity: 1, cost_price: 500, sold_price: 800, payment_mode: 'UPI', status: 'Returned' },
        ])
        .mockResolvedValueOnce([
          { id: 1, repair_id: 9, amount: 1200, payment_mode: 'UPI' },
        ])
        .mockResolvedValueOnce([{ id: 9, estimated_cost: 1200, advance_paid: 1200 }])
        .mockResolvedValueOnce([{ id: 1, quantity: 1, unit_cost: 400 }]);

      const report = await dbHelper.getSalesAndProfitReport();
      // Sales: 2 * 350 = 700 (cost 400), Repairs: 1200 (parts cost 400) -> Rev 1900, Cost 800, Profit 1100
      expect(report.summary.salesRevenue).toBe(700);
      expect(report.summary.totalRepairRevenue).toBe(1200);
      expect(report.summary.totalRevenue).toBe(1900);
      expect(report.summary.grossProfit).toBe(1100);
      expect(report.summary.byMode.Cash).toBe(700);
      expect(report.summary.byMode.UPI).toBe(1200);
      expect(report.summary.returnedSalesCount).toBe(1);
    });
  });

  describe('P2 & P3: Custom Min Stock Thresholds & Message Templates', () => {
    it('evaluates per-item min_stock thresholds in inventory filtering', () => {
      const items = [
        { id: 1, name: 'iPhone 15', category: 'Mobile', quantity: 3, min_stock: 2 },
        { id: 2, name: 'Tempered Glass', category: 'Accessory', quantity: 12, min_stock: 15 },
      ];
      expect(getItemLowStockThreshold(items[0])).toBe(2);
      expect(getItemLowStockThreshold(items[1])).toBe(15);

      const lowStock = filterAndSortInventory(items, { category: 'Low Stock' });
      expect(lowStock.map((i) => i.id)).toEqual([2]);
    });

    it('loads, saves, and renders WhatsApp message templates', async () => {
      AsyncStorage.getItem.mockResolvedValueOnce(null);
      const defaults = await getMessageTemplates();
      expect(defaults.ready).toBe(DEFAULT_TEMPLATES.ready);

      await saveMessageTemplates({ ready: 'Hi {customer}, {device} is ready at {shop}!' });
      expect(AsyncStorage.setItem).toHaveBeenCalled();

      const msg = renderMessageTemplate('Hi {customer}, balance {amount} at {shop}.', {
        customer: 'Ravi',
        amount: '₹500',
        shop: 'Teqperts',
      });
      expect(msg).toBe('Hi Ravi, balance ₹500 at Teqperts.');
    });
  });
});
