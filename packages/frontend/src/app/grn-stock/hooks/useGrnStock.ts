import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Grn, GrnStatus } from '@cold-storage/contracts';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { fetchAllFacilityGrns } from '@/lib/fetch-facility-grns';

interface UseGrnStockParams {
  selectedFacilityId: string | null;
  canViewGrnStock: boolean;
}

export function useGrnStock({ selectedFacilityId, canViewGrnStock }: UseGrnStockParams) {
  const [grns, setGrns] = useState<Grn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const beginRequest = useRequestGuard();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | GrnStatus>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const fetchGrns = useCallback(async () => {
    if (!canViewGrnStock || !selectedFacilityId) {
      beginRequest();
      setGrns([]);
      setError(null);
      setLoading(false);
      return;
    }

    const isCurrent = beginRequest();
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAllFacilityGrns(selectedFacilityId);
      if (!isCurrent()) return;
      if (!result.ok) {
        throw new Error(result.error);
      }
      setGrns(result.items);
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : 'Error loading GRNs');
    } finally {
      if (isCurrent()) {
        setLoading(false);
      }
    }
  }, [selectedFacilityId, canViewGrnStock, beginRequest]);

  useEffect(() => {
    void fetchGrns();
    setPage(1);
    return () => {
      beginRequest();
    };
  }, [fetchGrns, beginRequest]);

  const filteredGrns = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return grns.filter((g) => {
      if (statusFilter && g.status !== statusFilter) return false;
      if (!term) return true;
      return (
        g.grnNumber.toLowerCase().includes(term) ||
        g.customerName.toLowerCase().includes(term) ||
        g.commodityName.toLowerCase().includes(term) ||
        g.chamber.toLowerCase().includes(term) ||
        (Boolean(g.gpNumber) && g.gpNumber!.toLowerCase().includes(term))
      );
    });
  }, [grns, searchTerm, statusFilter]);

  const tabCounts = useMemo(() => {
    let open = 0;
    let closed = 0;
    for (const g of grns) {
      if (g.status === 'CLOSED') closed++;
      else open++;
    }
    return { all: grns.length, open, closed };
  }, [grns]);

  const totalPages = Math.max(1, Math.ceil(filteredGrns.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedGrns = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredGrns.slice(start, start + pageSize);
  }, [filteredGrns, safePage, pageSize]);

  const mergeInMap = useMemo(() => {
    const map = new Map<string, { sourceNumbers: string[]; date: string | Date | null }>();
    for (const g of grns) {
      const targetNumber = g.mergedIntoGrnNumber;
      const targetId = g.mergedIntoGrnId;
      if (!targetNumber && !targetId) continue;

      const match = g.remarks?.match(/on\s+(\d{4}-\d{2}-\d{2})/);
      const dateVal = match?.[1] ?? g.updatedAt ?? null;

      const keys = [targetNumber, targetId].filter(Boolean) as string[];
      for (const k of keys) {
        const existing = map.get(k) || { sourceNumbers: [], date: dateVal };
        if (!existing.sourceNumbers.includes(g.grnNumber)) {
          existing.sourceNumbers.push(g.grnNumber);
        }
        if (!existing.date && dateVal) {
          existing.date = dateVal;
        }
        map.set(k, existing);
      }
    }
    return map;
  }, [grns]);

  return {
    grns,
    loading,
    error,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    page: safePage,
    setPage,
    pageSize,
    fetchGrns,
    filteredGrns,
    tabCounts,
    totalPages,
    pagedGrns,
    mergeInMap,
  };
}
