'use client';

import { useEffect, useState } from 'react';
import { isOldBagsBillId, isRepackLaborBillId, type RentSummaryDto } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';

type DeliveryBillItem = NonNullable<RentSummaryDto['deliveryBills']>[number];

/** Shared bill-pair extractor separating Bill 1 (`del-rpk-old-`) from Bill 2 (`del-rpk-`). */
export function findRepackBillPair(summary?: RentSummaryDto | null): {
  oldBagsBill?: DeliveryBillItem;
  repackBill?: DeliveryBillItem;
} {
  const bills = summary?.deliveryBills ?? [];
  return {
    oldBagsBill: bills.find((b) => isOldBagsBillId(b.deliveryId)),
    repackBill: bills.find((b) => isRepackLaborBillId(b.deliveryId)),
  };
}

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
