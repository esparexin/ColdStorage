'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  calculateHamaliAmount, isEligibleCurrentLiveSubscriptionGrn, resolveMergedBagType,
  seasonYearForInwardDate,
  type Commodity, type Grn, type OutwardBagCategory, type PaymentMode,
  type RentSummaryDto, type SourceBagConfirmation, type TransferPaymentDecision,
} from '@cold-storage/contracts';
import { requestWithAuth } from '@/lib/api-client';
import { DEFAULT_BAG_CONFIRMATION, deriveAutoInheritedBagComposition, type BagConfirmationValue } from './bagConfirmation.helper';
import {
  filterEligibleTargetGrns, findForwardMergeTarget, partitionMergeSources,
  resolveInitialMergeState, resolveNextSelectedSources,
} from './mergeEligibility.helper';
import {
  canEligibleMergeRepackAgreement,
  deriveMovedAndTargetBags,
  deriveRepackCompositionStatus,
} from './mergeRepackComposition.helper';
import { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { buildMergeExecutionPayload, formatSourceConfirmations } from './mergeExecutionPayload.helper';
import {
  validateMergeSubmit,
  validateStep2Proceed,
  validateStep3Proceed,
} from './mergeStepValidation.helper';
import { useMergeRepackForm } from './useMergeRepackForm';

export interface UseInternalMovementMergeTabProps {
  currentGrn: Grn; facilityId?: string; allGrns: Grn[]; commodities?: Commodity[]; submitting: boolean; initiatingGrnId?: string;
  onExecuteMerge: (
    targetGrnId: string, sourceGrnIds: string[], reason: string, remarks?: string, movementDate?: string,
    additionalRentAmount?: number, repackedSmallBags?: number, repackedBigBags?: number, referenceWeight?: number,
    sourcePaymentAmount?: number, sourcePaymentMode?: PaymentMode, sourceBagCategory?: OutwardBagCategory,
    sourceQuantity?: number, sourceBagPrice?: number, sourceSeasonalBagPrice?: number, sourceMonthlyBagPrice?: number,
    isRepackSelected?: boolean, repackedBagCount?: number, destinationChamber?: string,
    targetSmallBags?: number, targetBigBags?: number, targetBagCategory?: OutwardBagCategory,
    targetQuantity?: number, targetBagPrice?: number, targetSeasonalBagPrice?: number,
    targetMonthlyBagPrice?: number,
    partyMark?: string, storageMark?: string,
    sourceConfirmations?: Record<string, SourceBagConfirmation>,
  ) => Promise<void>;
}

export function useInternalMovementMergeTab({
  currentGrn, facilityId, allGrns, commodities, onExecuteMerge, initiatingGrnId,
}: UseInternalMovementMergeTabProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const openGrns = useMemo(() => allGrns.filter((g) => g.status === 'OPEN'), [allGrns]);
  const [targetGrnId, setTargetGrnId] = useState<string>(() => resolveInitialMergeState(currentGrn, allGrns.filter((g) => g.status === 'OPEN'), initiatingGrnId).initialTargetId);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>(() => resolveInitialMergeState(currentGrn, allGrns.filter((g) => g.status === 'OPEN'), initiatingGrnId).initialSourceIds);
  const [movementDate, setMovementDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState(''); const [remarks, setRemarks] = useState('');
  const [confirmation, setConfirmation] = useState<BagConfirmationValue>(DEFAULT_BAG_CONFIRMATION);
  const [targetConfirmation, setTargetConfirmation] = useState<BagConfirmationValue>(DEFAULT_BAG_CONFIRMATION);
  const [sourceConfirmations, setSourceConfirmations] = useState<Record<string, BagConfirmationValue>>({});
  const updateTargetConfirmation = (patch: Partial<BagConfirmationValue>) => setTargetConfirmation((prev) => ({ ...prev, ...patch }));
  const updateSourceConfirmation = (grnId: string, patch: Partial<BagConfirmationValue>) =>
    setSourceConfirmations((prev) => ({ ...prev, [grnId]: { ...(prev[grnId] ?? DEFAULT_BAG_CONFIRMATION), ...patch } }));
  const settlementDecision: TransferPaymentDecision = 'AGREED_PENDING';
  const settleAmount = 0;
  const paymentMode: PaymentMode = 'Cash';
  const repack = useMergeRepackForm();
  const {
    destinationChamber,
    repackMode, repackBagType, repackSmall, repackBig, repackQuantity,
    repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice, referenceWeight,
  } = repack;
  const [validationError, setValidationError] = useState<string | null>(null);
  const [sourceRentSummaries, setSourceRentSummaries] = useState<Record<string, RentSummaryDto>>({});

  const targetGrn = useMemo(() => openGrns.find((g) => g.id === targetGrnId) ?? currentGrn, [openGrns, targetGrnId, currentGrn]);
  const targetSeason = useMemo(() => seasonYearForInwardDate(targetGrn.date), [targetGrn.date]);
  const { eligibleSources, futureSeasonCount } = useMemo(
    () => partitionMergeSources(
      openGrns, targetGrnId, targetSeason, targetGrn.commodityId, targetGrn.rentType, movementDate, targetGrn.date,
    ),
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

  useEffect(() => {
    repack.setDestinationChamber(targetGrn.chamber || '');
  }, [targetGrn.id, targetGrn.chamber]);

  useEffect(() => {
    const effectiveFacilityId = facilityId ?? currentGrn.facilityId;
    if (!effectiveFacilityId) return;
    const allParticipating = [targetGrn, ...selectedSources];
    for (const grn of allParticipating) {
      if (grn?.id && !sourceRentSummaries[grn.id]) {
        requestWithAuth(`/api/facilities/${encodeURIComponent(effectiveFacilityId)}/rent/grn/${encodeURIComponent(grn.id)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((dto: RentSummaryDto | null) => { if (dto) setSourceRentSummaries((prev) => ({ ...prev, [grn.id]: dto })); })
          .catch(() => {});
      }
    }
  }, [facilityId, currentGrn.facilityId, targetGrn, selectedSources, sourceRentSummaries]);

  const targetCommodity = useMemo(() => commodities?.find((c) => c.id === targetGrn.commodityId), [commodities, targetGrn.commodityId]);
  const commodityHamaliRate = useMemo(() => {
    if (!targetCommodity) return 0;
    return (targetCommodity.isHamaliApplicable ?? (targetCommodity.hamaliRate ?? 0) > 0) ? (targetCommodity.hamaliRate ?? 0) : 0;
  }, [targetCommodity]);

  const { isTargetDiff, isRepackRequired, isRepackFilled, actualRepackedBags } =
    deriveRepackCompositionStatus({ targetGrn, selectedSources, repackMode, repackBagType, repackQuantity, repackSmall, repackBig });

  const isEligibleForRepackAgreement = useMemo(
    () => canEligibleMergeRepackAgreement({ targetGrn, selectedSources, isTargetLoanHold }),
    [targetGrn, selectedSources, isTargetLoanHold],
  );

  const repackHamaliCharge = useMemo(() => {
    if (!repackMode || actualRepackedBags <= 0 || commodityHamaliRate <= 0) return 0;
    return calculateHamaliAmount(actualRepackedBags, commodityHamaliRate);
  }, [repackMode, actualRepackedBags, commodityHamaliRate]);

  const { movedSmall, movedBig, addedBagsToTarget, targetNewRemaining, effectiveIsHybrid } =
    deriveMovedAndTargetBags({ selectedSources, sourceConfirmations, repackMode, repackBagType, isRepackFilled, repackSmall, repackBig, repackQuantity, totalSourceBags, targetCurrentRemaining, targetBagType: targetGrn.bagType, actualRepackedBags });

  const resultingBagType = useMemo(() => resolveMergedBagType({
    targetBagType: targetGrn.bagType,
    sourceBagTypes: effectiveIsHybrid ? ['Hybrid'] : selectedSources.map((s) => s.bagType),
    newSmallBags: repackMode ? movedSmall : (targetGrn.smallBags ?? 0) + movedSmall,
    newBigBags: repackMode ? movedBig : (targetGrn.bigBags ?? 0) + movedBig,
  }), [targetGrn.bagType, targetGrn.smallBags, targetGrn.bigBags, selectedSources, movedSmall, movedBig, effectiveIsHybrid, repackMode]);

  const totalSourceAmountToPay = useMemo(() => selectedSources.reduce((sum, s) => {
    const calc = calculateMergeSourceRentSummary({
      source: s, confirmation: sourceConfirmations[s.id], movementDate, commodityHamaliRate,
      targetGrnDate: targetGrn.date, summary: sourceRentSummaries?.[s.id], commodity: commodities?.find((c) => c.id === s.commodityId),
    });
    return sum + Math.max(0, calc.totalAmountToPay - (sourceRentSummaries?.[s.id]?.totalPaid ?? 0));
  }, 0), [selectedSources, sourceConfirmations, sourceRentSummaries, commodities, movementDate, commodityHamaliRate, targetGrn.date]);

  const handleProceedToStep2 = () => {
    setValidationError(null);
    const err = validateStep2Proceed({ targetGrnId, isTargetLoanHold, targetGrnNumber: targetGrn.grnNumber, targetCurrentRemaining, selectedSourceIds });
    if (err) return setValidationError(err);

    const initialConfirmations: Record<string, BagConfirmationValue> = {};
    for (const s of selectedSources) initialConfirmations[s.id] = deriveAutoInheritedBagComposition([s], s.closingBags ?? s.bags);
    setSourceConfirmations(initialConfirmations);
    setTargetConfirmation(deriveAutoInheritedBagComposition([targetGrn], targetCurrentRemaining));
    const derived = initialConfirmations[selectedSources[0]?.id] ?? deriveAutoInheritedBagComposition(selectedSources, totalSourceBags);
    setConfirmation(derived);
    repack.applyDerivedRepackDefaults(derived);
    setStep(2);
  };

  const handleProceedToStep3 = () => {
    setValidationError(null);
    const err = validateStep3Proceed({
      selectedSources, sourceConfirmations, targetGrn, targetConfirmation, targetCurrentRemaining, movementDate,
    });
    if (err) return setValidationError(err);
    setStep(3);
  };

  const handleProceedToStep4 = () => {
    setValidationError(null);
    setStep(4);
  };

  const handleMergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const effectiveChamber = destinationChamber.trim();
    const totalConsolidatedBags = targetCurrentRemaining + totalSourceBags;
    const isTargetLiveSubscription = Boolean(
      targetGrn && movementDate && isEligibleCurrentLiveSubscriptionGrn({
        inwardDate: targetGrn.date, asOfDate: movementDate, rentType: targetGrn.rentType,
      }),
    );
    const err = validateMergeSubmit({
      selectedSourceIds, reason, isTargetLoanHold, targetGrnNumber: targetGrn.grnNumber,
      destinationChamber: effectiveChamber, repackMode, repackBagType, isRepackFilled,
      repackSmall, repackBig, repackQuantity, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
      totalConsolidatedBags, isTargetLiveSubscription,
    });
    if (err) return setValidationError(err);

    const primaryConf = sourceConfirmations[selectedSources[0]?.id] ?? confirmation;
    const { effSmall, effBig, effQuantity, effBagPrice, effSeasonalPrice, effMonthlyPrice, effRepackedBagCount, resolvedCategory } =
      buildMergeExecutionPayload({ repackMode, repackBagType, repackSmall, repackBig, repackQuantity, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice, isRepackFilled, isRepackRequired, movedSmall, movedBig, totalSourceBags, primaryConf });

    const skipTargetComposition = isTargetLiveSubscription || targetGrn.isCompositionVerified;
    const tSmall = !skipTargetComposition && targetConfirmation.category !== 'Hybrid' && typeof targetConfirmation.smallBags === 'number' ? targetConfirmation.smallBags : undefined;
    const tBig = !skipTargetComposition && targetConfirmation.category !== 'Hybrid' && typeof targetConfirmation.bigBags === 'number' ? targetConfirmation.bigBags : undefined;
    const tCat = !skipTargetComposition ? targetConfirmation.category : undefined;
    const tQty = !skipTargetComposition && targetConfirmation.category === 'Hybrid' ? (typeof targetConfirmation.quantity === 'number' ? targetConfirmation.quantity : targetCurrentRemaining) : undefined;
    const tPrice = !skipTargetComposition && typeof targetConfirmation.bagPrice === 'number' ? targetConfirmation.bagPrice : undefined;
    const tSeasonalPrice = !skipTargetComposition && typeof targetConfirmation.seasonalBagPrice === 'number' ? targetConfirmation.seasonalBagPrice : undefined;
    const tMonthlyPrice = !skipTargetComposition && typeof targetConfirmation.monthlyBagPrice === 'number' ? targetConfirmation.monthlyBagPrice : undefined;

    const formattedSourceConfirmations = formatSourceConfirmations(sourceConfirmations);

    await onExecuteMerge(
      targetGrnId, selectedSourceIds, reason.trim(), remarks.trim() || undefined, movementDate, 0, effSmall, effBig,
      typeof referenceWeight === 'number' && referenceWeight > 0 ? referenceWeight : undefined,
      repackMode && repackHamaliCharge > 0 ? repackHamaliCharge : undefined,
      repackMode && repackHamaliCharge > 0 ? paymentMode : undefined,
      resolvedCategory,
      effQuantity, effBagPrice, effSeasonalPrice, effMonthlyPrice, repackMode, effRepackedBagCount,
      effectiveChamber, tSmall, tBig, tCat, tQty, tPrice, tSeasonalPrice, tMonthlyPrice,
      repack.partyMark.trim() || undefined, (targetGrn.storageMark || targetGrn.grnNumber || '').trim() || undefined,
      formattedSourceConfirmations,
    );
  };

  const targetStorageMark = targetGrn.storageMark || targetGrn.grnNumber || '';

  return {
    step, setStep, targetGrnId, setTargetGrnId, selectedSourceIds, setSelectedSourceIds,
    movementDate, setMovementDate, reason, setReason, remarks, setRemarks, confirmation, setConfirmation,
    targetConfirmation, setTargetConfirmation, updateTargetConfirmation,
    sourceConfirmations, setSourceConfirmations, updateSourceConfirmation, sourceRentSummaries,
    settlementDecision, settleAmount, paymentMode,
    ...repack, storageMark: targetStorageMark, validationError, setValidationError, openGrns, targetGrn, targetSeason,
    eligibleSources, futureSeasonCount, recommendedSwitchGrn, targetOptions, handleTargetChange, handleToggleSource, handleSwitchTarget: handleTargetChange,
    selectedSources, totalSourceBags, targetCurrentRemaining, isTargetLoanHold,
    totalSourcePendingRent: totalSourceAmountToPay, isTargetDiff, isRepackFilled, commodityHamaliRate, actualRepackedBags,
    isEligibleForRepackAgreement,
    repackHamaliCharge, movedSmall, movedBig, addedBagsToTarget, targetNewRemaining,
    resultingBagType, handleProceedToStep2, handleProceedToStep3, handleProceedToStep4, handleMergeSubmit,
  };
}
