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
  const [activeStep, setActiveStep] = useState<1 | 2>(grn.isSorted ? 2 : 1);
  const [sortingResult, setSortingResult] = useState<SortGrnResult | null>(
    grn.isSorted ? { grn, billedAmount: 0, isSortingComplete: true } : null,
  );
  const [repackResult, setRepackResult] = useState<RepackGrnResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const handleConfirmAndBill = async (input: SortGrnInput) => {
    setSubmitting(true);
    setApiError(null);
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
      onSuccess(data.grn);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'An unexpected error occurred during repacking');
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * SSOT State Synchronization:
   * When closing the modal, if Step 1 sorting confirmation was completed (confirming bag type,
   * counts, and settling obligations) but repacking was not executed, notify the parent via
   * `onSuccess(currentGrn)` so parent views immediately reflect the verified bag type.
   */
  const handleClose = () => {
    if (sortingResult?.isSortingComplete && !repackResult) {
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
