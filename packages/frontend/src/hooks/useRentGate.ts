'use client';

import { useCallback, useState } from 'react';
import type { RentSummaryDto } from '@cold-storage/contracts';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';

export interface RentGateState {
  rentSummary: RentSummaryDto | null;
  rentLoading: boolean;
  refreshRentGate: (facilityId: string, grnId: string) => Promise<RentSummaryDto | null>;
  resetRentGate: () => void;
}

/**
 * Shared Inward → Rent gate state for outward delivery flows.
 * Single canonical reader of GET /rent/grn/:id; exposes the SSOT
 * RentSummaryDto. No payment logic lives here.
 */
export function useRentGate(): RentGateState {
  const [rentSummary, setRentSummary] = useState<RentSummaryDto | null>(null);
  const [rentLoading, setRentLoading] = useState(false);
  const beginRequest = useRequestGuard();

  const refreshRentGate = useCallback(async (facilityId: string, grnId: string) => {
    if (!facilityId || !grnId) {
      beginRequest();
      setRentSummary(null);
      setRentLoading(false);
      return null;
    }
    const isCurrent = beginRequest();
    setRentLoading(true);
    try {
      const summary = await requestApiJson<RentSummaryDto>(
        `/api/facilities/${encodeURIComponent(facilityId)}/rent/grn/${encodeURIComponent(grnId)}`,
      );
      if (!isCurrent()) return null;
      setRentSummary(summary);
      return summary;
    } catch {
      if (!isCurrent()) return null;
      setRentSummary(null);
      return null;
    } finally {
      if (isCurrent()) {
        setRentLoading(false);
      }
    }
  }, [beginRequest]);

  const resetRentGate = useCallback(() => {
    beginRequest();
    setRentSummary(null);
    setRentLoading(false);
  }, [beginRequest]);

  return { rentSummary, rentLoading, refreshRentGate, resetRentGate };
}
