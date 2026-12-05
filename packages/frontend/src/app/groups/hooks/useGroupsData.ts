import { useCallback, useEffect, useState } from 'react';
import type { Customer, Group } from '@cold-storage/contracts';
import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { cachedRequestWithAuth } from '@/lib/api-cache';
import { parseApiResponse, requestApiJson } from '@/lib/api-response';

export const GROUP_PAGE_SIZE = 20;

export function useGroupsData(selectedFacilityId: string | null) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [totalGroups, setTotalGroups] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTermRaw] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);

  const beginRequest = useRequestGuard();

  const resetPageOnSearchCommit = useCallback(() => {
    setPage(1);
  }, []);

  const debouncedSearchTerm = useDebouncedValue(
    searchTerm.trim(),
    DEFAULT_SEARCH_DEBOUNCE_MS,
    resetPageOnSearchCommit,
  );

  // Input updates immediately; page resets atomically when the debounced query commits.
  const setSearchTerm = useCallback((v: string) => {
    setSearchTermRaw(v);
  }, []);

  const fetchLookups = useCallback(async () => {
    if (!selectedFacilityId) return;
    try {
      const res = await cachedRequestWithAuth(
        `/api/customers?facilityId=${encodeURIComponent(selectedFacilityId)}`,
      );
      const parsed = await parseApiResponse<{ items?: Customer[] }>(res);
      if (parsed.ok) {
        setCustomers((parsed.data.items ?? []).filter((c) => c.isActive));
      }
    } catch {
      // Lookups fail gracefully without halting UI
    }
  }, [selectedFacilityId]);

  const fetchGroups = useCallback(async () => {
    if (!selectedFacilityId) {
      setGroups([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const isCurrent = beginRequest();

    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(GROUP_PAGE_SIZE));
      if (debouncedSearchTerm) {
        params.set('search', debouncedSearchTerm);
      }

      const url = `/api/facilities/${encodeURIComponent(selectedFacilityId)}/groups?${params.toString()}`;
      const data = await requestApiJson<{ items?: Group[]; total?: number }>(url);
      if (!isCurrent()) return;

      setGroups(data.items ?? []);
      setTotalGroups(data.total ?? 0);
      setTotalPages(Math.ceil((data.total ?? 0) / GROUP_PAGE_SIZE));
    } catch (e) {
      if (!isCurrent()) return;
      setError(e instanceof Error ? e.message : 'Failed to load groups');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [selectedFacilityId, page, debouncedSearchTerm, beginRequest]);

  useEffect(() => {
    setPage(1);
  }, [selectedFacilityId]);

  useEffect(() => {
    void fetchLookups();
  }, [fetchLookups]);

  useEffect(() => {
    void fetchGroups();
  }, [fetchGroups]);

  return {
    groups,
    totalGroups,
    totalPages,
    page,
    setPage,
    pageSize: GROUP_PAGE_SIZE,
    loading,
    error,
    searchTerm,
    setSearchTerm,
    customers,
    fetchGroups,
  };
}
