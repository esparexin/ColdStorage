import { useEffect, useState } from 'react';
import type { Grn, GrnMovementHistory } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';

export interface GrnCorrectionGuardState {
  hasMovement: boolean;
  hasActiveIssued: boolean;
}

/**
 * Backend SSOT mirror for the correction guard: any challan history or completed
 * sorting freezes structural edits; an active ISSUED challan blocks structural modification.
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
    const isSortedLocked = Boolean(correctModalGrn.isSorted);
    setCorrectionGuard(isSortedLocked ? { hasMovement: true, hasActiveIssued: false } : null);
    void (async () => {
      try {
        const data = await requestApiJson<{ history: GrnMovementHistory }>(
          `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns/${encodeURIComponent(correctModalGrn.id)}/movement-history`,
        );
        if (!live) return;
        const entries = data.history.entries ?? [];
        const hasOutward = entries.some(
          (e) => e.type === 'PARTIAL_OUTWARD' || e.type === 'FINAL_OUTWARD',
        );
        const hasAnyMovement =
          isSortedLocked ||
          hasOutward ||
          entries.some((e) => e.type === 'INTERNAL_REPACK' || e.type === 'OWNERSHIP_TRANSFER' || e.type === 'INTERNAL_MERGE_IN' || e.type === 'INTERNAL_MERGE_OUT');
        setCorrectionGuard({ hasMovement: hasAnyMovement, hasActiveIssued: hasOutward });
      } catch {
        if (live && isSortedLocked) {
          setCorrectionGuard({ hasMovement: true, hasActiveIssued: false });
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [correctModalGrn, selectedFacilityId]);

  return correctionGuard;
}
