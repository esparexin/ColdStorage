'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { Grn } from '@cold-storage/contracts';
import { useFacility } from '@/context/FacilityContext';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss';
import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';

export function useGlobalGrnSearch(onSelect?: (grn: Grn) => void) {
  const router = useRouter();
  const { selectedFacilityId } = useFacility();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Grn[]>([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const beginRequest = useRequestGuard();

  useOutsideDismiss(containerRef, isOpen, () => setIsOpen(false));

  const trimmedQuery = query.trim();
  const debouncedQuery = useDebouncedValue(trimmedQuery, DEFAULT_SEARCH_DEBOUNCE_MS);

  const searchGrns = useCallback(
    async (searchTerm: string) => {
      const term = searchTerm.trim();
      const isCurrent = beginRequest();
      if (!selectedFacilityId || !term) {
        if (isCurrent()) {
          setResults([]);
          setLoading(false);
        }
        return;
      }
      setLoading(true);
      try {
        const url = `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns?search=${encodeURIComponent(term)}&limit=8&includeCounts=false`;
        const data = await requestApiJson<{ items?: Grn[] }>(url);
        if (!isCurrent()) return;
        setResults(data.items ?? []);
      } catch {
        if (!isCurrent()) return;
        setResults([]);
      } finally {
        if (isCurrent()) {
          setLoading(false);
        }
      }
    },
    [selectedFacilityId, beginRequest],
  );

  useEffect(() => {
    if (!trimmedQuery) {
      beginRequest();
      setResults([]);
      setIsOpen(false);
      setLoading(false);
      return;
    }
    setIsOpen(true);
    setSelectedIndex(-1);
  }, [trimmedQuery, beginRequest]);

  useEffect(() => {
    if (!debouncedQuery || debouncedQuery !== trimmedQuery) {
      return;
    }
    void searchGrns(debouncedQuery);
  }, [debouncedQuery, trimmedQuery, searchGrns]);

  const handleSelect = (grn: Grn) => {
    setIsOpen(false);
    setQuery('');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('select-grn', { detail: grn }));
    }
    onSelect?.(grn);
    router.push(`/grns?selectedGrnId=${encodeURIComponent(grn.id)}`);
  };

  const handleSearchAction = (searchTerm: string) => {
    const term = searchTerm.trim();
    if (!term) return;
    if (selectedIndex >= 0 && results[selectedIndex]) {
      handleSelect(results[selectedIndex]);
    } else if (results.length > 0) {
      handleSelect(results[0]);
    } else {
      setIsOpen(false);
      router.push(`/grns?search=${encodeURIComponent(term)}`);
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleSearchAction(query);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const clearSearch = () => {
    setQuery('');
    setResults([]);
    setIsOpen(false);
  };

  return {
    selectedFacilityId,
    query,
    setQuery,
    results,
    loading,
    isOpen,
    setIsOpen,
    selectedIndex,
    containerRef,
    handleSelect,
    handleSearchAction,
    handleKeyDown,
    clearSearch,
  };
}
