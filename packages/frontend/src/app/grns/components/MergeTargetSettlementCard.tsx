'use client';

import React from 'react';
import { resolveEffectiveGrnRentType, type Grn } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import { deriveLivePeriodLabel } from '@/app/deliveries/components/outwardRentBreakdown.helper';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import type { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { formatGrnSeasonLabel } from './mergeSeasonDisplay.helper';
import lotStyles from './MergeLotCard.module.css';

export interface MergeTargetSettlementCardProps {
  targetGrn: Grn;
  targetSeason: number;
  targetCalc: ReturnType<typeof calculateMergeSourceRentSummary>;
  targetConfirmation?: BagConfirmationValue;
  targetSeasonalRates: { small: number; big: number };
  targetMonthlyRates: { small: number; big: number };
  commodityHamaliRate: number;
  movementDate: string;
  targetSummary?: { totalPaid?: number };
}

export function MergeTargetSettlementCard({
  targetGrn, targetSeason, targetCalc, targetConfirmation, targetSeasonalRates,
  targetMonthlyRates, commodityHamaliRate, movementDate, targetSummary,
}: MergeTargetSettlementCardProps) {
  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: movementDate,
  });
  const targetPaid = targetSummary?.totalPaid ?? 0;
  const hasTargetDues = targetCalc.totalAmountToPay > 0;
  const isTargetSettled =
    targetCalc.totalAmountToPay === 0 ||
    (targetPaid >= targetCalc.totalAmountToPay && targetCalc.totalAmountToPay > 0);

  return (
    <div className={lotStyles.lotCard}>
      <MergeLotHeaderStrip
        title={`Target GRN #${targetGrn.grnNumber}`}
        customerName={targetGrn.customerName}
        inwardDate={targetGrn.date}
        bags={targetGrn.closingBags ?? targetGrn.bags}
        bordered
        rightBadges={
          <>
            <Badge variant="neutral">Season {targetSeason}</Badge>
            <Badge variant={targetGrn.hamaliAmount != null ? 'success' : targetCalc.hamaliAmount > 0 ? 'warning' : 'neutral'}>
              {targetGrn.hamaliAmount != null ? `Inward Hamali: Generated (₹${targetCalc.hamaliAmount})` : targetCalc.hamaliAmount > 0 ? `Inward Hamali: Will Lock (₹${targetCalc.hamaliAmount})` : 'Inward Hamali: Exempt'}
            </Badge>
            {hasTargetDues ? (
              <Badge variant={isTargetSettled ? 'success' : 'neutral'}>
                {isTargetSettled ? 'Settled (₹0 Due)' : 'Pending Settlement'}
              </Badge>
            ) : (
              <Badge variant="success">Preserved Active Subscription (₹0 Merge Dues)</Badge>
            )}
          </>
        }
      />

      <OutwardRentBreakdown
        hideHeader
        rentType={targetGrn.rentType}
        inwardDate={targetGrn.date}
        deliveryDate={movementDate}
        smallBags={targetCalc.smallBags}
        bigBags={targetCalc.bigBags}
        bagType={targetCalc.isHybrid ? 'Hybrid' : 'S/B'}
        bagPrice={
          targetCalc.isHybrid
            ? typeof targetConfirmation?.bagPrice === 'number' && targetConfirmation.bagPrice > 0
              ? targetConfirmation.bagPrice
              : targetGrn.bagPrice
            : undefined
        }
        seasonalBagPrice={
          targetCalc.isHybrid
            ? typeof targetConfirmation?.seasonalBagPrice === 'number' && targetConfirmation.seasonalBagPrice > 0
              ? targetConfirmation.seasonalBagPrice
              : typeof targetConfirmation?.bagPrice === 'number' && targetConfirmation.bagPrice > 0
                ? targetConfirmation.bagPrice
                : targetGrn.bagPrice ?? targetGrn.smallBagPrice ?? (targetSeasonalRates.small > 0 ? targetSeasonalRates.small : undefined)
            : undefined
        }
        monthlyBagPrice={
          targetCalc.isHybrid
            ? typeof targetConfirmation?.monthlyBagPrice === 'number' && targetConfirmation.monthlyBagPrice > 0
              ? targetConfirmation.monthlyBagPrice
              : typeof targetConfirmation?.bagPrice === 'number' && targetConfirmation.bagPrice > 0
                ? targetConfirmation.bagPrice
                : targetGrn.bagPrice ?? (targetMonthlyRates.small > 0 ? targetMonthlyRates.small : undefined)
            : undefined
        }
        seasonalRates={targetSeasonalRates}
        monthlyRates={targetMonthlyRates}
        totalRent={targetCalc.totalRent}
        hamaliRate={targetCalc.hamaliRate}
        currentCommodityHamaliRate={commodityHamaliRate}
        excludePeriodKeys={targetCalc.excludePeriodKeys}
        grnNumber={targetGrn.grnNumber}
        livePeriodLabel={deriveLivePeriodLabel(movementDate, targetCalc.excludePeriodKeys)}
      />

      <div className={lotStyles.footerNoteBox}>
        <div className={lotStyles.footerNoteRow}>
          <span>Existing Target Stock ({targetGrn.closingBags ?? targetGrn.bags} bags):</span>
          <span style={{ fontWeight: 'var(--font-semibold)' }}>
            {hasTargetDues
              ? `Active Season (${formatGrnSeasonLabel(movementDate)}) Preserved (Billed at Outward)`
              : `Preserved under active ${effectiveRentType} subscription (₹0 Merge Dues)`}
          </span>
        </div>
      </div>
    </div>
  );
}
