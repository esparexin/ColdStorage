'use client';

import { useEffect, useRef, useState } from 'react';
import type { Grn, RentSummaryDto } from '@cold-storage/contracts';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';

/** Fetches and caches RentSummaryDto records for participating target and source GRNs. */
export function useMergeSourceRentSummaries(
  effectiveFacilityId: string | undefined,
  targetGrn: Grn,
  selectedSources: Grn[],
) {
  const [sourceRentSummaries, setSourceRentSummaries] = useState<Record<string, RentSummaryDto>>({});
  const summariesRef = useRef<Record<string, RentSummaryDto>>({});
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const facilityGuardRef = useRef<() => boolean>(() => true);
  const beginRequest = useRequestGuard();

  summariesRef.current = sourceRentSummaries;

  // Reset facility-scoped cache and invalidate in-flight responses when facility changes or hook unmounts.
  useEffect(() => {
    const isFacilityCurrent = beginRequest();
    facilityGuardRef.current = isFacilityCurrent;
    inFlightKeysRef.current.clear();
    summariesRef.current = {};
    setSourceRentSummaries({});

    return () => {
      beginRequest();
      inFlightKeysRef.current.clear();
    };
  }, [effectiveFacilityId, beginRequest]);

  const participatingIds: string[] = [];
  const seenIds = new Set<string>();
  for (const grn of [targetGrn, ...selectedSources]) {
    if (grn?.id && !seenIds.has(grn.id)) {
      seenIds.add(grn.id);
      participatingIds.push(grn.id);
    }
  }
  const participatingIdsKey = participatingIds.join(',');

  useEffect(() => {
    if (!effectiveFacilityId || !participatingIdsKey) return;
    const isFacilityCurrent = facilityGuardRef.current;

    for (const grnId of participatingIdsKey.split(',')) {
      const requestKey = `${effectiveFacilityId}:${grnId}`;
      if (summariesRef.current[grnId] || inFlightKeysRef.current.has(requestKey)) {
        continue;
      }

      inFlightKeysRef.current.add(requestKey);
      requestApiJson<RentSummaryDto>(
        `/api/facilities/${encodeURIComponent(effectiveFacilityId)}/rent/grn/${encodeURIComponent(grnId)}`,
      )
        .then((dto) => {
          inFlightKeysRef.current.delete(requestKey);
          if (!isFacilityCurrent() || !dto) return;
          summariesRef.current = { ...summariesRef.current, [grnId]: dto };
          setSourceRentSummaries((prev) => (prev[grnId] === dto ? prev : { ...prev, [grnId]: dto }));
        })
        .catch(() => {
          // Clear in-flight lock without marking loaded so transient failures remain retryable.
          inFlightKeysRef.current.delete(requestKey);
        });
    }
  }, [effectiveFacilityId, participatingIdsKey]);

  return sourceRentSummaries;
}
