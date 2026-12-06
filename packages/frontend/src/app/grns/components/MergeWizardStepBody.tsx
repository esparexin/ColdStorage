'use client';

import React from 'react';
import { isHybridBagCategory, type Commodity } from '@cold-storage/contracts';
import { MergeStep1Batches } from './MergeStep1Batches';
import { MergeStep2BagType } from './MergeStep2BagType';
import { MergeStep3Settlement } from './MergeStep3Settlement';
import { MergeStep4RepackConfirm } from './MergeStep4RepackConfirm';
import type { useInternalMovementMergeTab } from './useInternalMovementMergeTab';

interface MergeWizardStepBodyProps {
  merge: ReturnType<typeof useInternalMovementMergeTab>;
  commodities?: Commodity[];
  submitting: boolean;
  initiatingGrnId?: string;
}

export function MergeWizardStepBody({
  merge,
  commodities,
  submitting,
  initiatingGrnId,
}: MergeWizardStepBodyProps) {
  const isTargetHybrid =
    merge.targetGrn.bagType === 'Hybrid' || isHybridBagCategory(merge.targetGrn.bagType);

  if (merge.step === 1) {
    return (
      <MergeStep1Batches
        openGrns={merge.openGrns}
        targetOptions={merge.targetOptions}
        targetGrnId={merge.targetGrnId}
        onTargetGrnChange={merge.handleTargetChange}
        targetGrn={merge.targetGrn}
        targetSeason={merge.targetSeason}
        targetCurrentRemaining={merge.targetCurrentRemaining}
        isTargetHybrid={isTargetHybrid}
        eligibleSources={merge.eligibleSources}
        selectedSourceIds={merge.selectedSourceIds}
        selectedSources={merge.selectedSources}
        totalSourceBags={merge.totalSourceBags}
        futureSeasonCount={merge.futureSeasonCount}
        recommendedSwitchGrn={merge.recommendedSwitchGrn}
        onSwitchTarget={merge.handleSwitchTarget}
        submitting={submitting}
        onToggleSource={merge.handleToggleSource}
        onNext={merge.handleProceedToStep2}
        initiatingGrnId={initiatingGrnId}
        hasMixedBagFamilies={merge.hasMixedBagFamilies}
      />
    );
  }

  if (merge.step === 2) {
    return (
      <MergeStep2BagType
        sourceConfirmations={merge.sourceConfirmations}
        onSourceConfirmationChange={merge.updateSourceConfirmation}
        targetConfirmation={merge.targetConfirmation}
        onTargetConfirmationChange={merge.updateTargetConfirmation}
        totalSourceBags={merge.totalSourceBags}
        movementDate={merge.movementDate}
        selectedSources={merge.selectedSources}
        commodityHamaliRate={merge.commodityHamaliRate}
        targetGrn={merge.targetGrn}
        targetSeason={merge.targetSeason}
        targetCurrentRemaining={merge.targetCurrentRemaining}
        isTargetHybrid={isTargetHybrid}
        targetGrnDate={merge.targetGrn.date}
        commodities={commodities}
        submitting={submitting}
        onBack={() => merge.setStep(1)}
        onNext={merge.handleProceedToStep3}
        sourceRentSummaries={merge.sourceRentSummaries}
      />
    );
  }

  if (merge.step === 3) {
    return (
      <MergeStep3Settlement
        targetGrn={merge.targetGrn}
        targetConfirmation={merge.targetConfirmation}
        selectedSources={merge.selectedSources}
        sourceConfirmations={merge.sourceConfirmations}
        sourceRentSummaries={merge.sourceRentSummaries}
        movementDate={merge.movementDate}
        commodities={commodities}
        commodityHamaliRate={merge.commodityHamaliRate}
        submitting={submitting}
        onBack={() => merge.setStep(2)}
        onNext={merge.handleProceedToStep4}
      />
    );
  }

  return (
    <MergeStep4RepackConfirm
      destinationChamber={merge.destinationChamber}
      onDestinationChamberChange={merge.setDestinationChamber}
      partyMark={merge.partyMark}
      onPartyMarkChange={merge.setPartyMark}
      storageMark={merge.storageMark}
      repackMode={merge.repackMode}
      onRepackModeChange={(act) => {
        merge.setValidationError(null);
        merge.setRepackMode(act);
        if (!act) {
          merge.setRepackSmall('');
          merge.setRepackBig('');
          merge.setRepackQuantity('');
          merge.setReferenceWeight('');
        }
      }}
      repackBagType={merge.repackBagType}
      onRepackBagTypeChange={merge.setRepackBagType}
      repackSmall={merge.repackSmall}
      onRepackSmallChange={merge.setRepackSmall}
      repackBig={merge.repackBig}
      onRepackBigChange={merge.setRepackBig}
      repackQuantity={merge.repackQuantity}
      onRepackQuantityChange={merge.setRepackQuantity}
      repackSeasonalBagPrice={merge.repackSeasonalBagPrice}
      onRepackSeasonalBagPriceChange={merge.setRepackSeasonalBagPrice}
      repackMonthlyBagPrice={merge.repackMonthlyBagPrice}
      onRepackMonthlyBagPriceChange={merge.setRepackMonthlyBagPrice}
      totalSourceBags={merge.totalSourceBags}
      totalConsolidatedBags={merge.targetCurrentRemaining + merge.totalSourceBags}
      referenceWeight={merge.referenceWeight}
      onReferenceWeightChange={merge.setReferenceWeight}
      repackHamaliCharge={merge.repackHamaliCharge}
      actualRepackedBags={merge.actualRepackedBags}
      commodityHamaliRate={merge.commodityHamaliRate}
      movementDate={merge.movementDate}
      onMovementDateChange={merge.setMovementDate}
      targetGrn={merge.targetGrn}
      reason={merge.reason}
      onReasonChange={merge.setReason}
      remarks={merge.remarks}
      onRemarksChange={merge.setRemarks}
      selectedSourcesCount={merge.selectedSources.length}
      submitting={submitting}
      onBack={() => merge.setStep(3)}
      commodities={commodities}
      hasMixedBagFamilies={merge.hasMixedBagFamilies}
    />
  );
}
