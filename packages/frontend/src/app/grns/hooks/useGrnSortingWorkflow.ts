import { isHybridBagCategory } from '@cold-storage/contracts';
import { useState } from 'react';
import type {
  Grn,
  RepackGrnInput,
  RepackGrnResult,
  SortGrnInput,
  SortGrnResult,
} from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';

export function useGrnSortingWorkflow(
  facilityId: string,
  grn: Grn,
  onClose: () => void,
  onSuccess: (updatedGrn: Grn) => void,
) {
  const [currentGrn, setCurrentGrn] = useState<Grn>(grn);
  const [activeStep, setActiveStep] = useState<1 | 2>(grn.isSorted || isHybridBagCategory(grn.bagType) ? 2 : 1);
  const [sortingResult, setSortingResult] = useState<SortGrnResult | null>(
    grn.isSorted ? { grn, billedAmount: 0, isSortingComplete: true } : null,
  );
  const [repackResult, setRepackResult] = useState<RepackGrnResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const handleConfirmAndBill = async (input: SortGrnInput) => {
    setApiError(null);
    if (input.confirmedBagType === 'Hybrid') {
      setCurrentGrn({ ...currentGrn, bagType: 'Hybrid', totalBagsWeight: input.totalBagsWeight ?? currentGrn.totalBagsWeight });
      setActiveStep(2);
      return;
    }
    setSubmitting(true);
    try {
      const data = await requestApiJson<SortGrnResult>(
        `/api/facilities/${encodeURIComponent(facilityId)}/internal-movements/sort`,
        { method: 'POST', jsonBody: input },
      );
      setCurrentGrn(data.grn);
      setSortingResult(data);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'An unexpected error occurred during sorting');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExecuteRepack = async (input: RepackGrnInput) => {
    setSubmitting(true);
    setApiError(null);
    try {
      const data = await requestApiJson<RepackGrnResult & { success: boolean }>(
        `/api/facilities/${encodeURIComponent(facilityId)}/internal-movements/repack`,
        { method: 'POST', jsonBody: input },
      );
      setRepackResult(data);
      setCurrentGrn(data.grn);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'An unexpected error occurred during repacking');
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * SSOT State Synchronization:
   * Finishing Step 1 sorting OR Step 2 repacking syncs `currentGrn` back to the parent list
   * only when closing/finishing so success banners and print actions remain accessible.
   */
  const handleClose = () => {
    if (sortingResult?.isSortingComplete || repackResult) {
      onSuccess(currentGrn);
    } else {
      onClose();
    }
  };

  return {
    currentGrn,
    activeStep,
    setActiveStep,
    sortingResult,
    repackResult,
    submitting,
    apiError,
    handleConfirmAndBill,
    handleExecuteRepack,
    handleClose,
  };
}
