'use client';

import React from 'react';
import { resolveActiveGrnRateType, resolveMovementBillingClassification, type Grn } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import type { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import lotStyles from './MergeLotCard.module.css';

export interface MergeTargetSettlementCardProps {
  targetGrn: Grn;
  targetCalc: ReturnType<typeof calculateMergeSourceRentSummary>;
  targetConfirmation?: BagConfirmationValue;
  targetSeasonalRates: { small: number; big: number };
  targetMonthlyRates: { small: number; big: number };
  commodityHamaliRate: number;
  movementDate: string;
  targetSummary?: { totalPaid?: number };
}

export function MergeTargetSettlementCard({
  targetGrn, targetCalc, movementDate,
}: MergeTargetSettlementCardProps) {
  const effectiveRentType = resolveActiveGrnRateType({
    rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: movementDate,
  });
  const hasTargetDues = targetCalc.totalAmountToPay > 0;
  const billing = resolveMovementBillingClassification({
    isCompositionVerified: targetGrn.isCompositionVerified,
    bagType: targetGrn.bagType,
    hamaliSnapshotAmount: targetGrn.hamaliAmount,
    computedHamaliAmount: targetCalc.hamaliAmount,
    totalBillAmount: targetCalc.totalAmountToPay,
    totalPaid: 0,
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
        rightBadges={<Badge variant={billing.rentBadgeVariant}>{billing.rentBadgeLabel}</Badge>}
      />

      {hasTargetDues ? (
        <strong>Completed Rent ₹{targetCalc.totalRent.toLocaleString('en-IN')}</strong>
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
