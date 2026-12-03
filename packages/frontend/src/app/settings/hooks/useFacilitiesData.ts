'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Facility } from '@cold-storage/contracts';
import { useFacility } from '@/context/FacilityContext';
import { requestApiJson } from '@/lib/api-response';

/** Manages facility list loading, active toggling, and deletion for Settings > Facilities. */
export function useFacilitiesData() {
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Facility | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const { refreshFacilities } = useFacility();

  const fetchFacilities = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await requestApiJson<{ items?: Facility[] }>('/api/facilities?includeInactive=true');
      setFacilities(data.items ?? []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load facilities');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchFacilities();
  }, [fetchFacilities]);

  const handleDelete = useCallback(async () => {
    if (!deleting) return;
    setDeletePending(true);
    setActionError(null);
    try {
      await requestApiJson(`/api/facilities/${deleting.id}`, { method: 'DELETE' });
      setDeleting(null);
      await fetchFacilities();
      void refreshFacilities();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete facility');
      setDeleting(null);
    } finally {
      setDeletePending(false);
    }
  }, [deleting, fetchFacilities, refreshFacilities]);

  const handleToggleActive = useCallback(
    async (row: Facility) => {
      setTogglingId(row.id);
      setActionError(null);
      try {
        await requestApiJson(`/api/facilities/${row.id}`, {
          method: 'PATCH',
          jsonBody: { isActive: !row.isActive },
        });
        await fetchFacilities();
        void refreshFacilities();
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : 'Failed to update facility');
      } finally {
        setTogglingId(null);
      }
    },
    [fetchFacilities, refreshFacilities],
  );

  return {
    facilities,
    loading,
    error,
    deleting,
    setDeleting,
    actionError,
    setActionError,
    deletePending,
    togglingId,
    fetchFacilities,
    refreshFacilities,
    handleDelete,
    handleToggleActive,
  };
}
