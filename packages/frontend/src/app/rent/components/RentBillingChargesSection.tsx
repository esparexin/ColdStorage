'use client';

import React from 'react';
import { isOutwardDeliveryBillId, type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
import { Button, FeedbackStates } from '@/components/ui';
import { useRentBillingCharges, type ResolvedAccountBillingRates } from '../hooks/useRentBillingCharges';
import { calculateConsolidatedGrandTotal, filterUnsettledDeliveries } from '../hooks/collectPayment.helper';
import { GatePassRentBillCard } from './GatePassRentBillCard';
import { RentStorageBreakdownView } from './RentStorageBreakdownView';
import styles from '../page.module.css';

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
  onPrintChallan?: (challanId: string) => void;
}

export function RentBillingChargesSection({
  account,
  selectedDeliveryId,
  originSeason,
  resolvedRates,
  canCollect,
  onCollectDelivery,
  canPrint,
  printingReceiptNum,
  onPrintReceipt,
  onPrintChallan,
}: RentBillingChargesSectionProps) {
  const {
    loading,
    activeDeliveries,
    excludePeriodKeys,
    agreedRates,
    monthlyRates,
    hamaliRate,
    commodityHamaliRate,
    isBilledAtOutward,
    storageRentTotal,
    rows,
  } = useRentBillingCharges(account, originSeason, selectedDeliveryId, resolvedRates);
  const pendingOutward = filterUnsettledDeliveries(activeDeliveries).filter((delivery) => isOutwardDeliveryBillId(delivery.id));
  const consolidatedGrandTotal = calculateConsolidatedGrandTotal(pendingOutward);

  if (!isBilledAtOutward) {
    return (
      <RentStorageBreakdownView
        rentType={account.rentType}
        rows={rows}
        storageRentTotal={storageRentTotal}
      />
    );
  }

  return (
    <div className={styles.billingSection}>
      {loading ? (
        <FeedbackStates.Loading label="Loading outward rent bills..." />
      ) : activeDeliveries.length === 0 ? (
        <FeedbackStates.Empty message="No outward or settlement billing transactions recorded for this lot yet." />
      ) : (
        <div className={styles.gatePassBillsList}>
          {canCollect && account.remainingBalance > 0 && pendingOutward.length > 1 && onCollectDelivery && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 'var(--space-2) var(--space-3)', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
              <div>
                <strong style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)' }}>
                  Multiple Outward Bills Pending ({pendingOutward.length})
                </strong>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                  Pay all pending gate passes in one single payment with a consolidated receipt
                </div>
              </div>
              <Button variant="primary" size="sm" onClick={() => onCollectDelivery?.()}>
                Pay All Dues (₹{consolidatedGrandTotal.toLocaleString('en-IN')})
              </Button>
            </div>
          )}
          {activeDeliveries.map((d, idx) => (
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
              canCollect={canCollect}
              onCollectDelivery={onCollectDelivery}
              canPrint={canPrint}
              printingReceiptNum={printingReceiptNum}
              onPrintReceipt={onPrintReceipt}
              onPrintChallan={onPrintChallan}
            />
          ))}
        </div>
      )}
    </div>
  );
}
