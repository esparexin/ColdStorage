'use client';

import React, { useMemo, useState } from 'react';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { FeedbackStates, StatCard, StatGrid } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { isSettlementBill } from '../hooks/rentDeliveries.helper';
import { useResolvedAccountBillingRates, type ResolvedAccountBillingRates } from '../hooks/useRentBillingCharges';
import { parseMergedGrnNotes, summarizeOutwardRent, useGrnDeliveries } from '../hooks/useGrnDeliveries';
import { GatePassRentBillCard } from './GatePassRentBillCard';
import { OutwardMergedNotesSection } from './OutwardMergedNotesSection';
import { OutwardTransactionCard } from './OutwardTransactionCard';
import styles from './RentOutwardHistoryTab.module.css';

interface RentOutwardHistoryTabProps {
  facilityId: string;
  account: RentSummaryDto;
  preloadedDeliveries?: DeliveryChallan[];
  resolvedRates?: ResolvedAccountBillingRates;
  canPrint?: boolean;
  printingReceiptNum?: string | null;
  onPrintReceipt?: (receiptNumber: string) => void;
}

function enrichWithDeliveryBill(d: DeliveryChallan, account: RentSummaryDto): DeliveryChallan {
  const bill = account.deliveryBills?.find((b) => b.deliveryId === d.id);
  if (!bill) return d;
  return {
    ...d,
    rentTotalPaid: d.rentTotalPaid ?? bill.rentTotalPaid,
    rentRemainingBalance: d.rentRemainingBalance ?? bill.rentRemainingBalance,
    rentPaymentStatus: d.rentPaymentStatus ?? bill.rentPaymentStatus,
  };
}

export function RentOutwardHistoryTab({
  facilityId,
  account,
  preloadedDeliveries,
  resolvedRates,
  canPrint,
  printingReceiptNum,
  onPrintReceipt,
}: RentOutwardHistoryTabProps) {
  const fetched = useGrnDeliveries(preloadedDeliveries ? '' : facilityId, preloadedDeliveries ? '' : account.grnId);
  const rawDeliveries = preloadedDeliveries ?? fetched.deliveries;
  const loading = preloadedDeliveries ? false : fetched.loading;
  const error = preloadedDeliveries ? null : fetched.error;
  const metrics = useMemo(
    () => (preloadedDeliveries ? summarizeOutwardRent(preloadedDeliveries) : fetched.metrics),
    [preloadedDeliveries, fetched.metrics],
  );
  const outwardDeliveries = useMemo(
    () => rawDeliveries.filter((d) => !isSettlementBill(d)),
    [rawDeliveries],
  );
  const settlementBills = useMemo(
    () => rawDeliveries.filter((d) => isSettlementBill(d) && d.status !== 'REVERSED').map((d) => enrichWithDeliveryBill(d, account)),
    [rawDeliveries, account],
  );
  const mergedNotes = useMemo(() => parseMergedGrnNotes(account.remarks), [account.remarks]);
  const [expandedChallanId, setExpandedChallanId] = useState<string | null>(null);

  const localRates = useResolvedAccountBillingRates(account, !resolvedRates);
  const { excludePeriodKeys, agreedRates, monthlyRates, hamaliRate, commodityHamaliRate, ratesLoading } =
    resolvedRates ?? localRates;

  if (loading || ratesLoading) {
    return <FeedbackStates.Loading label="Loading outward rent records..." />;
  }

  if (error) {
    return <Banner message={error} id="outward-history-tab-error" />;
  }

  return (
    <div className={styles.tabContainer}>
      <StatGrid label={`Outward rent summary for ${account.grnNumber}`}>
        <StatCard label="Total Outward Rent" value={`₹${metrics.totalRent.toLocaleString('en-IN')}`} accent="primary" />
        <StatCard label="Delivered Stock" value={`${metrics.totalBags.toLocaleString('en-IN')} bags`} accent="success" />
        <StatCard label="Bag Category Mix" value={`${metrics.smallBags.toLocaleString('en-IN')} S · ${metrics.bigBags.toLocaleString('en-IN')} B`} />
      </StatGrid>

      <OutwardMergedNotesSection mergedNotes={mergedNotes} />

      <div className={styles.sectionHeader}>
        <p className={styles.sectionLabel}>Outward Transactions & Bag Breakdown ({outwardDeliveries.length})</p>
      </div>

      {outwardDeliveries.length === 0 ? (
        <FeedbackStates.Empty message="No outward transactions recorded for this lot yet. Outward rent will be calculated automatically upon dispatch." />
      ) : (
        <div className={styles.outwardList}>
          {outwardDeliveries.map((d) => (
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
              onToggleExpand={() => setExpandedChallanId(expandedChallanId === d.id ? null : d.id)}
            />
          ))}
        </div>
      )}

      {settlementBills.length > 0 && (
        <>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionLabel}>Settlement & Service Bills ({settlementBills.length})</p>
          </div>
          <div className={styles.outwardList}>
            {settlementBills.map((d, idx) => (
              <GatePassRentBillCard
                key={d.id}
                delivery={d}
                index={idx}
                account={account}
                agreedRates={agreedRates}
                monthlyRates={monthlyRates}
                hamaliRate={hamaliRate}
                currentCommodityHamaliRate={commodityHamaliRate}
                excludePeriodKeys={excludePeriodKeys}
                canPrint={canPrint}
                printingReceiptNum={printingReceiptNum}
                onPrintReceipt={onPrintReceipt}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
