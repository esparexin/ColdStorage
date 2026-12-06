'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { isEligibleCurrentLiveSubscriptionGrn, seasonYearForInwardDate, type Commodity, type Grn } from '@cold-storage/contracts';
import { DEFAULT_BAG_CONFIRMATION, type BagConfirmationValue } from './bagConfirmation.helper';
import {
  filterEligibleTargetGrns, findForwardMergeTarget, partitionMergeSources,
  resolveInitialMergeState, resolveNextSelectedSources,
} from './mergeEligibility.helper';
import { deriveMergeWizardMetrics } from './mergeRepackComposition.helper';
import {
  buildMergeExecuteArgs,
  type MergeExecuteHandler,
} from './mergeExecutionPayload.helper';
import { buildInitialStep2Confirmations } from './mergeStep2.helper';
import { validateMergeSubmit, validateStep2Proceed, validateStep3Proceed } from './mergeStepValidation.helper';
import { useMergeRepackForm } from './useMergeRepackForm';
import { useMergeSourceRentSummaries } from './useMergeSourceRentSummaries';

export interface UseInternalMovementMergeTabProps {
  currentGrn: Grn;
  facilityId?: string;
  allGrns: Grn[];
  commodities?: Commodity[];
  submitting: boolean;
  initiatingGrnId?: string;
  onExecuteMerge: MergeExecuteHandler;
}

