'use client';

import React, { useMemo } from 'react';
import {
  formatInwardAgreedHamaliNotice,
  type BagType,
  type OutwardBagCategory,
  type RentType,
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
  seasonalRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  rentMonths?: number | null;
  totalRent: number;
  hamaliRate?: number | null;
  currentCommodityHamaliRate?: number | null;
  excludePeriodKeys?: string[];
  grnNumber?: string;
  hideHeader?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  caption?: string;
  livePeriodLabel?: string;
  reconcileToTotalRent?: boolean;
}

export function OutwardRentBreakdown({
  rentType, inwardDate, deliveryDate, smallBags, bigBags,
  bagType, bagCategory, bagPrice, seasonalBagPrice, monthlyBagPrice,
  seasonalRates, monthlyRates, rentMonths, totalRent, hamaliRate,
  currentCommodityHamaliRate, excludePeriodKeys, grnNumber, hideHeader, isRatesInclusiveOfHamali, caption,
  livePeriodLabel, reconcileToTotalRent,
}: OutwardRentBreakdownProps) {
  const totalWithdrawing = smallBags + bigBags;

  const { netStorageRent, hamaliAmount, totalAmount, rows } = useMemo(
    () =>
      buildOutwardBreakdownState({
        rentType, inwardDate, deliveryDate, smallBags, bigBags, bagType, bagCategory,
        bagPrice, seasonalBagPrice, monthlyBagPrice, seasonalRates, monthlyRates,
        rentMonths, totalRent, hamaliRate, excludePeriodKeys, grnNumber,
        isRatesInclusiveOfHamali, livePeriodLabel, reconcileToTotalRent,
      }),
    [
      rentType, inwardDate, deliveryDate, smallBags, bigBags, bagType, bagCategory,
      bagPrice, seasonalBagPrice, monthlyBagPrice, seasonalRates, monthlyRates,
      rentMonths, totalRent, hamaliRate, excludePeriodKeys, grnNumber,
      isRatesInclusiveOfHamali, livePeriodLabel, reconcileToTotalRent,
    ],
  );

  if (totalWithdrawing <= 0) {
    return null;
  }

  const rateNotice = hamaliAmount > 0 ? formatInwardAgreedHamaliNotice(hamaliRate, currentCommodityHamaliRate) : null;

  return (
    <div className={hideHeader ? styles.embeddedCard : styles.card} id="outward-rent-breakdown-card">
      <DataTable
        columns={breakdownColumns}
        rows={rows}
        rowKey={(r) => r.id}
        caption={hideHeader ? undefined : (caption ?? 'Outward Rent Calculation Breakdown')}
        footer={
          hamaliAmount > 0 ? (
            <>
              <tr className={styles.totalRow}>
                <td colSpan={2} style={{ textAlign: 'left' }}>
                  Total Storage Rent (Net)
                </td>
                <td style={{ textAlign: 'right' }} className={styles.totalAmount}>
                  ₹{netStorageRent.toLocaleString('en-IN')}
                </td>
              </tr>
              <tr className={styles.totalRow}>
                <td colSpan={2} style={{ textAlign: 'left' }}>
                  Inward Hamali
                </td>
                <td style={{ textAlign: 'right' }} className={styles.totalAmount}>
                  ₹{hamaliAmount.toLocaleString('en-IN')}
                </td>
              </tr>
              <tr className={styles.totalRow}>
                <td colSpan={2} style={{ textAlign: 'left' }}>
                  Total Amount to Pay
                </td>
                <td style={{ textAlign: 'right' }} className={styles.totalAmount}>
                  ₹{totalAmount.toLocaleString('en-IN')}
                </td>
              </tr>
            </>
          ) : (
            <tr className={styles.totalRow}>
              <td colSpan={2} style={{ textAlign: 'left' }}>
                Total Rent Payable
              </td>
              <td style={{ textAlign: 'right' }} className={styles.totalAmount}>
                ₹{totalAmount.toLocaleString('en-IN')}
              </td>
            </tr>
          )
        }
      />
      {rateNotice && <p className={styles.rateNotice} role="status">{rateNotice}</p>}
    </div>
  );
}
