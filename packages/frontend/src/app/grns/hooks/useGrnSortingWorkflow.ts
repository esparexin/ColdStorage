import { useState } from 'react';
import type {
  Grn,
  RepackGrnInput,
  RepackGrnResult,
  RepackConfirmation,
} from '@cold-storage/contracts';
import { invalidateFacilityReadCaches } from '@/lib/api-cache';
import { requestApiJson } from '@/lib/api-response';

export function useGrnSortingWorkflow(
  facilityId: string,
  grn: Grn,
  onClose: () => void,
  onSuccess: (updatedGrn: Grn) => void,
) {
  const [currentGrn, setCurrentGrn] = useState<Grn>(grn);
  const [activeStep, setActiveStep] = useState<1 | 2>(grn.isSorted ? 2 : 1);
  const [confirmation, setConfirmation] = useState<RepackConfirmation>();
  const [repackResult, setRepackResult] = useState<RepackGrnResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const handleContinue = async (input: RepackConfirmation) => {
    setApiError(null);
    setConfirmation(input);
    setCurrentGrn({ ...grn, bagType: input.confirmedBagType,
      smallBags: input.confirmedSmallBags ?? 0, bigBags: input.confirmedBigBags ?? 0,
      totalBagsWeight: input.totalBagsWeight ?? grn.totalBagsWeight,
    });
    setActiveStep(2);
  };

  const handleExecuteRepack = async (input: RepackGrnInput) => {
    setSubmitting(true);
    setApiError(null);
    try {
      const data = await requestApiJson<RepackGrnResult & { success: boolean }>(
        `/api/facilities/${encodeURIComponent(facilityId)}/internal-movements/repack`,
        { method: 'POST', jsonBody: { ...input, confirmation } },
      );
      invalidateFacilityReadCaches(facilityId);
      setRepackResult(data);
      setCurrentGrn(data.grn);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'An unexpected error occurred during repacking');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    if (repackResult) {
      onSuccess(currentGrn);
    } else {
      onClose();
    }
  };

  return {
    currentGrn,
    activeStep,
    setActiveStep,
    repackResult,
    submitting,
    apiError,
    handleContinue,
    handleExecuteRepack,
    handleClose,
  };
}
