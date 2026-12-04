import { filterAndSortInventory } from '../utils/inventory';

describe('inventory search & filtering', () => {
  const sampleItems = [
    {
      id: 1,
      name: 'OLED Display Assembly',
      brand: 'Apple',
      model: 'iPhone 13',
      category: 'Screens',
      part_type: 'Original',
      imei: '356789012345678',
      notes: 'TrueTone supported',
      quantity: 4,
      selling_price: 6500,
    },
    {
      id: 2,
      name: 'High Capacity Battery',
      brand: 'Samsung',
      model: 'Galaxy S22',
      category: 'Batteries',
      part_type: 'OEM',
      notes: 'With adhesive strip',
      quantity: 0,
      selling_price: 1800,
    },
    {
      id: 3,
      name: 'Tempered Glass',
      brand: 'Apple',
      model: 'iPhone 13',
      category: 'Accessories',
      part_type: '9D',
      quantity: 25,
      selling_price: 250,
    },
  ];

  it('supports multi-token queries across brand, model, name, and part_type', () => {
    const res = filterAndSortInventory(sampleItems, { search: 'iphone 13 screen' });
    expect(res.map((i) => i.id)).toEqual([1]);
    expect(res[0]._matchReason).toBeTruthy();
  });

  it('matches notes, part_type, and normalized IMEI prefix', () => {
    expect(filterAndSortInventory(sampleItems, { search: 'TrueTone' }).map((i) => i.id)).toEqual([1]);
    expect(filterAndSortInventory(sampleItems, { search: 'OEM' }).map((i) => i.id)).toEqual([2]);
    expect(filterAndSortInventory(sampleItems, { search: 'imei:356789' }).map((i) => i.id)).toEqual([1]);
  });

  it('supports low stock and out of stock search intents', () => {
    expect(filterAndSortInventory(sampleItems, { search: 'low stock' }).map((i) => i.id)).toEqual([1]);
    expect(filterAndSortInventory(sampleItems, { search: 'out of stock' }).map((i) => i.id)).toEqual([2]);
  });

  it('respects category and brand filters alongside search', () => {
    expect(
      filterAndSortInventory(sampleItems, {
        search: 'iPhone 13',
        category: 'Accessories',
      }).map((i) => i.id)
    ).toEqual([3]);
  });
});
