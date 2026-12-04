import { paginateItems } from '../utils/pagination';

describe('paginateItems', () => {
  const sample = Array.from({ length: 23 }, (_, i) => ({ id: i + 1 }));

  it('handles empty or non-array inputs safely', () => {
    expect(paginateItems([], 10, 10)).toEqual({
      visibleItems: [],
      totalCount: 0,
      visibleCount: 0,
      remainingCount: 0,
      nextBatchCount: 0,
      isExpanded: false,
      hasMore: false,
    });

    expect(paginateItems(null, 10, 10).visibleItems).toEqual([]);
  });

  it('returns all items without pagination when totalCount <= pageSize', () => {
    const small = sample.slice(0, 7);
    const result = paginateItems(small, 10, 10);

    expect(result.visibleItems).toHaveLength(7);
    expect(result.totalCount).toBe(7);
    expect(result.visibleCount).toBe(7);
    expect(result.remainingCount).toBe(0);
    expect(result.nextBatchCount).toBe(0);
    expect(result.isExpanded).toBe(false);
    expect(result.hasMore).toBe(false);
  });

  it('slices to pageSize on initial page and reports remaining/nextBatchCount', () => {
    const result = paginateItems(sample, 10, 10);

    expect(result.visibleItems).toHaveLength(10);
    expect(result.visibleItems[0]).toEqual({ id: 1 });
    expect(result.visibleItems[9]).toEqual({ id: 10 });
    expect(result.totalCount).toBe(23);
    expect(result.visibleCount).toBe(10);
    expect(result.remainingCount).toBe(13);
    expect(result.nextBatchCount).toBe(10);
    expect(result.isExpanded).toBe(false);
    expect(result.hasMore).toBe(true);
  });

  it('marks isExpanded=true after loading more and caps nextBatchCount to remaining', () => {
    const result = paginateItems(sample, 20, 10);

    expect(result.visibleItems).toHaveLength(20);
    expect(result.remainingCount).toBe(3);
    expect(result.nextBatchCount).toBe(3);
    expect(result.isExpanded).toBe(true);
    expect(result.hasMore).toBe(true);
  });

  it('clamps visibleCount when exceeding totalCount', () => {
    const result = paginateItems(sample, 30, 10);

    expect(result.visibleItems).toHaveLength(23);
    expect(result.visibleCount).toBe(23);
    expect(result.remainingCount).toBe(0);
    expect(result.nextBatchCount).toBe(0);
    expect(result.isExpanded).toBe(true);
    expect(result.hasMore).toBe(false);
  });

  it('supports custom pageSize (e.g. 5 for embedded lists)', () => {
    const list = sample.slice(0, 8);
    const page1 = paginateItems(list, 5, 5);
    expect(page1.visibleCount).toBe(5);
    expect(page1.remainingCount).toBe(3);
    expect(page1.nextBatchCount).toBe(3);
    expect(page1.isExpanded).toBe(false);

    const page2 = paginateItems(list, 10, 5);
    expect(page2.visibleCount).toBe(8);
    expect(page2.remainingCount).toBe(0);
    expect(page2.isExpanded).toBe(true);
    expect(page2.hasMore).toBe(false);
  });
});
