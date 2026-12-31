'use client';

import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatChallanTransactionReason, isOutwardDeliveryBillId, type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
import { Badge, Button, FeedbackStates } from '@/components/ui';
import { useRentBillingCharges, type ResolvedAccountBillingRates } from '../hooks/useRentBillingCharges';
import { calculateConsolidatedGrandTotal, filterUnsettledDeliveries } from '../hooks/collectPayment.helper';
import { resolveGatePassBillState } from '../hooks/rentDeliveries.helper';
import { GatePassRentBillCard } from './GatePassRentBillCard';
import { RentStorageBreakdownView } from './RentStorageBreakdownView';
import styles from '../page.module.css';
import accordionStyles from './RentBillingAccordion.module.css';

export interface RentBillingChargesSectionProps {
  account: RentSummaryDto;
  selectedDeliveryId?: string;
  originSeason: number;
  resolvedRates?: ResolvedAccountBillingRates;
  canCollect?: boolean;
  onCollectDelivery?: (delivery?: DeliveryChallan) => void;
  canPrint?: boolean;
  printingReceiptNum?: string | null;
  onPrintReceipt?: (receiptNumber: string) => void;
}

export function RentBillingChargesSection({
  account, selectedDeliveryId, originSeason, resolvedRates, canCollect,
  onCollectDelivery, canPrint, printingReceiptNum, onPrintReceipt,
}: RentBillingChargesSectionProps) {
  const {
    loading, activeDeliveries, excludePeriodKeys, agreedRates, monthlyRates,
    hamaliRate, commodityHamaliRate, isBilledAtOutward, storageRentTotal, rows,
  } = useRentBillingCharges(account, originSeason, selectedDeliveryId, resolvedRates);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const unsettled = filterUnsettledDeliveries(activeDeliveries);
  const pendingOutward = unsettled.filter((d) => isOutwardDeliveryBillId(d.id));
  const pendingSettlement = unsettled.filter((d) => !isOutwardDeliveryBillId(d.id));
  const outwardConsolidatedTotal = calculateConsolidatedGrandTotal(pendingOutward);
  const grandTotalDue = calculateConsolidatedGrandTotal(unsettled);
  const isConsolidatedView = activeDeliveries.length > 1;
  const allExpanded = isConsolidatedView && activeDeliveries.every((d) => expandedIds.has(d.id));

  if (!isBilledAtOutward) {
    return <RentStorageBreakdownView rentType={account.rentType} rows={rows} storageRentTotal={storageRentTotal} />;
  }

  const toggleBill = (id: string) => setExpandedIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const renderCard = (d: DeliveryChallan, idx: number, embedded: boolean) => (
    <GatePassRentBillCard
      key={d.id} delivery={d} index={idx} account={account} agreedRates={agreedRates}
      monthlyRates={monthlyRates} hamaliRate={hamaliRate} currentCommodityHamaliRate={commodityHamaliRate}
      excludePeriodKeys={excludePeriodKeys} embedded={embedded} canCollect={canCollect}
      onCollectDelivery={onCollectDelivery} canPrint={canPrint} printingReceiptNum={printingReceiptNum}
      onPrintReceipt={onPrintReceipt}
    />
  );

  return (
    <div className={styles.billingSection}>
      {loading ? (
        <FeedbackStates.Loading label="Loading outward rent bills..." />
      ) : activeDeliveries.length === 0 ? (
        <FeedbackStates.Empty message="No outward or settlement billing transactions recorded for this lot yet." />
      ) : activeDeliveries.length === 1 ? (
        <div className={styles.gatePassBillsList}>{renderCard(activeDeliveries[0], 0, false)}</div>
      ) : (
        <div className={styles.gatePassBillsList}>
          <div className={accordionStyles.consolidatedBar}>
            <div>
              <span className={accordionStyles.consolidatedHeading}>Consolidated Rent Bill ({activeDeliveries.length} Bills)</span>
              <div className={accordionStyles.consolidatedMeta}>{`Grand Total Due: ₹${grandTotalDue.toLocaleString('en-IN')}`}</div>
            </div>
            <div className={accordionStyles.consolidatedActions}>
              <Button variant="outline" size="sm" aria-expanded={allExpanded}
                onClick={() => setExpandedIds(allExpanded ? new Set() : new Set(activeDeliveries.map((d) => d.id)))}>
                {allExpanded ? 'Collapse All' : 'Expand All'}
              </Button>
              {canCollect && pendingOutward.length > 1 && onCollectDelivery && (
                <Button variant="primary" size="sm" onClick={() => onCollectDelivery()}>
                  {`Pay Outward Dues (₹${outwardConsolidatedTotal.toLocaleString('en-IN')})`}
                </Button>
              )}
            </div>
          </div>
          {pendingSettlement.length > 0 && unsettled.length > 1 && (
            <p className={accordionStyles.mixedScopeNote}>
              Settlement and repacking bills are collected individually; existing consolidated payment applies only to Outward gate-pass bills.
            </p>
          )}
          {activeDeliveries.map((d, idx) => {
            const state = resolveGatePassBillState(account, d);
            const open = expandedIds.has(d.id);
            return (
              <details key={d.id} className={accordionStyles.billAccordion} open={open}>
                <summary className={accordionStyles.billAccordionSummary} onClick={(e) => { e.preventDefault(); toggleBill(d.id); }}>
                  <span className={accordionStyles.billAccordionLeft}>
                    <ChevronRight size={15} className={accordionStyles.billAccordionChevron} aria-hidden="true" />
                    <span>
                      <span className={accordionStyles.billAccordionTitle}>{state.billLabel}</span>
                      <span className={accordionStyles.billAccordionReason}>{`${formatChallanTransactionReason(d)} · ${state.dateLabel}`}</span>
                    </span>
                  </span>
                  <span className={accordionStyles.billAccordionRight}>
                    <Badge variant={state.isSettled ? 'success' : 'warning'}>{state.isSettled ? 'Paid' : state.isPartiallyPaid ? 'Partial' : 'Unpaid'}</Badge>
                    <span className={accordionStyles.billAccordionAmount}>{state.remainingDue > 0 ? `₹${state.remainingDue.toLocaleString('en-IN')} due` : 'Settled'}</span>
                  </span>
                </summary>
                <div className={accordionStyles.billAccordionBody}>{renderCard(d, idx, true)}</div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
