import { useCallback, useEffect, useState } from 'react';
import type { Grn, GrnSortDirection, GrnSortField, GrnStatus, LoanStatus } from '@cold-storage/contracts';
import { buildGrnListQueryParams } from '@/app/grns/hooks/grnTabPersistence.helper';
import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';
import { type BondStatusFilter } from './bondsFilter.helper';

export const BONDS_PAGE_SIZE = 20;

export function useBonds(selectedFacilityId: string | null) {
  const [grns, setGrns] = useState<Grn[]>([]);
  const [totalBonds, setTotalBonds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTermRaw] = useState('');
  const [statusFilter, setStatusFilterRaw] = useState<BondStatusFilter>('');
  const [sortBy, setSortByRaw] = useState<GrnSortField | null>(null);
  const [sortDir, setSortDirRaw] = useState<GrnSortDirection>('desc');
  const [page, setPage] = useState(1);
  const [selectedGrn, setSelectedGrn] = useState<Grn | null>(null);
  const beginRequest = useRequestGuard();

  const resetPageOnSearchCommit = useCallback(() => { setPage(1); }, []);
  const debouncedSearchTerm = useDebouncedValue(
    searchTerm.trim(), DEFAULT_SEARCH_DEBOUNCE_MS, resetPageOnSearchCommit,
  );

  const setSearchTerm = useCallback((v: string) => { setSearchTermRaw(v); }, []);
  const setStatusFilter = useCallback((v: BondStatusFilter) => { setStatusFilterRaw(v); setPage(1); }, []);
  const handleSortChange = useCallback((colKey: string, dir: GrnSortDirection) => {
    setSortByRaw(colKey as GrnSortField);
    setSortDirRaw(dir);
    setPage(1);
  }, []);

  const resetFilters = useCallback(() => {
    setSearchTermRaw('');
    setStatusFilterRaw('');
    setPage(1);
  }, []);

  const fetchBonds = useCallback(async () => {
    if (!selectedFacilityId) {
      beginRequest();
      setGrns([]);
      setTotalBonds(0);
      setError(null);
      setLoading(false);
      return;
    }

    const isCurrent = beginRequest();
    setLoading(true);
    setError(null);
    try {
      const loanStatus: LoanStatus | undefined =
        statusFilter === 'LOAN_ACTIVE' ? 'TAKEN' : statusFilter === 'LOAN_CLEARED' ? 'CLEARED' : undefined;
      const status: GrnStatus | undefined =
        statusFilter === 'OPEN' || statusFilter === 'CLOSED' ? statusFilter : undefined;

      const params = buildGrnListQueryParams({
        page, limit: BONDS_PAGE_SIZE, isBondForLoan: true, loanStatus, status,
        searchTerm: debouncedSearchTerm, sortBy: sortBy ?? undefined, sortDir: sortBy ? sortDir : undefined,
      });
      const data = await requestApiJson<{ items?: Grn[]; total?: number }>(
        `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns?${params.toString()}`,
      );
      if (!isCurrent()) return;
      setGrns(data.items ?? []);
      setTotalBonds(data.total ?? 0);
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : 'Error loading bonds');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [selectedFacilityId, page, statusFilter, debouncedSearchTerm, sortBy, sortDir, beginRequest]);

  useEffect(() => {
    setPage(1);
    setSelectedGrn(null);
  }, [selectedFacilityId]);

  useEffect(() => {
    void fetchBonds();
    return () => { beginRequest(); };
  }, [fetchBonds, beginRequest]);

  const totalPages = Math.max(1, Math.ceil(totalBonds / BONDS_PAGE_SIZE));

  return {
    loading, error, searchTerm, setSearchTerm, statusFilter, setStatusFilter,
    resetFilters, page: Math.min(page, totalPages), setPage, pageSize: BONDS_PAGE_SIZE,
    totalBonds, totalPages, pagedGrns: grns, selectedGrn, setSelectedGrn,
    sortBy: sortBy ?? 'date', sortDir: sortBy ? sortDir : 'desc', onSortChange: handleSortChange,
  };
}
