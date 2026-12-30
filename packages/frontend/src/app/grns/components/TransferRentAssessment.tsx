'use client';

import React, { useMemo } from 'react';
import { resolveRepackedLockedPeriodKeys, type Commodity, type Grn, type OutwardBagCategory, type YearlyHybridRates } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import { computeTransferRentAssessment } from './transferRentAssessment.helper';
import styles from './InternalMovementModal.module.css';

export interface TransferRentAssessmentProps {
  currentGrn: Grn;
  remainingBags: number;
  movementDate: string;
  sourceBagCategory: OutwardBagCategory | '';
  sourceQuantity: number | '';
  sourceBagPrice: number | '';
  sourceSeasonalBagPrice?: number | '';
  sourceMonthlyBagPrice?: number | '';
  yearlyHybridRates?: YearlyHybridRates;
  confirmedSmallBags: number | '';
  confirmedBigBags: number | '';
  newCustomerName?: string;
  totalPaid?: number;
  outstandingBalance?: number;
  assessedRent?: number; hamaliRate?: number | null; currentCommodityHamaliRate?: number | null;
  seasonalRates?: { small: number; big: number };
  monthlyRates?: { small: number; big: number };
  commodity?: Commodity | null;
}

export function TransferRentAssessment(props: TransferRentAssessmentProps) {
  const {
    currentGrn,
    remainingBags,
    movementDate,
    sourceBagCategory,
    sourceQuantity,
    sourceBagPrice,
    sourceSeasonalBagPrice,
    sourceMonthlyBagPrice,
    yearlyHybridRates,
    confirmedSmallBags,
    confirmedBigBags,
    newCustomerName,
    totalPaid = 0,
    outstandingBalance, assessedRent, hamaliRate, seasonalRates, monthlyRates, commodity,
  } = props;

  const assessment = useMemo(
    () =>
      computeTransferRentAssessment({
        currentGrn,
        remainingBags,
        movementDate,
        sourceBagCategory,
        sourceQuantity,
        sourceBagPrice,
        sourceSeasonalBagPrice,
        sourceMonthlyBagPrice,
        yearlyHybridRates,
        confirmedSmallBags,
        confirmedBigBags,
        totalPaid,
        outstandingBalance,
        assessedRent,
        hamaliRate,
        seasonalRates,
        monthlyRates,
        commodity,
      }),
    [
      currentGrn, remainingBags, movementDate, sourceBagCategory, sourceQuantity,
      sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice, confirmedSmallBags,
      confirmedBigBags, totalPaid, outstandingBalance, assessedRent, hamaliRate,
      seasonalRates, monthlyRates, commodity, yearlyHybridRates,
    ],
  );

  const detailRows: Array<{ label: string; value: string; color?: string }> = [
    { label: 'GRN Number:', value: currentGrn.grnNumber },
    { label: 'Previous Owner:', value: currentGrn.customerName },
    { label: 'New Owner:', value: newCustomerName || '—' },
    { label: 'Transfer Date:', value: movementDate },
    { label: 'Rent Period:', value: `${assessment.inwardDateStr} to ${movementDate}` },
    { label: 'Total Applicable Dues:', value: `₹${assessment.totalObligation.toLocaleString('en-IN')}` },
    { label: 'Already Paid:', value: `₹${totalPaid.toLocaleString('en-IN')}` },
    {
      label: 'Outstanding Balance:',
      value: `₹${assessment.balance.toLocaleString('en-IN')}`,
      color: assessment.balance > 0 ? 'var(--color-warning-text)' : 'var(--color-success-text)',
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
      <div className={styles.compactCard}>
        <div className={styles.cardHeader}>
          <span>Previous Owner Pending Rent Bill</span>
          <Badge variant={assessment.balance <= 0 ? 'success' : 'warning'}>
            {assessment.balance <= 0 ? 'Settled (₹0 Due)' : `Pending Due: ₹${assessment.balance.toLocaleString('en-IN')}`}
          </Badge>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-1) var(--space-3)' }}>
          {detailRows.map((row) => (
            <div key={row.label} className={styles.detailRow}>
              <span className={styles.detailLabel}>{row.label}</span>
              <span className={styles.detailValue} style={row.color ? { color: row.color } : undefined}>
                {row.value}
              </span>
            </div>
          ))}
        </div>
      </div>
      {assessment.totalObligation > 0 && (
        <OutwardRentBreakdown
          storageOnly hideHeader rentType={assessment.effectiveRentType}
          inwardDate={currentGrn.date} deliveryDate={movementDate}
          smallBags={assessment.isHybrid ? remainingBags : assessment.smallBags}
          bigBags={assessment.isHybrid ? 0 : assessment.bigBags}
          bagType={assessment.isHybrid ? 'Hybrid' : 'S/B'} bagCategory={assessment.isHybrid ? 'Hybrid' : 'S/B'}
          bagPrice={assessment.bagPrice} seasonalBagPrice={assessment.seasonalBagPrice} monthlyBagPrice={assessment.monthlyBagPrice}
          yearlyHybridRates={assessment.isHybrid ? yearlyHybridRates : undefined}
          completedRentThrough={currentGrn.completedRentThrough}
          lockedPeriodKeys={assessment.isHybrid ? resolveRepackedLockedPeriodKeys(currentGrn) : undefined}
          seasonalRates={assessment.resolvedRates.seasonalRates} monthlyRates={assessment.resolvedRates.monthlyRates}
          totalRent={assessment.totalObligation} hamaliRate={hamaliRate ?? currentGrn.activeHamaliRate ?? currentGrn.hamaliRate}
          excludePeriodKeys={assessment.excludePeriodKeys} grnNumber={currentGrn.grnNumber}
          totalLabel="Prior Completed Storage Rent"
        />
      )}
    </div>
  );
}
