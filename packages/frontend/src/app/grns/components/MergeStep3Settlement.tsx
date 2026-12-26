'use client';

import React, { useMemo } from 'react';
import { resolveMovementBillingClassification, type Commodity, type Grn, type RentSummaryDto } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import { deriveStep3SourceContext, deriveStep3TargetContext } from './mergeStep3.helper';
import { MergeTargetSettlementCard } from './MergeTargetSettlementCard';
import { WizardStepActions } from './WizardStepActions';
import lotStyles from './MergeLotCard.module.css';

export interface MergeStep3SettlementProps {
  targetGrn: Grn;
  targetConfirmation?: BagConfirmationValue;
  selectedSources: Grn[];
  sourceConfirmations: Record<string, BagConfirmationValue>;
  sourceRentSummaries?: Record<string, RentSummaryDto>;
  movementDate: string;
  commodities?: Commodity[];
  commodityHamaliRate?: number;
  submitting: boolean;
  onBack: () => void;
  onNext: () => void;
}

export function MergeStep3Settlement({
  targetGrn, targetConfirmation, selectedSources, sourceConfirmations, sourceRentSummaries,
  movementDate, commodities, commodityHamaliRate = 0, submitting, onBack, onNext,
}: MergeStep3SettlementProps) {
  const { targetSummary, targetSeasonalRates, targetMonthlyRates, targetCalc } = useMemo(
    () => deriveStep3TargetContext({
      targetGrn, targetConfirmation, sourceRentSummaries, movementDate, commodities, commodityHamaliRate,
    }),
    [targetGrn, targetConfirmation, sourceRentSummaries, movementDate, commodities, commodityHamaliRate],
  );

  return (
    <div className={lotStyles.stepStack}>
      <div className={lotStyles.stepStack}>
        <MergeTargetSettlementCard
          targetGrn={targetGrn}
          targetCalc={targetCalc}
          targetConfirmation={targetConfirmation}
          targetSeasonalRates={targetSeasonalRates}
          targetMonthlyRates={targetMonthlyRates}
          commodityHamaliRate={commodityHamaliRate}
          movementDate={movementDate}
          targetSummary={targetSummary}
        />

        {selectedSources.map((source) => {
          const conf = sourceConfirmations[source.id];
          const summary = sourceRentSummaries?.[source.id];
          const { rentCalc } = deriveStep3SourceContext({
            source, targetGrnDate: targetGrn.date, conf, summary, movementDate, commodities, commodityHamaliRate,
          });
          const billing = resolveMovementBillingClassification({
            isCompositionVerified: source.isCompositionVerified,
            bagType: source.bagType,
            hamaliSnapshotAmount: source.hamaliAmount,
            computedHamaliAmount: rentCalc.hamaliAmount,
            totalBillAmount: rentCalc.totalAmountToPay,
            totalPaid: 0,
          });

          return (
            <div key={source.id} className={`${lotStyles.lotCard} ${lotStyles.lotCardSurface1}`}>
              <MergeLotHeaderStrip
                title={`Source GRN #${source.grnNumber}`}
                customerName={source.customerName || 'CUSTOMER'}
                inwardDate={source.date}
                bags={source.closingBags ?? source.bags}
                bordered
                rightBadges={<Badge variant={billing.rentBadgeVariant}>{billing.rentBadgeLabel}</Badge>}
              />

              <strong>Completed Rent ₹{rentCalc.totalRent.toLocaleString('en-IN')}</strong>
            </div>
          );
        })}
      </div>

      <WizardStepActions
        onBack={onBack}
        backLabel="Back to Bag Details"
        onNext={onNext}
        nextLabel="Next: Confirm & Save"
        submitting={submitting}
      />
    </div>
  );
}
