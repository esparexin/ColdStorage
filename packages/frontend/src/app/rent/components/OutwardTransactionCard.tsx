'use client';

import React from 'react';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { Badge, Button } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import {
  categorizeOutwardBags,
  deriveOutwardPeriodLabel,
  formatOutwardBagBreakdown,
} from '../hooks/useGrnDeliveries';
import { resolveOutwardEffectiveBagType } from '../hooks/rentDeliveries.helper';
import styles from './RentOutwardHistoryTab.module.css';

interface OutwardTransactionCardProps {
  delivery: DeliveryChallan;
  account: RentSummaryDto;
  agreedRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  hamaliRate?: number;
  currentCommodityHamaliRate?: number | null;
  excludePeriodKeys: string[];
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export function OutwardTransactionCard({
  delivery: d,
  account,
  agreedRates,
  monthlyRates,
  hamaliRate,
  currentCommodityHamaliRate,
  excludePeriodKeys,
  isExpanded,
  onToggleExpand,
}: OutwardTransactionCardProps) {
  const effectiveBagType = resolveOutwardEffectiveBagType(d, account.bagType);
  const category = categorizeOutwardBags(d.smallBags, d.bigBags, effectiveBagType);
  const periodLabel = deriveOutwardPeriodLabel(account.inwardDate, d.date);
  const isReversed = d.status === 'REVERSED';

  return (
    <div className={styles.outwardCard}>
      <div className={styles.cardMain}>
        <div className={styles.cardLeft}>
          <div className={styles.cardHead}>
            <strong className={styles.challanRef}>{d.challanNumber}</strong>
            {d.gpNumber && <span className={styles.gpTag}>Gate Pass: {d.gpNumber}</span>}
            <Badge
              variant={
                category === 'Small' ? 'primary' : category === 'Big' ? 'warning' : 'neutral'
              }
            >
              {category} Bags
            </Badge>
            <Badge variant="neutral">{periodLabel}</Badge>
            <Badge variant={isReversed ? 'danger' : 'success'}>{d.status}</Badge>
          </div>

          <span className={styles.cardMeta}>
            <span>{formatOutwardBagBreakdown(d.smallBags, d.bigBags, effectiveBagType)}</span>
            <span>•</span>
            <span>Dispatched on {new Date(d.date).toLocaleDateString('en-IN')}</span>
            {d.issuedBy && <span>• by {d.issuedBy}</span>}
          </span>

          {(d.remarks || d.vehicleNumber) && (
            <span className={styles.cardNotes}>
              {d.vehicleNumber ? `Vehicle: ${d.vehicleNumber}` : ''}
              {d.vehicleNumber && d.remarks ? ' · ' : ''}
              {d.remarks ? `Remarks: ${d.remarks}` : ''}
            </span>
          )}
        </div>

        <div className={styles.cardRight}>
          <strong className={styles.rentAmount}>
            ₹{(d.rentCharge ?? 0).toLocaleString('en-IN')}
          </strong>
          <span className={styles.rentFormula}>
            {isReversed ? 'Reversed / Voided' : 'Calculated at Outward'}
          </span>
          {!isReversed && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleExpand}
              aria-expanded={isExpanded}
            >
              {isExpanded ? 'Hide Breakdown' : 'View Breakdown'}
            </Button>
          )}
        </div>
      </div>

      {isExpanded && !isReversed && (
        <div className={styles.breakdownContainer}>
          <OutwardRentBreakdown
            hideHeader
            rentType={account.rentType}
            inwardDate={account.inwardDate}
            deliveryDate={d.date}
            smallBags={d.smallBags}
            bigBags={d.bigBags}
            bagType={d.bagType}
            bagCategory={d.bagCategory}
            bagPrice={d.bagPrice}
            seasonalBagPrice={d.seasonalBagPrice}
            monthlyBagPrice={d.monthlyBagPrice}
            periodRatesByKey={d.periodRatesByKey}
            yearlyHybridRates={d.yearlyHybridRates}
            billedNetRentAmount={d.billedNetRentAmount}
            billedHamaliAmount={d.billedHamaliAmount}
            seasonalRates={agreedRates}
            monthlyRates={monthlyRates}
            totalRent={d.rentCharge ?? 0}
            hamaliRate={d.billedHamaliRate ?? hamaliRate}
            currentCommodityHamaliRate={currentCommodityHamaliRate}
            excludePeriodKeys={excludePeriodKeys}
            grnNumber={account.grnNumber}
            reconcileToTotalRent={true}
          />
        </div>
      )}
    </div>
  );
}