export function useInternalMovementMergeTab({
  currentGrn, facilityId, allGrns, commodities, onExecuteMerge, initiatingGrnId,
}: UseInternalMovementMergeTabProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const openGrns = useMemo(() => allGrns.filter((g) => g.status === 'OPEN'), [allGrns]);
  const [targetGrnId, setTargetGrnId] = useState<string>(() => resolveInitialMergeState(currentGrn, openGrns, initiatingGrnId).initialTargetId);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>(() => resolveInitialMergeState(currentGrn, openGrns, initiatingGrnId).initialSourceIds);
  const [movementDate, setMovementDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [confirmation, setConfirmation] = useState<BagConfirmationValue>(DEFAULT_BAG_CONFIRMATION);
  const [targetConfirmation, setTargetConfirmation] = useState<BagConfirmationValue>(DEFAULT_BAG_CONFIRMATION);
  const [sourceConfirmations, setSourceConfirmations] = useState<Record<string, BagConfirmationValue>>({});
  const updateTargetConfirmation = (patch: Partial<BagConfirmationValue>) => setTargetConfirmation((prev) => ({ ...prev, ...patch }));
  const updateSourceConfirmation = (grnId: string, patch: Partial<BagConfirmationValue>) =>
    setSourceConfirmations((prev) => ({ ...prev, [grnId]: { ...(prev[grnId] ?? DEFAULT_BAG_CONFIRMATION), ...patch } }));
  const repack = useMergeRepackForm();
  const [validationError, setValidationError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `mrg-${Date.now()}`);

  const targetGrn = useMemo(() => openGrns.find((g) => g.id === targetGrnId) ?? currentGrn, [openGrns, targetGrnId, currentGrn]);
  const targetSeason = useMemo(() => seasonYearForInwardDate(targetGrn.date), [targetGrn.date]);
  const { eligibleSources, futureSeasonCount } = useMemo(
    () => partitionMergeSources(openGrns, targetGrnId, targetSeason, targetGrn.commodityId, targetGrn.rentType, movementDate, targetGrn.date),
    [openGrns, targetGrnId, targetSeason, targetGrn.commodityId, targetGrn.rentType, movementDate, targetGrn.date],
  );
  const recommendedSwitchGrn = useMemo(
    () => (futureSeasonCount > 0 ? findForwardMergeTarget(targetGrn, openGrns, movementDate) : null),
    [futureSeasonCount, targetGrn, openGrns, movementDate],
  );
  const handleTargetChange = (newTargetId: string) => {
    setTargetGrnId(newTargetId);
    setSelectedSourceIds((prev) => resolveNextSelectedSources(initiatingGrnId, newTargetId, prev, openGrns));
  };
  const targetOptions = useMemo(
    () => filterEligibleTargetGrns(openGrns, targetGrn, selectedSourceIds, targetGrnId, initiatingGrnId, movementDate),
    [openGrns, targetGrn, selectedSourceIds, targetGrnId, initiatingGrnId, movementDate],
  );
  const handleToggleSource = (id: string) => {
    if (initiatingGrnId && id === initiatingGrnId && targetGrnId !== initiatingGrnId) return;
    setSelectedSourceIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  };
  const selectedSources = useMemo(() => eligibleSources.filter((g) => selectedSourceIds.includes(g.id)), [eligibleSources, selectedSourceIds]);
  const totalSourceBags = useMemo(() => selectedSources.reduce((acc, g) => acc + (g.closingBags ?? g.bags), 0), [selectedSources]);
  const targetCurrentRemaining = targetGrn.closingBags ?? targetGrn.bags;
  const isTargetLoanHold = targetGrn.loanStatus === 'TAKEN';

  const selectedKeySignature = selectedSourceIds.join(',');
  useEffect(() => {
    repack.setDestinationChamber(targetGrn.chamber || '');
    idempotencyKeyRef.current = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `mrg-${Date.now()}`;
  }, [targetGrn.id, targetGrn.chamber, selectedKeySignature]);
  const sourceRentSummaries = useMergeSourceRentSummaries(facilityId ?? currentGrn.facilityId, targetGrn, selectedSources);

  const metrics = useMemo(() => deriveMergeWizardMetrics({
    targetGrn, targetConfirmation, selectedSources, sourceConfirmations, commodities,
    repackMode: repack.repackMode, repackBagType: repack.repackBagType, repackQuantity: repack.repackQuantity,
    repackSmall: repack.repackSmall, repackBig: repack.repackBig, totalSourceBags, targetCurrentRemaining,
  }), [targetGrn, targetConfirmation, selectedSources, sourceConfirmations, commodities, repack.repackMode, repack.repackBagType, repack.repackQuantity, repack.repackSmall, repack.repackBig, totalSourceBags, targetCurrentRemaining]);

  const handleProceedToStep2 = () => {
    setValidationError(null);
    const err = validateStep2Proceed({ targetGrnId, isTargetLoanHold, targetGrnNumber: targetGrn.grnNumber, targetCurrentRemaining, selectedSourceIds });
    if (err) return setValidationError(err);
    const { initialSourceConfirmations, initialTargetConfirmation, derivedFallback } =
      buildInitialStep2Confirmations(targetGrn, selectedSources, targetCurrentRemaining, totalSourceBags);
    setSourceConfirmations(initialSourceConfirmations);
    setTargetConfirmation(initialTargetConfirmation);
    setConfirmation(derivedFallback);
    repack.applyDerivedRepackDefaults(derivedFallback);
    setStep(2);
  };

  const handleProceedToStep3 = () => {
    setValidationError(null);
    const err = validateStep3Proceed({ selectedSources, sourceConfirmations, targetGrn, targetConfirmation, targetCurrentRemaining, movementDate });
    if (err) return setValidationError(err);
    setStep(3);
  };

  const handleProceedToStep4 = () => { setValidationError(null); setStep(4); };

  const handleMergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const step3Err = validateStep3Proceed({ selectedSources, sourceConfirmations, targetGrn, targetConfirmation, targetCurrentRemaining, movementDate });
    if (step3Err) return setValidationError(step3Err);
    const effectiveChamber = repack.destinationChamber.trim();
    const isTargetLiveSubscription = Boolean(targetGrn && movementDate && isEligibleCurrentLiveSubscriptionGrn({ inwardDate: targetGrn.date, asOfDate: movementDate, rentType: targetGrn.rentType }));
    const err = validateMergeSubmit({
      ...repack, selectedSourceIds, reason, isTargetLoanHold, targetGrnNumber: targetGrn.grnNumber,
      destinationChamber: effectiveChamber, isRepackFilled: metrics.isRepackFilled,
      totalConsolidatedBags: targetCurrentRemaining + totalSourceBags, isTargetLiveSubscription, hasMixedBagFamilies: metrics.hasMixedBagFamilies,
    });
    if (err) return setValidationError(err);

    const primaryConf = sourceConfirmations[selectedSources[0]?.id] ?? confirmation;
    const args = buildMergeExecuteArgs({
      targetGrnId, selectedSourceIds, reason, remarks, movementDate, referenceWeight: repack.referenceWeight,
      effectiveChamber, partyMark: repack.partyMark, targetGrn, targetConfirmation, targetCurrentRemaining,
      isTargetLiveSubscription, sourceConfirmations, idempotencyKey: idempotencyKeyRef.current,
      payloadParams: { ...repack, ...metrics, totalSourceBags, primaryConf },
    });
    await onExecuteMerge(...args);
  };

  return {
    step, setStep, targetGrnId, setTargetGrnId, selectedSourceIds, setSelectedSourceIds,
    movementDate, setMovementDate, reason, setReason, remarks, setRemarks, confirmation, setConfirmation,
    targetConfirmation, setTargetConfirmation, updateTargetConfirmation,
    sourceConfirmations, setSourceConfirmations, updateSourceConfirmation, sourceRentSummaries,
    ...repack, storageMark: targetGrn.storageMark || targetGrn.grnNumber || '', validationError, setValidationError, openGrns, targetGrn, targetSeason,
    eligibleSources, futureSeasonCount, recommendedSwitchGrn, targetOptions, handleTargetChange, handleToggleSource, handleSwitchTarget: handleTargetChange,
    selectedSources, totalSourceBags, targetCurrentRemaining, isTargetLoanHold, ...metrics,
    handleProceedToStep2, handleProceedToStep3, handleProceedToStep4, handleMergeSubmit,
  };
}
