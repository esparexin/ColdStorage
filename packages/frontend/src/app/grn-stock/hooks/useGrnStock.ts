import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Grn, GrnMergeInInfo, GrnSortDirection, GrnSortField, GrnStatus, GrnStatusCounts } from '@cold-storage/contracts';
import { buildGrnListQueryParams } from '@/app/grns/hooks/grnTabPersistence.helper';
import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';

const DEFAULT_STATUS_COUNTS: GrnStatusCounts = { all: 0, open: 0, closed: 0 };
export const GRN_STOCK_PAGE_SIZE = 20;

interface UseGrnStockParams {
  selectedFacilityId: string | null;
  canViewGrnStock: boolean;
}

export function useGrnStock({ selectedFacilityId, canViewGrnStock }: UseGrnStockParams) {
  const [grns, setGrns] = useState<Grn[]>([]);
  const [totalGrns, setTotalGrns] = useState(0);
  const [tabCounts, setTabCounts] = useState<GrnStatusCounts>(DEFAULT_STATUS_COUNTS);
  const [rawMergeInMap, setRawMergeInMap] = useState<Record<string, GrnMergeInInfo>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const beginRequest = useRequestGuard();

  const [searchTerm, setSearchTermRaw] = useState('');
  const [statusFilter, setStatusFilterRaw] = useState<'' | GrnStatus>('');
  const [sortBy, setSortByRaw] = useState<GrnSortField | null>(null);
  const [sortDir, setSortDirRaw] = useState<GrnSortDirection>('desc');
  const [page, setPage] = useState(1);

  const resetPageOnSearchCommit = useCallback(() => { setPage(1); }, []);
  const debouncedSearchTerm = useDebouncedValue(
    searchTerm.trim(), DEFAULT_SEARCH_DEBOUNCE_MS, resetPageOnSearchCommit,
  );

  const setSearchTerm = useCallback((v: string) => { setSearchTermRaw(v); }, []);
  const setStatusFilter = useCallback((s: '' | GrnStatus) => { setStatusFilterRaw(s); setPage(1); }, []);
  const handleSortChange = useCallback((colKey: string, dir: GrnSortDirection) => {
    setSortByRaw(colKey as GrnSortField);
    setSortDirRaw(dir);
    setPage(1);
  }, []);

  const fetchGrns = useCallback(async () => {
    if (!canViewGrnStock || !selectedFacilityId) {
      beginRequest();
      setGrns([]);
      setTotalGrns(0);
      setTabCounts(DEFAULT_STATUS_COUNTS);
      setRawMergeInMap({});
      setError(null);
      setLoading(false);
      return;
    }

    const isCurrent = beginRequest();
    setLoading(true);
    setError(null);
    try {
      const params = buildGrnListQueryParams({
        page, limit: GRN_STOCK_PAGE_SIZE, status: statusFilter || undefined,
        searchTerm: debouncedSearchTerm, sortBy: sortBy ?? undefined, sortDir: sortBy ? sortDir : undefined,
        includeStockMeta: true,
      });
      const data = await requestApiJson<{
        items?: Grn[]; total?: number; statusCounts?: GrnStatusCounts; mergeInMap?: Record<string, GrnMergeInInfo>;
      }>(`/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns?${params.toString()}`);
      if (!isCurrent()) return;
      setGrns(data.items ?? []);
      setTotalGrns(data.total ?? 0);
      if (data.statusCounts) setTabCounts(data.statusCounts);
      setRawMergeInMap(data.mergeInMap ?? {});
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : 'Error loading GRNs');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [selectedFacilityId, canViewGrnStock, page, statusFilter, debouncedSearchTerm, sortBy, sortDir, beginRequest]);

  useEffect(() => { setPage(1); }, [selectedFacilityId]);

  useEffect(() => {
    void fetchGrns();
    return () => { beginRequest(); };
  }, [fetchGrns, beginRequest]);

  const totalPages = Math.max(1, Math.ceil(totalGrns / GRN_STOCK_PAGE_SIZE));
  const mergeInMap = useMemo(() => new Map(Object.entries(rawMergeInMap)), [rawMergeInMap]);

  return {
    grns, loading, error, searchTerm, setSearchTerm, statusFilter, setStatusFilter,
    page: Math.min(page, totalPages), setPage, pageSize: GRN_STOCK_PAGE_SIZE, fetchGrns,
    filteredCount: totalGrns, tabCounts, totalPages, pagedGrns: grns, mergeInMap,
    sortBy: sortBy ?? 'date', sortDir: sortBy ? sortDir : 'desc', onSortChange: handleSortChange,
  };
}
