'use client';

import React, { useMemo } from 'react';
import {
  formatInwardAgreedHamaliNotice,
  type BagType,
  type OutwardBagCategory,
  type RentType,
  type YearlyHybridRates,
} from '@cold-storage/contracts';
import { DataTable } from '@/components/ui';
import { breakdownColumns } from './outwardRentBreakdown.helper';
import { buildOutwardBreakdownState } from './outwardRentBreakdownRows.helper';
import styles from './OutwardRentBreakdown.module.css';

export interface OutwardRentBreakdownProps {
  rentType: RentType;
  inwardDate?: Date | string | null;
  deliveryDate: Date | string;
  smallBags: number;
  bigBags: number;
  bagType?: BagType;
  bagCategory?: OutwardBagCategory;
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  monthlyPricing?: import('./outwardRentBreakdown.helper').MonthlyBreakdownPricing;
  periodRatesByKey?: Record<string, { small: number; big: number }>;
  yearlyHybridRates?: YearlyHybridRates;
  completedRentThrough?: Date | string | null;
  lockedPeriodKeys?: string[];
  billedNetRentAmount?: number | null;
  billedHamaliAmount?: number | null;
  seasonalRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  rentMonths?: number | null;
  totalRent: number;
  hamaliRate?: number | null;
  currentCommodityHamaliRate?: number | null;
  excludePeriodKeys?: string[];
  grnNumber?: string;
  hideHeader?: boolean;
  storageOnly?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  caption?: string;
  totalLabel?: string;
  livePeriodLabel?: string;
  reconcileToTotalRent?: boolean;
}

export function OutwardRentBreakdown({
  rentType, inwardDate, deliveryDate, smallBags, bigBags,
  bagType, bagCategory, bagPrice, seasonalBagPrice, monthlyBagPrice,
  periodRatesByKey, yearlyHybridRates, completedRentThrough, lockedPeriodKeys, billedNetRentAmount, billedHamaliAmount,
  monthlyPricing, seasonalRates, monthlyRates, rentMonths, totalRent, hamaliRate,
  currentCommodityHamaliRate, excludePeriodKeys, grnNumber, hideHeader, storageOnly, isRatesInclusiveOfHamali, caption, totalLabel,
  livePeriodLabel, reconcileToTotalRent,
}: OutwardRentBreakdownProps) {
  const totalWithdrawing = smallBags + bigBags;

  const { hamaliAmount, totalAmount, rows, breakdownNotice } = useMemo(
    () =>
      buildOutwardBreakdownState({
        rentType, inwardDate, deliveryDate, smallBags, bigBags, bagType, bagCategory,
        bagPrice, seasonalBagPrice, monthlyBagPrice, periodRatesByKey, yearlyHybridRates, completedRentThrough,
        lockedPeriodKeys, billedNetRentAmount, billedHamaliAmount, monthlyPricing, seasonalRates, monthlyRates,
        rentMonths, totalRent, hamaliRate, excludePeriodKeys, grnNumber,
        isRatesInclusiveOfHamali, livePeriodLabel, reconcileToTotalRent, storageOnly,
      }),
    [
      rentType, inwardDate, deliveryDate, smallBags, bigBags, bagType, bagCategory,
      bagPrice, seasonalBagPrice, monthlyBagPrice, periodRatesByKey, yearlyHybridRates, completedRentThrough,
      lockedPeriodKeys, billedNetRentAmount, billedHamaliAmount, monthlyPricing, seasonalRates, monthlyRates,
      rentMonths, totalRent, hamaliRate, excludePeriodKeys, grnNumber,
      isRatesInclusiveOfHamali, livePeriodLabel, reconcileToTotalRent, storageOnly,
    ],
  );

  if (totalWithdrawing <= 0 || (rows.length === 0 && totalAmount <= 0)) {
    return null;
  }

  const rateNotice = breakdownNotice ?? (!monthlyPricing && hamaliAmount > 0 ? formatInwardAgreedHamaliNotice(hamaliRate, currentCommodityHamaliRate) : null);

  return (
    <div className={hideHeader ? styles.embeddedCard : styles.card} id="outward-rent-breakdown-card">
      <DataTable
        columns={breakdownColumns}
        rows={rows}
        rowKey={(r) => r.id}
        caption={hideHeader ? undefined : (caption ?? 'Outward Rent Calculation Breakdown')}
        footer={
          <tr className={styles.totalRow}>
            <td colSpan={2} style={{ textAlign: 'left' }}>
              {totalLabel ?? 'Total Amount to Pay'}
            </td>
            <td style={{ textAlign: 'right' }} className={styles.totalAmount}>
              ₹{totalAmount.toLocaleString('en-IN')}
            </td>
          </tr>
        }
      />
      {rateNotice && <p className={styles.rateNotice} role="status">{rateNotice}</p>}
    </div>
  );
}
