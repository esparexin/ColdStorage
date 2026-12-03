'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Customer } from '@cold-storage/contracts';
import { useFacility } from '@/context/FacilityContext';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { cachedRequestWithAuth } from '@/lib/api-cache';
import { formatApiErrorMessage, parseApiResponse } from '@/lib/api-response';

export const CUSTOMER_PAGE_SIZE = 20;

export function useCustomersData() {
  const { selectedFacilityId } = useFacility();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const beginRequest = useRequestGuard();
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTermRaw] = useState('');

  // Search narrows the client-side set, so page 1 is the only valid page.
  const setSearchTerm = useCallback((v: string) => {
    setSearchTermRaw(v);
    setPage(1);
  }, []);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    const isCurrent = beginRequest();
    try {
      const url = selectedFacilityId
        ? `/api/customers?facilityId=${encodeURIComponent(selectedFacilityId)}`
        : '/api/customers';
      const res = await cachedRequestWithAuth(url);
      const parsed = await parseApiResponse<{ items?: Customer[] }>(res);
      if (!parsed.ok) {
        throw new Error(formatApiErrorMessage(parsed));
      }
      if (!isCurrent()) return;
      setCustomers(parsed.data.items ?? []);
    } catch (e) {
      if (!isCurrent()) return;
      setError(e instanceof Error ? e.message : 'Failed to load customers');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [selectedFacilityId, beginRequest]);

  useEffect(() => {
    setPage(1);
  }, [selectedFacilityId]);

  useEffect(() => {
    void fetchCustomers();
  }, [fetchCustomers]);

  const filteredCustomers = useMemo(() => {
    if (!searchTerm.trim()) return customers;
    const term = searchTerm.toLowerCase();
    return customers.filter((c) => c.name.toLowerCase().includes(term));
  }, [customers, searchTerm]);

  const totalPages = Math.ceil(filteredCustomers.length / CUSTOMER_PAGE_SIZE);
  const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;

  return {
    allCustomers: customers,
    customers: filteredCustomers.slice(
      (safePage - 1) * CUSTOMER_PAGE_SIZE,
      safePage * CUSTOMER_PAGE_SIZE,
    ),
    totalCustomers: filteredCustomers.length,
    totalPages,
    page: safePage,
    setPage,
    pageSize: CUSTOMER_PAGE_SIZE,
    loading,
    error,
    searchTerm,
    setSearchTerm,
    filteredCustomers,
    fetchCustomers,
  };
}
