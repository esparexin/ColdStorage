import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Grn } from '@cold-storage/contracts';
import { fetchAllFacilityGrns } from '@/lib/fetch-facility-grns';
import { type BondStatusFilter, filterBondGrns } from './bondsFilter.helper';

export const BONDS_PAGE_SIZE = 20;

export function useBonds(selectedFacilityId: string | null) {
  const [grns, setGrns] = useState<Grn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTermRaw] = useState('');
  const [statusFilter, setStatusFilterRaw] = useState<BondStatusFilter>('');
  const [page, setPage] = useState(1);
  const [selectedGrn, setSelectedGrn] = useState<Grn | null>(null);

  const setSearchTerm = useCallback((v: string) => {
    setSearchTermRaw(v);
    setPage(1);
  }, []);

  const setStatusFilter = useCallback((v: BondStatusFilter) => {
    setStatusFilterRaw(v);
    setPage(1);
  }, []);

  const resetFilters = useCallback(() => {
    setSearchTermRaw('');
    setStatusFilterRaw('');
    setPage(1);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!selectedFacilityId) {
        setGrns([]);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        // Fetch all GRNs across pages — filter client-side for isBondForLoan
        const result = await fetchAllFacilityGrns(selectedFacilityId);
        if (!result.ok) throw new Error(result.error);
        if (active) setGrns(result.items.filter((g) => g.isBondForLoan));
      } catch (err: unknown) {
        if (active) setError(err instanceof Error ? err.message : 'Error loading bonds');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    setPage(1);
    setSelectedGrn(null);
    return () => {
      active = false;
    };
  }, [selectedFacilityId]);

  const filteredGrns = useMemo(
    () => filterBondGrns(grns, searchTerm, statusFilter),
    [grns, searchTerm, statusFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filteredGrns.length / BONDS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedGrns = useMemo(() => {
    const start = (safePage - 1) * BONDS_PAGE_SIZE;
    return filteredGrns.slice(start, start + BONDS_PAGE_SIZE);
  }, [filteredGrns, safePage]);

  return {
    loading,
    error,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    resetFilters,
    page: safePage,
    setPage,
    pageSize: BONDS_PAGE_SIZE,
    filteredGrns,
    totalPages,
    pagedGrns,
    selectedGrn,
    setSelectedGrn,
  };
}
