'use client';

import { useEffect, useState } from 'react';
import type { RentSummaryDto } from '@cold-storage/contracts';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';
import { findRepackBillPair } from './transferStep4Success.helper';

export { findRepackBillPair };
export { oldBagsBillStatus } from './transferStep4Success.helper';

/** Fetches the GRN rent summary after Repack/Transfer success so Two-Bill details can render cleanly. */
export function useGrnRepackBills(facilityId: string, grnId?: string | null, movementId?: string) {
  const [summary, setSummary] = useState<RentSummaryDto | null>(null);
  const beginRequest = useRequestGuard();

  useEffect(() => {
    if (!facilityId || !grnId) {
      beginRequest();
      setSummary(null);
      return;
    }
    const isCurrent = beginRequest();
    requestApiJson<RentSummaryDto>(
      `/api/facilities/${encodeURIComponent(facilityId)}/rent/grn/${encodeURIComponent(grnId)}`,
    )
      .then((res) => { if (isCurrent()) setSummary(res ?? null); })
      .catch(() => { if (isCurrent()) setSummary(null); });
    return () => { beginRequest(); };
  }, [facilityId, grnId, beginRequest]);

  return movementId && summary
    ? findRepackBillPair({ ...summary, deliveryBills: summary.deliveryBills?.filter(b => b.movementId === movementId) })
    : findRepackBillPair(summary);
}
