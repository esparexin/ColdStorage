'use client';

import React, { useMemo } from 'react';
import {
  calculateHamaliAmount,
  isHybridBagCategory,
  resolveActiveSubscriptionPeriodKey,
  resolveUncompletedPeriodKeys,
  type Grn,
  type OutwardBagCategory,
} from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import { computeOutwardRentCharge } from '@/app/deliveries/hooks/deliveryRent.helper';
import { resolveTransferRates } from './transferRentRates.helper';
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
  confirmedSmallBags: number | '';
  confirmedBigBags: number | '';
  newCustomerName?: string;
  totalPaid?: number;
  outstandingBalance?: number;
  assessedRent?: number;
  hamaliRate?: number | null;
  seasonalRates?: { small: number; big: number };
  monthlyRates?: { small: number; big: number };
}

export function TransferRentAssessment({
  currentGrn,
  remainingBags,
  movementDate,
  sourceBagCategory,
  sourceQuantity,
  sourceBagPrice,
  sourceSeasonalBagPrice,
  sourceMonthlyBagPrice,
  confirmedSmallBags,
  confirmedBigBags,
  newCustomerName,
  totalPaid = 0,
  outstandingBalance,
  assessedRent: propAssessedRent,
  hamaliRate,
  seasonalRates: propSeasonalRates,
  monthlyRates: propMonthlyRates,
}: TransferRentAssessmentProps) {
  const isHybrid = isHybridBagCategory(sourceBagCategory);
  const smallBags = isHybrid
    ? (typeof sourceQuantity === 'number' ? sourceQuantity : remainingBags)
    : (typeof confirmedSmallBags === 'number' ? confirmedSmallBags : currentGrn.smallBags ?? 0);
  const bigBags = isHybrid ? 0 : (typeof confirmedBigBags === 'number' ? confirmedBigBags : currentGrn.bigBags ?? 0);

  const resolvedRates = useMemo(
    () => {
      if (propSeasonalRates && propMonthlyRates) {
        return { seasonalRates: propSeasonalRates, monthlyRates: propMonthlyRates };
      }
      return resolveTransferRates(currentGrn);
    },
    [currentGrn, propSeasonalRates, propMonthlyRates],
  );

  const excludePeriodKeys = useMemo(
    () => (currentGrn.date ? resolveUncompletedPeriodKeys(currentGrn.date, movementDate) : []),
    [currentGrn.date, movementDate],
  );

  const livePeriodLabel = useMemo(() => {
    if (!movementDate) return undefined;
    const activeKey = resolveActiveSubscriptionPeriodKey(movementDate);
    if (activeKey && excludePeriodKeys.includes(activeKey)) {
      const yr = new Date(movementDate).getFullYear();
      return activeKey.startsWith('SEASON')
        ? `(${yr}) Mar - Dec`
        : activeKey.startsWith('JANUARY')
        ? `Jan ${yr}`
        : `Feb ${yr}`;
    }
    return undefined;
  }, [movementDate, excludePeriodKeys]);

  const calculatedRent = useMemo(() => {
    if (propAssessedRent !== undefined) return propAssessedRent;
    return computeOutwardRentCharge({
      rentType: currentGrn.rentType,
      bagCategory: (sourceBagCategory || 'S/B') as OutwardBagCategory,
      smallBags,
      bigBags,
      quantity: isHybrid ? smallBags : undefined,
      manualBagPrice: typeof sourceBagPrice === 'number' ? sourceBagPrice : undefined,
      seasonalBagPrice: typeof sourceSeasonalBagPrice === 'number' ? sourceSeasonalBagPrice : undefined,
      monthlyBagPrice: typeof sourceMonthlyBagPrice === 'number' ? sourceMonthlyBagPrice : undefined,
      inwardDate: currentGrn.date,
      deliveryDate: movementDate,
      smallBagPrice: currentGrn.smallBagPrice ?? resolvedRates.seasonalRates.small,
      bigBagPrice: currentGrn.bigBagPrice ?? resolvedRates.seasonalRates.big,
      bagPrice: currentGrn.bagPrice,
      monthlySmallBagPrice: resolvedRates.monthlyRates.small,
      monthlyBigBagPrice: resolvedRates.monthlyRates.big,
      excludePeriodKeys,
    });
  }, [
    propAssessedRent, currentGrn, sourceBagCategory, smallBags, bigBags, isHybrid,
    sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice, movementDate, resolvedRates, excludePeriodKeys,
  ]);

  const totalRent = propAssessedRent ?? calculatedRent;
  const hamaliCharge = typeof currentGrn.hamaliAmount === 'number' && currentGrn.hamaliAmount >= 0
    ? currentGrn.hamaliAmount
    : (typeof hamaliRate === 'number' && hamaliRate > 0
        ? calculateHamaliAmount(currentGrn.bags, hamaliRate)
        : 0);
  const totalObligation = totalRent + hamaliCharge;
  const balance = outstandingBalance !== undefined ? outstandingBalance : Math.max(0, totalObligation - totalPaid);
  const inwardDateStr = currentGrn.date ? new Date(currentGrn.date).toISOString().slice(0, 10) : '—';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
      <div className={styles.compactCard}>
        <div className={styles.cardHeader}>
          <span>Previous Owner Pending Rent Bill</span>
          <Badge variant={balance <= 0 ? 'success' : 'warning'}>
            {balance <= 0 ? 'Settled (₹0 Due)' : `Pending Due: ₹${balance.toLocaleString('en-IN')}`}
          </Badge>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-1) var(--space-3)' }}>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>GRN Number:</span>
            <span className={styles.detailValue}>{currentGrn.grnNumber}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Previous Owner:</span>
            <span className={styles.detailValue}>{currentGrn.customerName}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>New Owner:</span>
            <span className={styles.detailValue}>{newCustomerName || '—'}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Transfer Date:</span>
            <span className={styles.detailValue}>{movementDate}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Rent Period:</span>
            <span className={styles.detailValue}>{inwardDateStr} to {movementDate}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Total Applicable Dues:</span>
            <span className={styles.detailValue}>₹{totalObligation.toLocaleString('en-IN')}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Already Paid:</span>
            <span className={styles.detailValue}>₹{totalPaid.toLocaleString('en-IN')}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Outstanding Balance:</span>
            <span className={styles.detailValue} style={{ color: balance > 0 ? 'var(--color-warning-text)' : 'var(--color-success-text)' }}>
              ₹{balance.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      </div>

      <OutwardRentBreakdown
        rentType={currentGrn.rentType}
        inwardDate={currentGrn.date}
        deliveryDate={movementDate}
        smallBags={smallBags}
        bigBags={bigBags}
        bagCategory={(sourceBagCategory || 'S/B') as OutwardBagCategory}
        bagPrice={isHybrid ? (typeof sourceBagPrice === 'number' ? sourceBagPrice : currentGrn.bagPrice) : undefined}
        seasonalBagPrice={isHybrid && typeof sourceSeasonalBagPrice === 'number' ? sourceSeasonalBagPrice : undefined}
        monthlyBagPrice={isHybrid && typeof sourceMonthlyBagPrice === 'number' ? sourceMonthlyBagPrice : undefined}
        seasonalRates={resolvedRates.seasonalRates}
        monthlyRates={resolvedRates.monthlyRates}
        totalRent={totalRent}
        hamaliRate={hamaliRate}
        excludePeriodKeys={excludePeriodKeys}
        caption="Rent Breakdown"
        livePeriodLabel={livePeriodLabel}
      />
    </div>
  );
}
