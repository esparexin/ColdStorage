import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Commodity, Customer, Grn, GrnSortDirection, GrnSortField } from '@cold-storage/contracts';
import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { cachedRequestWithAuth } from '@/lib/api-cache';
import { requestApiJson } from '@/lib/api-response';
import {
  type GrnProfileTab, type GrnStatusTab, type GrnTabCounts, DEFAULT_GRN_TAB_COUNTS,
  buildGrnListQueryParams, ensureGrnTabInUrl, parseGrnTabFromSearch,
  resolveInitialGrnSearch, resolveInitialGrnTab, syncGrnTabToLocation,
} from './grnTabPersistence.helper';

export type { GrnProfileTab, GrnStatusTab, GrnTabCounts };

export const GRN_PAGE_SIZE = 20;

export function useGrns(
  selectedFacilityId: string | null,
  availableFacilities: Array<{ id: string; name: string }>,
) {
  const [grns, setGrns] = useState<Grn[]>([]);
  const [totalGrns, setTotalGrns] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const beginRequest = useRequestGuard();
  const countsLoadedFacilityRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tabCounts, setTabCounts] = useState<GrnTabCounts>(DEFAULT_GRN_TAB_COUNTS);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [commodities, setCommodities] = useState<Commodity[]>([]);

  const [searchTerm, setSearchTermRaw] = useState(() => resolveInitialGrnSearch());
  const [statusFilter, setStatusFilterRaw] = useState<GrnProfileTab>(() => resolveInitialGrnTab());
  const [customerFilter, setCustomerFilterRaw] = useState('');
  const [commodityFilter, setCommodityFilterRaw] = useState('');
  const [sortBy, setSortByRaw] = useState<GrnSortField | null>(null);
  const [sortDir, setSortDirRaw] = useState<GrnSortDirection>('desc');

  const resetPageOnSearchCommit = useCallback(() => { setPage(1); }, []);
  const debouncedSearchTerm = useDebouncedValue(searchTerm.trim(), DEFAULT_SEARCH_DEBOUNCE_MS, resetPageOnSearchCommit);
  // Input updates immediately; page resets atomically when the debounced query commits.
  const setSearchTerm = useCallback((v: string) => { setSearchTermRaw(v); }, []);
  const setStatusFilter = useCallback((v: GrnProfileTab) => {
    setStatusFilterRaw(v); setPage(1); syncGrnTabToLocation(v);
  }, []);
  const setCustomerFilter = useCallback((v: string) => { setCustomerFilterRaw(v); setPage(1); }, []);
  const setCommodityFilter = useCallback((v: string) => { setCommodityFilterRaw(v); setPage(1); }, []);
  const handleSortChange = useCallback((colKey: string, dir: GrnSortDirection) => {
    setSortByRaw(colKey as GrnSortField); setSortDirRaw(dir); setPage(1);
  }, []);

  const fetchLookups = useCallback(async () => {
    if (!selectedFacilityId) return;
    try {
      const [custRes, commRes] = await Promise.all([
        cachedRequestWithAuth(`/api/customers?facilityId=${encodeURIComponent(selectedFacilityId)}`),
        cachedRequestWithAuth('/api/commodities'),
      ]);
      if (custRes.ok) {
        const data = (await custRes.json()) as { items?: Customer[] };
        setCustomers((data.items ?? []).filter((c) => c.isActive));
      }
      if (commRes.ok) {
        const data = (await commRes.json()) as { items?: Commodity[] };
        setCommodities((data.items ?? []).filter((c) => c.isActive));
      }
    } catch {
      // Lookups fail gracefully without halting UI
    }
  }, [selectedFacilityId]);

  const fetchGrns = useCallback(async (forceCounts = false) => {
    if (!selectedFacilityId) {
      countsLoadedFacilityRef.current = null;
      setGrns([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const isCurrent = beginRequest();
    const shouldFetchCounts = forceCounts || countsLoadedFacilityRef.current !== selectedFacilityId;
    try {
      const params = buildGrnListQueryParams({
        page, limit: GRN_PAGE_SIZE, statusFilter, customerFilter, commodityFilter,
        searchTerm: debouncedSearchTerm, sortBy: sortBy ?? undefined, sortDir: sortBy ? sortDir : undefined,
        includeCounts: shouldFetchCounts ? undefined : false,
      });
      const url = `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns?${params.toString()}`;
      const data = await requestApiJson<{ items?: Grn[]; total?: number; counts?: GrnTabCounts }>(url);
      if (!isCurrent()) return;
      setGrns(data.items ?? []);
      setTotalGrns(data.total ?? 0);
      setTotalPages(Math.ceil((data.total ?? 0) / GRN_PAGE_SIZE));
      if (data.counts && shouldFetchCounts) {
        setTabCounts(data.counts);
        countsLoadedFacilityRef.current = selectedFacilityId;
      }
    } catch (e) {
      if (!isCurrent()) return;
      setError(e instanceof Error ? e.message : 'Failed to load Inward of Goods');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [selectedFacilityId, page, statusFilter, customerFilter, commodityFilter, debouncedSearchTerm, sortBy, sortDir, beginRequest]);

  const refreshGrns = useCallback(() => fetchGrns(true), [fetchGrns]);

  useEffect(() => { void fetchLookups(); }, [fetchLookups]);
  useEffect(() => { void fetchGrns(); }, [fetchGrns]);
  useEffect(() => { ensureGrnTabInUrl(statusFilter); }, [statusFilter]);

  useEffect(() => {
    const onPopState = () => {
      const nextTab = parseGrnTabFromSearch(window.location.search);
      if (nextTab !== null) {
        setStatusFilterRaw(nextTab);
        setPage(1);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const currentFacilityName = useMemo(() => (
    availableFacilities.find((f) => f.id === selectedFacilityId)?.name ?? selectedFacilityId ?? ''
  ), [availableFacilities, selectedFacilityId]);

  const resetFilters = () => {
    setStatusFilter(''); setCustomerFilter(''); setCommodityFilter(''); setSearchTerm('');
  };

  return {
    grns, filteredGrns: grns, totalGrns, totalPages, tabCounts, page, setPage,
    pageSize: GRN_PAGE_SIZE, loading, error, customers, commodities,
    searchTerm, setSearchTerm, statusFilter, setStatusFilter,
    customerFilter, setCustomerFilter, commodityFilter, setCommodityFilter,
    sortBy: sortBy ?? 'date', sortDir: sortBy ? sortDir : 'desc', onSortChange: handleSortChange,
    currentFacilityName, fetchGrns: refreshGrns, fetchLookups, resetFilters,
  };
}
