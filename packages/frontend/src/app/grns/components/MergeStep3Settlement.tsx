'use client';

import React, { useMemo } from 'react';
import { DollarSign } from 'lucide-react';
import { resolveMovementBillingClassification, type Commodity, type Grn, type RentSummaryDto } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import { formatGrnSeasonLabel } from './mergeSeasonDisplay.helper';
import { deriveStep3SourceContext, deriveStep3TargetContext } from './mergeStep3.helper';
import { MergeTargetSettlementCard } from './MergeTargetSettlementCard';
import { WizardStepActions } from './WizardStepActions';
import styles from './InternalMovementModal.module.css';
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
  const { targetSeason, targetSummary, targetSeasonalRates, targetMonthlyRates, targetCalc } = useMemo(
    () => deriveStep3TargetContext({
      targetGrn, targetConfirmation, sourceRentSummaries, movementDate, commodities, commodityHamaliRate,
    }),
    [targetGrn, targetConfirmation, sourceRentSummaries, movementDate, commodities, commodityHamaliRate],
  );

  return (
    <div className={lotStyles.stepStack}>
      <div className={styles.compactCard}>
        <div className={`${styles.cardHeader} ${lotStyles.headerRow}`}>
          <span className={lotStyles.inlineIconRow}>
            <DollarSign size={14} aria-hidden="true" />
            <span>Step 3: Rent Settlement</span>
          </span>
        </div>
      </div>

      <div className={lotStyles.stepStack}>
        <MergeTargetSettlementCard
          targetGrn={targetGrn}
          targetSeason={targetSeason}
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
          const { seasonalRates, monthlyRates, rentCalc, livePeriodLabel } = deriveStep3SourceContext({
            source, targetGrnDate: targetGrn.date, conf, summary, movementDate, commodities, commodityHamaliRate,
          });
          const billing = resolveMovementBillingClassification({
            isCompositionVerified: source.isCompositionVerified,
            bagType: source.bagType,
            hamaliSnapshotAmount: source.hamaliAmount,
            computedHamaliAmount: rentCalc.hamaliAmount,
            totalBillAmount: rentCalc.totalAmountToPay,
            totalPaid: summary?.totalPaid ?? 0,
          });

          return (
            <div key={source.id} className={`${lotStyles.lotCard} ${lotStyles.lotCardSurface1}`}>
              <MergeLotHeaderStrip
                title={`Source GRN #${source.grnNumber}`}
                customerName={source.customerName || 'CUSTOMER'}
                inwardDate={source.date}
                bags={source.closingBags ?? source.bags}
                bordered
                rightBadges={
                  <>
                    <Badge variant="neutral">{formatGrnSeasonLabel(source.date)}</Badge>
                    <Badge variant={billing.lotBadgeVariant}>{billing.lotBadgeLabel}</Badge>
                    <Badge variant={billing.hamaliBadgeVariant}>{billing.hamaliBadgeLabel}</Badge>
                    <Badge variant={billing.rentBadgeVariant}>{billing.rentBadgeLabel}</Badge>
                  </>
                }
              />

              <OutwardRentBreakdown
                hideHeader
                rentType={source.rentType}
                inwardDate={source.date}
                deliveryDate={movementDate}
                smallBags={rentCalc.smallBags}
                bigBags={rentCalc.bigBags}
                bagType={rentCalc.isHybrid ? 'Hybrid' : 'S/B'}
                bagPrice={rentCalc.isHybrid ? (typeof conf?.bagPrice === 'number' && conf.bagPrice > 0 ? conf.bagPrice : source.bagPrice) : undefined}
                seasonalBagPrice={rentCalc.isHybrid ? (typeof conf?.seasonalBagPrice === 'number' && conf.seasonalBagPrice > 0 ? conf.seasonalBagPrice : (typeof conf?.bagPrice === 'number' && conf.bagPrice > 0 ? conf.bagPrice : (source.bagPrice ?? source.smallBagPrice ?? (seasonalRates.small > 0 ? seasonalRates.small : undefined)))) : undefined}
                monthlyBagPrice={rentCalc.isHybrid ? (typeof conf?.monthlyBagPrice === 'number' && conf.monthlyBagPrice > 0 ? conf.monthlyBagPrice : (typeof conf?.bagPrice === 'number' && conf.bagPrice > 0 ? conf.bagPrice : (source.bagPrice ?? (monthlyRates.small > 0 ? monthlyRates.small : undefined)))) : undefined}
                seasonalRates={seasonalRates}
                monthlyRates={monthlyRates}
                totalRent={rentCalc.totalRent}
                hamaliRate={rentCalc.hamaliRate}
                currentCommodityHamaliRate={commodityHamaliRate}
                excludePeriodKeys={rentCalc.excludePeriodKeys}
                grnNumber={source.grnNumber}
                livePeriodLabel={livePeriodLabel}
              />
            </div>
          );
        })}
      </div>

      <WizardStepActions
        onBack={onBack}
        backLabel="Back to Bag Type"
        onNext={onNext}
        nextLabel="Next: Repack & Confirm"
        submitting={submitting}
      />
    </div>
  );
}
