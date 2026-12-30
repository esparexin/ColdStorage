'use client';

import React, { useMemo } from 'react';
import { IndianRupee, Printer } from 'lucide-react';
import { resolveUncompletedPeriodKeys, type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
import { Badge, Button, DataTable, type DataTableColumn } from '@/components/ui';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import { findLinkedGatePassPayments, formatGatePassBagSummary, resolveGatePassBillState } from '../hooks/rentDeliveries.helper';
import { GatePassLinkedPayments } from './GatePassLinkedPayments';
import styles from '../page.module.css';

export interface GatePassRentBillCardProps {
  delivery: DeliveryChallan;
  index: number;
  account: RentSummaryDto;
  agreedRates: { small: number; big: number };
  monthlyRates?: { small: number; big: number };
  hamaliRate?: number;
  currentCommodityHamaliRate?: number | null;
  excludePeriodKeys: string[];
  canCollect?: boolean;
  onCollectDelivery?: (delivery: DeliveryChallan) => void;
  canPrint?: boolean;
  printingReceiptNum?: string | null;
  onPrintReceipt?: (receiptNumber: string) => void;
  onPrintChallan?: (challanId: string) => void;
}

const settlementColumns: DataTableColumn<{ id: string; item: string; details: string; amount: number }>[] = [
  { key: 'item', header: 'Description', render: (r) => <span>{r.item}</span> },
  { key: 'details', header: 'Details', render: (r) => <span style={{ color: 'var(--color-text-secondary)' }}>{r.details}</span> },
  { key: 'amount', header: 'Amount', align: 'right', render: (r) => <strong>₹{r.amount.toLocaleString('en-IN')}</strong> },
];

export function GatePassRentBillCard({
  delivery: d, index: idx, account, agreedRates, monthlyRates, hamaliRate,
  currentCommodityHamaliRate, excludePeriodKeys, canCollect, onCollectDelivery,
  canPrint, printingReceiptNum, onPrintReceipt, onPrintChallan,
}: GatePassRentBillCardProps) {
  const {
    deliveryCharge,
    remainingDue,
    totalPaid,
    isSettled,
    isPartiallyPaid,
    isRepackingBill,
    isSettlementBill,
    billLabel,
    dateLabel,
  } = resolveGatePassBillState(account, d);

  const linkedPayments = useMemo(() => findLinkedGatePassPayments(account.payments, d, totalPaid), [account.payments, d, totalPaid]);
  const showOutwardBreakdown = !isSettlementBill || (!isRepackingBill && Boolean(d.periodRatesByKey || d.yearlyHybridRates));
  const effectiveExcludeKeys = useMemo(
    () => (isSettlementBill ? Array.from(new Set([...excludePeriodKeys, ...resolveUncompletedPeriodKeys(account.inwardDate, d.date)])) : excludePeriodKeys),
    [isSettlementBill, excludePeriodKeys, account.inwardDate, d.date],
  );
  const summaryStats = [
    { label: 'Total Bill Amount', value: deliveryCharge, cls: styles.gatePassBillStatValue },
    { label: 'Total Paid', value: totalPaid, cls: styles.gatePassBillStatSuccess },
    { label: 'Balance Due', value: remainingDue, cls: remainingDue > 0 ? styles.gatePassBillStatWarning : styles.gatePassBillStatSuccess },
  ];

  return (
    <div className={styles.gatePassBillCard}>
      <div className={styles.gatePassBillHeader}>
        <div className={styles.gatePassBillTitle}>
          <div className={styles.gatePassBillName}>
            <strong>{`RENT BILL #${idx + 1}: ${billLabel} · ${dateLabel}`}</strong>
            <Badge variant={d.status === 'ISSUED' ? 'success' : 'neutral'}>{d.status}</Badge>
            <Badge variant={isSettled ? 'success' : 'warning'}>
              {isSettled ? 'Settled' : isPartiallyPaid ? 'Partially Paid' : 'Unsettled'}
            </Badge>
          </div>
          <div className={styles.gatePassBillMeta}>
            {`Customer: ${d.customerName} | Commodity: ${d.commodityName} | Bags: ${formatGatePassBagSummary(d, account.bagType)}`}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
          {canPrint && isSettlementBill && onPrintChallan && (
            <Button variant="secondary" size="sm" onClick={() => onPrintChallan(d.id)} isLoading={printingReceiptNum === d.id} disabled={Boolean(printingReceiptNum)} leftIcon={<Printer size={12} aria-hidden="true" />}>
              Print Bill
            </Button>
          )}
          {canCollect && !isSettled && remainingDue > 0 && onCollectDelivery && (
            <Button variant="secondary" size="sm" onClick={() => onCollectDelivery(d)} leftIcon={<IndianRupee size={12} aria-hidden="true" />}>
              {`Collect Rent (₹${remainingDue.toLocaleString('en-IN')})`}
            </Button>
          )}
        </div>
      </div>

      {!showOutwardBreakdown ? (
        <DataTable
          columns={settlementColumns}
          rows={[{ id: d.id, item: isRepackingBill ? 'Repacking' : billLabel, details: d.remarks || `${d.totalBags} bags (${d.smallBags} Small / ${d.bigBags} Big)`, amount: deliveryCharge }]}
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
          seasonalRates={agreedRates} monthlyRates={monthlyRates ?? agreedRates}
          totalRent={d.rentCharge ?? 0} hamaliRate={d.billedHamaliRate ?? hamaliRate}
          currentCommodityHamaliRate={currentCommodityHamaliRate}
          excludePeriodKeys={effectiveExcludeKeys} grnNumber={account.grnNumber}
          totalLabel={isSettlementBill ? 'Total Billed Amount' : undefined} reconcileToTotalRent={true}
        />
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
