'use client';

import React, { useMemo, useState } from 'react';
import {
  isRepackFamilyBillId,
  toExcludedPeriodKeys,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { useCommodityRates } from '@/app/commodities/hooks/useCommodityRates';
import { FeedbackStates, StatCard, StatGrid } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import {
  resolveBillingHamaliRate,
  resolveBillingOutwardRates,
  selectBillingCommodityRates,
} from '../hooks/rentBillingCharges.helper';
import { parseMergedGrnNotes, useGrnDeliveries } from '../hooks/useGrnDeliveries';
import { OutwardMergedNotesSection } from './OutwardMergedNotesSection';
import { OutwardTransactionCard } from './OutwardTransactionCard';
import styles from './RentOutwardHistoryTab.module.css';

interface RentOutwardHistoryTabProps {
  facilityId: string;
  account: RentSummaryDto;
}

export function RentOutwardHistoryTab({ facilityId, account }: RentOutwardHistoryTabProps) {
  const { deliveries: rawDeliveries, loading, error, metrics } = useGrnDeliveries(
    facilityId,
    account.grnId,
  );
  const deliveries = useMemo(
    () => rawDeliveries.filter((d) => !isRepackFamilyBillId(d.id)),
    [rawDeliveries],
  );
  const mergedNotes = useMemo(() => parseMergedGrnNotes(account.remarks), [account.remarks]);
  const [expandedChallanId, setExpandedChallanId] = useState<string | null>(null);

  const { rates: commodityRates, hamaliRate: commodityHamaliRate } = useCommodityRates(
    account.commodityId ?? null,
  );
  const { activeCommodityRate, monthlyCommodityRate } = useMemo(
    () => selectBillingCommodityRates(commodityRates, account.rentType),
    [commodityRates, account.rentType],
  );
  const agreedRates = useMemo(
    () => resolveBillingOutwardRates(account, activeCommodityRate),
    [account, activeCommodityRate],
  );
  const monthlyRates = useMemo(
    () =>
      monthlyCommodityRate
        ? { small: monthlyCommodityRate.smallRate, big: monthlyCommodityRate.bigRate }
        : agreedRates,
    [monthlyCommodityRate, agreedRates],
  );
  const hamaliRate = useMemo(
    () => resolveBillingHamaliRate(account, { hamaliRate: commodityHamaliRate }),
    [account, commodityHamaliRate],
  );

  const excludePeriodKeys = useMemo(
    () => toExcludedPeriodKeys(account.extensions ?? []),
    [account.extensions],
  );

  if (loading) {
    return <FeedbackStates.Loading label="Loading outward rent records..." />;
  }

  if (error) {
    return <Banner message={error} id="outward-history-tab-error" />;
  }

  return (
    <div className={styles.tabContainer}>
      <StatGrid label={`Outward rent summary for ${account.grnNumber}`}>
        <StatCard
          label="Total Outward Rent"
          value={`₹${metrics.totalRent.toLocaleString('en-IN')}`}
          accent="primary"
        />
        <StatCard
          label="Delivered Stock"
          value={`${metrics.totalBags.toLocaleString('en-IN')} bags`}
          accent="success"
        />
        <StatCard
          label="Bag Category Mix"
          value={`${metrics.smallBags.toLocaleString('en-IN')} S · ${metrics.bigBags.toLocaleString('en-IN')} B`}
        />
      </StatGrid>

      <OutwardMergedNotesSection mergedNotes={mergedNotes} />

      <div className={styles.sectionHeader}>
        <p className={styles.sectionLabel}>
          Outward Transactions & Bag Breakdown ({deliveries.length})
        </p>
      </div>

      {deliveries.length === 0 ? (
        <FeedbackStates.Empty message="No outward transactions recorded for this lot yet. Outward rent will be calculated automatically upon dispatch." />
      ) : (
        <div className={styles.outwardList}>
          {deliveries.map((d) => (
            <OutwardTransactionCard
              key={d.id}
              delivery={d}
              account={account}
              agreedRates={agreedRates}
              monthlyRates={monthlyRates}
              hamaliRate={hamaliRate}
              currentCommodityHamaliRate={commodityHamaliRate}
              excludePeriodKeys={excludePeriodKeys}
              isExpanded={expandedChallanId === d.id}
              onToggleExpand={() =>
                setExpandedChallanId(expandedChallanId === d.id ? null : d.id)
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
