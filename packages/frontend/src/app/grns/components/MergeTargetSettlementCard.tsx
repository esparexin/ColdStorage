'use client';

import React from 'react';
import { resolveEffectiveGrnRentType, resolveMovementBillingClassification, type Grn } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { OutwardRentBreakdown, type OutwardRentBreakdownProps } from '@/app/deliveries/components/OutwardRentBreakdown';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import type { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import lotStyles from './MergeLotCard.module.css';

export interface MergeTargetSettlementCardProps {
  targetGrn: Grn;
  targetCalc: ReturnType<typeof calculateMergeSourceRentSummary>;
  preview: OutwardRentBreakdownProps;
  movementDate: string;
  targetSummary?: { totalPaid?: number };
}

export function MergeTargetSettlementCard({
  targetGrn, targetCalc, preview, movementDate, targetSummary,
}: MergeTargetSettlementCardProps) {
  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: movementDate,
  });
  const targetPaid = targetSummary?.totalPaid ?? 0;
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

      {hasTargetDues ? (
        <OutwardRentBreakdown {...preview} />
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
