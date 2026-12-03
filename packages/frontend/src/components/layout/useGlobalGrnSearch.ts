'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { Grn } from '@cold-storage/contracts';
import { useFacility } from '@/context/FacilityContext';
import { requestWithAuth } from '@/lib/api-client';

export function useGlobalGrnSearch(onSelect?: (grn: Grn) => void) {
  const router = useRouter();
  const { selectedFacilityId } = useFacility();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Grn[]>([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const searchGrns = useCallback(
    async (searchTerm: string) => {
      if (!selectedFacilityId || !searchTerm.trim()) {
        setResults([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const url = `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns?search=${encodeURIComponent(searchTerm.trim())}&limit=8`;
        const res = await requestWithAuth(url);
        if (res.ok) {
          const data = (await res.json()) as { items?: Grn[] };
          setResults(data.items ?? []);
        } else {
          setResults([]);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [selectedFacilityId],
  );

  useEffect(() => {
    const term = query.trim();
    if (!term) {
      setResults([]);
      setIsOpen(false);
      return;
    }
    setIsOpen(true);
    setSelectedIndex(-1);
    const timer = setTimeout(() => {
      void searchGrns(term);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, searchGrns]);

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
