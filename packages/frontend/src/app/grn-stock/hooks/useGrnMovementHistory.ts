import { useCallback, useState } from 'react';
import type { Grn, GrnMovementHistory } from '@cold-storage/contracts';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';

export function useGrnMovementHistory(selectedFacilityId: string | null) {
  const [selectedGrn, setSelectedGrn] = useState<Grn | null>(null);
  const [history, setHistory] = useState<GrnMovementHistory | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const beginRequest = useRequestGuard();

  const openMovement = useCallback(
    async (grn: Grn) => {
      if (!selectedFacilityId) return;
      const isCurrent = beginRequest();
      setSelectedGrn(grn);
      setHistory(null);
      setLoadingLedger(true);
      setLedgerError(null);

      try {
        const data = await requestApiJson<{ history: GrnMovementHistory }>(
          `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns/${encodeURIComponent(grn.id)}/movement-history`,
        );
        if (!isCurrent()) return;
        setHistory(data.history);
      } catch (err: unknown) {
        if (!isCurrent()) return;
        setLedgerError(err instanceof Error ? err.message : 'Error loading movement history');
      } finally {
        if (isCurrent()) {
          setLoadingLedger(false);
        }
      }
    },
    [selectedFacilityId, beginRequest],
  );

  const closeMovement = useCallback(() => {
    beginRequest();
    setSelectedGrn(null);
    setLoadingLedger(false);
  }, [beginRequest]);

  return {
    selectedGrn,
    history,
    loadingLedger,
    ledgerError,
    openMovement,
    closeMovement,
  };
}
