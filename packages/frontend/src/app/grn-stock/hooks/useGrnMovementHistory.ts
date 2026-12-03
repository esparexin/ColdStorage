import { useCallback, useState } from 'react';
import type { Grn, GrnMovementHistory } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';

export function useGrnMovementHistory(selectedFacilityId: string | null) {
  const [selectedGrn, setSelectedGrn] = useState<Grn | null>(null);
  const [history, setHistory] = useState<GrnMovementHistory | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  const openMovement = useCallback(
    async (grn: Grn) => {
      if (!selectedFacilityId) return;
      setSelectedGrn(grn);
      setHistory(null);
      setLoadingLedger(true);
      setLedgerError(null);

      try {
        const data = await requestApiJson<{ history: GrnMovementHistory }>(
          `/api/facilities/${encodeURIComponent(selectedFacilityId)}/grns/${encodeURIComponent(grn.id)}/movement-history`,
        );
        setHistory(data.history);
      } catch (err: unknown) {
        setLedgerError(err instanceof Error ? err.message : 'Error loading movement history');
      } finally {
        setLoadingLedger(false);
      }
    },
    [selectedFacilityId],
  );

  const closeMovement = useCallback(() => setSelectedGrn(null), []);

  return {
    selectedGrn,
    history,
    loadingLedger,
    ledgerError,
    openMovement,
    closeMovement,
  };
}
