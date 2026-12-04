'use client';

import { useEffect, useState } from 'react';
import type { RentSummaryDto } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';
import { findRepackBillPair } from './transferStep4Success.helper';

export { findRepackBillPair };

/** Fetches the GRN rent summary after Repack/Transfer success so Two-Bill challan details can render uniformly. */
export function useGrnRepackBills(facilityId: string, grnId?: string | null) {
  const [summary, setSummary] = useState<RentSummaryDto | null>(null);

  useEffect(() => {
    if (!facilityId || !grnId) return;
    let cancelled = false;
    requestApiJson<RentSummaryDto>(
      `/api/facilities/${encodeURIComponent(facilityId)}/rent/grn/${encodeURIComponent(grnId)}`,
    )
      .then((res) => { if (!cancelled) setSummary(res ?? null); })
      .catch(() => { if (!cancelled) setSummary(null); });
    return () => { cancelled = true; };
  }, [facilityId, grnId]);

  return findRepackBillPair(summary);
}
