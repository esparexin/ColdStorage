'use client';

import { useEffect, useState } from 'react';
import type { Grn, RentSummaryDto } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';

/** Fetches and caches RentSummaryDto records for participating target and source GRNs. */
export function useMergeSourceRentSummaries(
  effectiveFacilityId: string | undefined,
  targetGrn: Grn,
  selectedSources: Grn[],
) {
  const [sourceRentSummaries, setSourceRentSummaries] = useState<Record<string, RentSummaryDto>>({});

  useEffect(() => {
    if (!effectiveFacilityId) return;
    const allParticipating = [targetGrn, ...selectedSources];
    for (const grn of allParticipating) {
      if (grn?.id && !sourceRentSummaries[grn.id]) {
        requestApiJson<RentSummaryDto>(
          `/api/facilities/${encodeURIComponent(effectiveFacilityId)}/rent/grn/${encodeURIComponent(grn.id)}`,
        )
          .then((dto) => {
            if (dto) setSourceRentSummaries((prev) => ({ ...prev, [grn.id]: dto }));
          })
          .catch(() => {});
      }
    }
  }, [effectiveFacilityId, targetGrn, selectedSources, sourceRentSummaries]);

  return sourceRentSummaries;
}
