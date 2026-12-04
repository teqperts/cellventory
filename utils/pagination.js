import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * Pure helper to slice an array for incremental pagination and compute UI counts.
 */
export function paginateItems(items = [], visibleCount = 10, pageSize = 10) {
  const safeList = Array.isArray(items) ? items : [];
  const safePageSize = Math.max(1, Number(pageSize) || 10);
  const safeVisible = Math.max(safePageSize, Number(visibleCount) || safePageSize);
  const totalCount = safeList.length;
  const visibleItems = safeList.slice(0, safeVisible);
  const remainingCount = Math.max(0, totalCount - visibleItems.length);
  const nextBatchCount = Math.min(safePageSize, remainingCount);

  return {
    visibleItems,
    totalCount,
    visibleCount: visibleItems.length,
    remainingCount,
    nextBatchCount,
    isExpanded: visibleItems.length > safePageSize,
    hasMore: remainingCount > 0,
  };
}

/**
 * React hook for incremental "Load Next N" pagination with automatic reset on dependency changes.
 */
export function usePagination(items = [], { pageSize = 10, resetDeps = [] } = {}) {
  const safePageSize = Math.max(1, Number(pageSize) || 10);
  const [visibleCount, setVisibleCount] = useState(safePageSize);

  useEffect(() => {
    setVisibleCount(safePageSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safePageSize, ...resetDeps]);

  const loadMore = useCallback(() => {
    setVisibleCount((prev) => prev + safePageSize);
  }, [safePageSize]);

  const reset = useCallback(() => {
    setVisibleCount(safePageSize);
  }, [safePageSize]);

  const result = useMemo(
    () => paginateItems(items, visibleCount, safePageSize),
    [items, visibleCount, safePageSize]
  );

  return {
    ...result,
    pageSize: safePageSize,
    loadMore,
    reset,
  };
}
