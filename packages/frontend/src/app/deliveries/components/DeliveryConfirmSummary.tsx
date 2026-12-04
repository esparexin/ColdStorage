'use client';

import React from 'react';
import { formatInwardAgreedHamaliNotice, resolveInclusiveBillingBreakdown } from '@cold-storage/contracts';
import {
  calculateProRataHamali,
  formatBagCompositionText,
  formatCurrencyAmount,
} from './deliveryConfirmSummary.helper';
import styles from './DeliveryConfirmSummary.module.css';

export interface DeliveryConfirmSummaryProps {
  customerName: string;
  grnNumber: string;
  chamber: string;
  commodityName?: string;
  bagType: string;
  totalBags: number;
  smallBags: number;
  bigBags: number;
  outwardRent: number; hamaliRate?: number | null; currentCommodityHamaliRate?: number | null;
  vehicleNumber?: string;
  gpNumber?: string;
  originalBags?: number | null;
  priorDeliveredBags?: number | null;
  totalHamaliAmount?: number | null;
  inwardHamaliAlreadySettled?: boolean;
  isRatesInclusiveOfHamali?: boolean;
}

export function DeliveryConfirmSummary({
  customerName,
  grnNumber,
  chamber,
  commodityName,
  bagType,
  totalBags,
  smallBags,
  bigBags,
  outwardRent, hamaliRate, currentCommodityHamaliRate, vehicleNumber, gpNumber, originalBags, priorDeliveredBags, totalHamaliAmount,
  inwardHamaliAlreadySettled, isRatesInclusiveOfHamali,
}: DeliveryConfirmSummaryProps) {
  const compositionText = formatBagCompositionText(bagType, totalBags, smallBags, bigBags);
  const hamaliCharge = calculateProRataHamali(totalBags, hamaliRate, {
    originalBags,
    priorDeliveredBags,
    totalHamaliAmount,
  });
  const billing = resolveInclusiveBillingBreakdown({
    grossRentTotal: outwardRent,
    bags: 1,
    hamaliRate: hamaliCharge,
    hasBilledStoragePeriod: outwardRent > 0,
    isRatesInclusiveOfHamali,
    inwardHamaliAlreadySettled,
  });
  const hamaliNotice = billing.inwardHamaliAmount > 0 ? formatInwardAgreedHamaliNotice(hamaliRate, currentCommodityHamaliRate) : null;
  const hamaliText = billing.inwardHamaliAmount > 0 && typeof hamaliRate === 'number'
    ? `${formatCurrencyAmount(billing.inwardHamaliAmount)} (₹${hamaliRate}/bag)${hamaliNotice ? ` — ${hamaliNotice}` : ''}`
    : inwardHamaliAlreadySettled
      ? 'Already Settled'
      : 'Not Applicable';

  return (
    <div className={styles.container}>
      <p className={styles.description}>
        Please confirm the outward delivery details and charges before deduction:
      </p>

      <div className={styles.detailsCard}>
        <div className={styles.grid}>
          <div className={styles.item}>
            <span className={styles.label}>Customer</span>
            <span className={styles.value}>{customerName}</span>
          </div>
          <div className={styles.item}>
            <span className={styles.label}>Consignment (GRN)</span>
            <span className={styles.value}>
              {grnNumber} {commodityName ? `(${commodityName})` : ''}
            </span>
          </div>

          <div className={styles.item}>
            <span className={styles.label}>Chamber</span>
            <span className={styles.value}>{chamber}</span>
          </div>
          <div className={styles.item}>
            <span className={styles.label}>Confirmed Bag Type</span>
            <span className={styles.value}>{bagType}</span>
          </div>

          <div className={styles.item}>
            <span className={styles.label}>Total Bags</span>
            <span className={styles.highlightValue}>{totalBags} Bags</span>
          </div>
          <div className={styles.item}>
            <span className={styles.label}>Bags Breakdown</span>
            <span className={styles.value}>{compositionText}</span>
          </div>

          <div className={styles.item}>
            <span className={styles.label}>Storage Rent (Net)</span>
            <span className={styles.value}>
              {formatCurrencyAmount(billing.netStorageRent)}
            </span>
          </div>
          <div className={styles.item}>
            <span className={styles.label}>Hamali Charges</span>
            <span className={styles.value}>{hamaliText}</span>
          </div>

          <div className={styles.totalRow}>
            <span className={styles.label}>Total Amount to Pay</span>
            <span className={styles.totalPayableValue}>
              {formatCurrencyAmount(billing.totalAmount)}
            </span>
          </div>

          {vehicleNumber && (
            <div className={styles.item}>
              <span className={styles.label}>Vehicle Number</span>
              <span className={styles.value}>{vehicleNumber}</span>
            </div>
          )}
          {gpNumber && (
            <div className={styles.item}>
              <span className={styles.label}>Gate Pass No.</span>
              <span className={styles.value}>{gpNumber}</span>
            </div>
          )}
        </div>
      </div>

      <p className={styles.warningNote}>
        Once finalized, stock will be permanently deducted and this operation cannot be reversed.
      </p>
    </div>
  );
}
