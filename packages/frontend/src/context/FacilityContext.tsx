'use client';

/**
 * FacilityContext — owns the currently selected facility for display.
 *
 * The selected facilityId is UI state only. It does NOT constitute
 * authorization. The backend independently authorizes every API request
 * via requireFacilityScope. This context is for UI routing only.
 */

import React, { createContext, useCallback, useContext, useEffect, useState, useMemo } from 'react';
import type { Facility } from '@cold-storage/contracts';
import { canUserPermission, useAuth } from './AuthContext';
import { cachedRequestWithAuth, invalidateCache } from '@/lib/api-cache';
import { formatApiErrorMessage, parseApiResponse } from '@/lib/api-response';
import { useRequestGuard } from '@/hooks/useRequestGuard';

interface FacilityContextValue {
  /** Currently selected facility ID (UI state only — not authorization) */
  selectedFacilityId: string | null;
  setSelectedFacilityId: (id: string) => void;
  availableFacilities: Facility[];
  isLoadingFacilities: boolean;
  /** Non-null when the facility list could not be loaded; no synthetic facilities are used. */
  facilitiesError: string | null;
  refreshFacilities: () => Promise<void>;
}

const FacilityContext = createContext<FacilityContextValue | null>(null);

export function FacilityProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const beginRequest = useRequestGuard();
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null);
  const [availableFacilities, setAvailableFacilities] = useState<Facility[]>([]);
  const [isLoadingFacilities, setIsLoadingFacilities] = useState<boolean>(false);
  const [facilitiesError, setFacilitiesError] = useState<string | null>(null);

  const userId = user?.userId ?? null;
  const mustChangePassword = Boolean(user?.mustChangePassword);
  const canViewFacilities = canUserPermission(user, 'facility:view');
  const assignedFacilityIds = user?.facilityIds ?? [];
  const assignedFacilityIdsKey = assignedFacilityIds.join(',');

  const syncFacilities = useCallback(
    async (force = false) => {
      const isCurrent = beginRequest();
      if (!userId || mustChangePassword) {
        setSelectedFacilityId(null);
        setAvailableFacilities([]);
        setFacilitiesError(null);
        setIsLoadingFacilities(false);
        return;
      }
      if (!canViewFacilities) {
        setSelectedFacilityId(assignedFacilityIdsKey ? assignedFacilityIdsKey.split(',')[0] : null);
        setAvailableFacilities([]);
        setFacilitiesError(null);
        setIsLoadingFacilities(false);
        return;
      }

      const assignedIds = assignedFacilityIdsKey ? assignedFacilityIdsKey.split(',') : [];
      if (assignedIds.length > 0) {
        // Optimistically seed from assigned facilities so page fetches run in parallel with /api/facilities.
        setSelectedFacilityId((current) => current ?? assignedIds[0]);
      }

      setIsLoadingFacilities(true);
      try {
        if (force) {
          invalidateCache('/api/facilities');
        }
        const res = await cachedRequestWithAuth('/api/facilities', { force });
        if (!isCurrent()) return;
        const parsed = await parseApiResponse<{ items?: Facility[] }>(res);
        if (!isCurrent()) return;
        if (!parsed.ok) {
          throw new Error(formatApiErrorMessage(parsed));
        }
        const facilities = parsed.data.items ?? [];
        setAvailableFacilities(facilities);
        setFacilitiesError(null);
        const validIds = facilities.map((f) => f.id);
        const assignedValid = assignedIds.filter((fid) => validIds.includes(fid));

        setSelectedFacilityId((current) => {
          if (current && validIds.includes(current)) return current;
          if (assignedValid.length > 0) return assignedValid[0];
          return facilities.length > 0 ? facilities[0].id : null;
        });
      } catch (e) {
        if (!isCurrent()) return;
        // Explicit error state: never synthesize {id, name:id, code:id} placeholder
        // facilities. Consumers render an error/empty state instead of raw IDs.
        setAvailableFacilities([]);
        setSelectedFacilityId(null);
        setFacilitiesError(e instanceof Error ? e.message : 'Failed to load facilities');
      } finally {
        if (isCurrent()) {
          setIsLoadingFacilities(false);
        }
      }
    },
    [userId, mustChangePassword, canViewFacilities, assignedFacilityIdsKey, beginRequest],
  );

  useEffect(() => {
    void syncFacilities();
    return () => {
      beginRequest();
    };
  }, [syncFacilities, beginRequest]);

  // Validated setter: ignores unknown IDs (DevTools tampering cannot smuggle
  // a foreign facility into UI state; direct API calls still require backend scope).
  const selectFacility = useCallback(
    (id: string) => {
      setSelectedFacilityId((current) => {
        if (availableFacilities.length > 0 && !availableFacilities.some((f) => f.id === id)) {
          return current;
        }
        return id;
      });
    },
    [availableFacilities],
  );

  const refreshFacilities = useCallback(async () => {
    await syncFacilities(true);
  }, [syncFacilities]);

  // Memoized: the facility list is consumed by the header, the sidebar and
  // every list screen, so an unmemoized value re-renders all of them.
  const contextValue = useMemo(
    () => ({
      selectedFacilityId,
      setSelectedFacilityId: selectFacility,
      availableFacilities,
      isLoadingFacilities,
      facilitiesError,
      refreshFacilities,
    }),
    [selectedFacilityId, availableFacilities, isLoadingFacilities, facilitiesError, refreshFacilities, selectFacility],
  );

  return React.createElement(FacilityContext.Provider, { value: contextValue }, children);
}

export function useFacility(): FacilityContextValue {
  const ctx = useContext(FacilityContext);
  if (!ctx) throw new Error('useFacility must be used inside FacilityProvider');
  return ctx;
}
