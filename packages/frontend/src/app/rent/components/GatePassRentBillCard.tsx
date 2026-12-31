'use client';

import React, { useMemo } from 'react';
import { IndianRupee } from 'lucide-react';
import { type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
import { Badge, Button, DataTable, type DataTableColumn } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import { findLinkedGatePassPayments, formatGatePassBagSummary, resolveGatePassBillState } from '../hooks/rentDeliveries.helper';
import { resolveBillCardBreakdownContext } from '../hooks/rentBillView.helper';
import { GatePassLinkedPayments } from './GatePassLinkedPayments';
import styles from '../page.module.css';
import accordionStyles from './RentBillingAccordion.module.css';

export interface GatePassRentBillCardProps {
  delivery: DeliveryChallan;
  index: number;
  account: RentSummaryDto;
  agreedRates: { small: number; big: number };
  monthlyRates?: { small: number; big: number };
  hamaliRate?: number;
  currentCommodityHamaliRate?: number | null;
  excludePeriodKeys: string[];
  embedded?: boolean;
  canCollect?: boolean;
  onCollectDelivery?: (delivery: DeliveryChallan) => void;
  canPrint?: boolean;
  printingReceiptNum?: string | null;
  onPrintReceipt?: (receiptNumber: string) => void;
}

const settlementColumns: DataTableColumn<{ id: string; item: string; details: string; amount: number }>[] = [
  { key: 'item', header: 'Description', render: (r) => <span>{r.item}</span> },
  { key: 'details', header: 'Details', render: (r) => <span style={{ color: 'var(--color-text-secondary)' }}>{r.details}</span> },
  { key: 'amount', header: 'Amount', align: 'right', render: (r) => <strong>₹{r.amount.toLocaleString('en-IN')}</strong> },
];

export function GatePassRentBillCard({
  delivery: d, index: idx, account, agreedRates, monthlyRates, hamaliRate,
  currentCommodityHamaliRate, excludePeriodKeys, embedded = false, canCollect, onCollectDelivery,
  canPrint, printingReceiptNum, onPrintReceipt,
}: GatePassRentBillCardProps) {
  const {
    deliveryCharge, remainingDue, totalPaid, isSettled, isPartiallyPaid,
    isRepackingBill, isSettlementBill, billLabel, dateLabel,
  } = resolveGatePassBillState(account, d);

  const linkedPayments = useMemo(
    () => findLinkedGatePassPayments(account.payments, d, totalPaid),
    [account.payments, d, totalPaid],
  );
  const ctx = useMemo(
    () => resolveBillCardBreakdownContext({
      account, delivery: d, isSettlementBill, isRepackingBill, isSettled, isPartiallyPaid,
      excludePeriodKeys, agreedRates, monthlyRates, hamaliRate,
    }),
    [account, d, isSettlementBill, isRepackingBill, isSettled, isPartiallyPaid, excludePeriodKeys, agreedRates, monthlyRates, hamaliRate],
  );
  const summaryStats = [
    { label: 'Total Billed', value: deliveryCharge, cls: styles.gatePassBillStatValue },
    { label: 'Paid', value: totalPaid, cls: styles.gatePassBillStatSuccess },
    { label: 'Remaining Due', value: remainingDue, cls: remainingDue > 0 ? styles.gatePassBillStatWarning : styles.gatePassBillStatSuccess },
  ];

  return (
    <div className={embedded ? accordionStyles.gatePassBillEmbedded : styles.gatePassBillCard}>
      {!embedded && (
        <div className={styles.gatePassBillHeader}>
          <div className={styles.gatePassBillTitle}>
            <div className={styles.gatePassBillName}>
              <strong>{`${billLabel} · ${dateLabel}`}</strong>
              <Badge variant={isSettled ? 'success' : 'warning'}>{ctx.statusLabel}</Badge>
            </div>
            <div className={styles.gatePassBillMeta}>
              {`${ctx.transactionReason} · ${formatGatePassBagSummary(d, account.bagType)} · ${d.customerName}`}
            </div>
          </div>
          {canCollect && !isSettled && remainingDue > 0 && onCollectDelivery && (
            <Button variant="primary" size="sm" onClick={() => onCollectDelivery(d)} leftIcon={<IndianRupee size={12} aria-hidden="true" />}>
              {`Pay ₹${remainingDue.toLocaleString('en-IN')}`}
            </Button>
          )}
        </div>
      )}

      {embedded && (
        <div className={styles.gatePassBillHeader}>
          <div className={styles.gatePassBillMeta}>
            {`Bill #${idx + 1} · ${ctx.transactionReason} · ${formatGatePassBagSummary(d, account.bagType)} · ${d.customerName}`}
          </div>
          {canCollect && !isSettled && remainingDue > 0 && onCollectDelivery && (
            <Button variant="primary" size="sm" onClick={() => onCollectDelivery(d)} leftIcon={<IndianRupee size={12} aria-hidden="true" />}>
              {`Pay ₹${remainingDue.toLocaleString('en-IN')}`}
            </Button>
          )}
        </div>
      )}

      {!isSettled && (
        !ctx.showOutwardBreakdown ? (
          <DataTable
            columns={settlementColumns}
            rows={[{ id: d.id, item: isRepackingBill ? 'Repacking Labor Charge' : billLabel, details: d.remarks || `${d.totalBags} bags (${d.smallBags} Small / ${d.bigBags} Big)`, amount: deliveryCharge }]}
            rowKey={(r) => r.id}
            caption="Settlement bill breakdown"
          />
        ) : (
          <OutwardRentBreakdown
            hideHeader={true} storageOnly={isSettlementBill}
            rentType={account.rentType} inwardDate={account.inwardDate} deliveryDate={d.date}
            smallBags={d.smallBags} bigBags={d.bigBags} bagType={d.bagType} bagCategory={d.bagCategory}
            bagPrice={d.bagPrice} seasonalBagPrice={d.seasonalBagPrice} monthlyBagPrice={d.monthlyBagPrice}
            periodRatesByKey={d.periodRatesByKey} yearlyHybridRates={d.yearlyHybridRates}
            billedNetRentAmount={d.billedNetRentAmount} billedHamaliAmount={d.billedHamaliAmount}
            seasonalRates={ctx.effectiveSeasonalRates} monthlyRates={ctx.effectiveMonthlyRates}
            totalRent={d.rentCharge ?? 0} hamaliRate={ctx.breakdownHamaliRate}
            currentCommodityHamaliRate={currentCommodityHamaliRate}
            excludePeriodKeys={ctx.effectiveExcludeKeys} grnNumber={account.grnNumber}
            totalLabel={isSettlementBill ? 'Total Billed Amount' : undefined} reconcileToTotalRent={true}
          />
        )
      )}

      <div className={styles.gatePassBillFooterSummary}>
        {summaryStats.map((stat) => (
          <div key={stat.label} className={styles.gatePassBillStat}>
            <span className={styles.gatePassBillStatLabel}>{stat.label}</span>
            <strong className={stat.cls}>₹{stat.value.toLocaleString('en-IN')}</strong>
          </div>
        ))}
      </div>

      <GatePassLinkedPayments
        linkedPayments={linkedPayments}
        delivery={d}
        totalPaid={totalPaid}
        deliveryCharge={deliveryCharge}
        canPrint={canPrint}
        printingReceiptNum={printingReceiptNum}
        onPrintReceipt={onPrintReceipt}
      />
    </div>
  );
}
