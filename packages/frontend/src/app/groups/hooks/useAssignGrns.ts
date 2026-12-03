import { useEffect, useMemo, useState } from 'react';
import type { Grn } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';
import { fetchAllPaginatedItems } from '@/lib/fetch-facility-grns';
import { filterEligibleGrns } from './groups.helper';

export function useAssignGrns(selectedFacilityId: string, groupId: string, onSuccess: () => void) {
  const [eligibleGrns, setEligibleGrns] = useState<Grn[]>([]);
  const [selectedGrnIds, setSelectedGrnIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const fetchEligible = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchAllPaginatedItems<Grn>(
          (page, limit) =>
            `/api/facilities/${encodeURIComponent(selectedFacilityId)}/groups/eligible-grns?page=${page}&limit=${limit}`,
          { pageLimit: 100, fallbackError: 'Failed to load eligible GRNs' },
        );
        if (!result.ok) throw new Error(result.error);
        if (active) setEligibleGrns(result.items);
      } catch (err: unknown) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load eligible GRNs');
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchEligible();
    return () => {
      active = false;
    };
  }, [selectedFacilityId]);

  const toggleSelect = (grnId: string) => {
    setSelectedGrnIds((prev) => {
      const next = new Set(prev);
      if (next.has(grnId)) next.delete(grnId);
      else next.add(grnId);
      return next;
    });
  };

  const filteredGrns = useMemo(
    () => filterEligibleGrns(eligibleGrns, search),
    [eligibleGrns, search],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedGrnIds.size === 0) {
      setError('Please select at least one GRN to assign');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const url = `/api/facilities/${encodeURIComponent(selectedFacilityId)}/groups/${encodeURIComponent(groupId)}/grns`;
      await requestApiJson(url, {
        method: 'POST',
        jsonBody: { grnIds: Array.from(selectedGrnIds) },
      });
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to assign GRNs');
    } finally {
      setSubmitting(false);
    }
  };

  return {
    selectedGrnIds,
    search,
    setSearch,
    loading,
    submitting,
    error,
    toggleSelect,
    filteredGrns,
    handleSubmit,
  };
}
