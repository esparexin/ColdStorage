'use client';

import React from 'react';
import { resolveActiveGrnRateType, resolveEffectiveGrnRentType, resolveMovementBillingClassification, resolveRepackedLockedPeriodKeys, type Grn } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import type { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import lotStyles from './MergeLotCard.module.css';

export interface MergeTargetSettlementCardProps {
  targetGrn: Grn;
  targetCalc: ReturnType<typeof calculateMergeSourceRentSummary>;
  preview?: unknown;
  movementDate: string;
  targetSummary?: { totalPaid?: number; remainingBalance?: number; totalDue?: number };
}

export function MergeTargetSettlementCard({
  targetGrn, targetCalc, movementDate, targetSummary,
}: MergeTargetSettlementCardProps) {
  const effectiveRentType = resolveActiveGrnRateType({
    rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: movementDate,
  });
  const targetPaid = targetSummary?.totalPaid ?? 0;
  const existingRemaining = Math.max(0, targetSummary?.remainingBalance ?? 0);
  const hasTargetDues = targetCalc.totalAmountToPay > 0;
  const billing = resolveMovementBillingClassification({
    isCompositionVerified: targetGrn.isCompositionVerified,
    bagType: targetGrn.bagType,
    hamaliSnapshotAmount: targetGrn.hamaliAmount,
    computedHamaliAmount: targetCalc.hamaliAmount,
    totalBillAmount: targetCalc.totalAmountToPay,
    totalPaid: targetPaid,
    isLivePreserved: !hasTargetDues,
    isTargetRole: true,
  });

  return (
    <div className={lotStyles.lotCard}>
      <MergeLotHeaderStrip
        title={`Target GRN #${targetGrn.grnNumber}`}
        customerName={targetGrn.customerName}
        inwardDate={targetGrn.date}
        bags={targetGrn.closingBags ?? targetGrn.bags}
        bordered
        rightBadges={
          billing.rentState !== 'GENERATED_UNPAID' && (
            <Badge variant={billing.rentBadgeVariant}>{billing.rentBadgeLabel}</Badge>
          )
        }
      />

      {existingRemaining > 0 && (
        <div className={lotStyles.footerNoteBox}>
          <div className={lotStyles.footerNoteRow}>
            <span>Existing GRN Outstanding Balance (prior to merge)</span>
            <strong>₹{existingRemaining.toLocaleString('en-IN')}</strong>
          </div>
          {hasTargetDues && (
            <div className={lotStyles.footerNoteRow}>
              <span>Newly Assessed Merge Dues (Completed Storage Rent)</span>
              <strong>₹{targetCalc.totalAmountToPay.toLocaleString('en-IN')}</strong>
            </div>
          )}
        </div>
      )}

      {hasTargetDues ? (
        <OutwardRentBreakdown
          storageOnly hideHeader rentType={resolveEffectiveGrnRentType({ rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: movementDate })}
          inwardDate={targetGrn.date} deliveryDate={movementDate}
          smallBags={targetCalc.isHybrid ? targetCalc.totalBags : targetCalc.smallBags} bigBags={targetCalc.isHybrid ? 0 : targetCalc.bigBags}
          bagType={targetCalc.isHybrid ? 'Hybrid' : 'S/B'} bagCategory={targetCalc.isHybrid ? 'Hybrid' : 'S/B'}
          seasonalBagPrice={targetCalc.hybridSeasonalPrice}
          monthlyBagPrice={targetCalc.hybridMonthlyPrice}
          yearlyHybridRates={targetCalc.yearlyHybridRates} completedRentThrough={targetGrn.completedRentThrough}
          lockedPeriodKeys={targetCalc.isHybrid ? resolveRepackedLockedPeriodKeys(targetGrn) : undefined}
          seasonalRates={targetCalc.seasonalRates} monthlyRates={targetCalc.monthlyRates}
          totalRent={targetCalc.totalAmountToPay} hamaliRate={targetCalc.hamaliRate}
          excludePeriodKeys={targetCalc.excludePeriodKeys} grnNumber={targetGrn.grnNumber} totalLabel="Completed Storage Rent"
        />
      ) : (
        <div className={lotStyles.footerNoteBox}>
          <div className={lotStyles.footerNoteRow}>
            <span>Active {effectiveRentType} subscription preserved — ₹0 due on merge (billed at Outward).</span>
          </div>
        </div>
      )}
    </div>
  );
}
