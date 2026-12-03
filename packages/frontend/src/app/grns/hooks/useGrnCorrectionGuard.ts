import { useEffect, useState } from 'react';
import type { Grn, GrnMovementHistory } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';

export interface GrnCorrectionGuardState {
  hasMovement: boolean;
  hasActiveIssued: boolean;
}

/**
 * Backend SSOT mirror for the correction guard: any challan history freezes
 * bags/commodity; an active ISSUED challan blocks structural modification.
 * Null = loading/failed, and the modal falls back to the conservative receipt-level heuristic.
 */
export function useGrnCorrectionGuard(
  correctModalGrn: Grn | null,
  selectedFacilityId: string | null,
): GrnCorrectionGuardState | null {
  const [correctionGuard, setCorrectionGuard] = useState<GrnCorrectionGuardState | null>(null);

  useEffect(() => {
    if (!correctModalGrn || !selectedFacilityId) {
      setCorrectionGuard(null);
      return;
    }
    let live = true;
    setCorrectionGuard(null);
    void (async () => {
      try {
        const data = await requestApiJson<{ history: GrnMovementHistory }>(
          `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns/${encodeURIComponent(correctModalGrn.id)}/movement-history`,
        );
        if (!live) return;
        const entries = data.history.entries ?? [];
        const outward = entries.filter(
          (e) => e.type === 'PARTIAL_OUTWARD' || e.type === 'FINAL_OUTWARD',
        ).length;
        setCorrectionGuard({ hasMovement: outward > 0, hasActiveIssued: outward > 0 });
      } catch {
        // History unavailable: CreateGrnModal keeps the receipt-level heuristic.
      }
    })();
    return () => {
      live = false;
    };
  }, [correctModalGrn, selectedFacilityId]);

  return correctionGuard;
}
