'use client';

import React from 'react';
import { CheckCircle, Printer } from 'lucide-react';
import type { Grn, InternalMovementRecord, RentPayment } from '@cold-storage/contracts';
import { Button, PRINT_MESSAGES } from '@/components/ui';
import { printHtmlDocument } from '@/lib/print-document';
import styles from './page.module.css';

interface MergeSuccessCardProps {
  mergedTarget: Grn;
  mergedMovement: InternalMovementRecord | null;
  mergedPayment: RentPayment | null;
  mergedPayments?: RentPayment[];
  facilityId: string;
  onViewInward: () => void;
  onReset: () => void;
}

function isRepackingMemo(payment: RentPayment): boolean {
  return Boolean(
    payment.notes?.startsWith('Repacking') ||
    payment.notes?.includes('Hamali') ||
    payment.deliveryId?.startsWith('del-rpk-'),
  );
}

export function MergeSuccessCard({
  mergedTarget,
  mergedMovement,
  mergedPayment,
  mergedPayments = [],
  facilityId,
  onViewInward,
  onReset,
}: MergeSuccessCardProps) {
  const receipts = (mergedPayments.length > 0 ? mergedPayments : mergedPayment ? [mergedPayment] : [])
    .filter((p) => Boolean(p.receiptNumber));
  const hasPaidRepackMemo = receipts.some(isRepackingMemo);

  return (
    <div className={styles.successCard}>
      <div className={styles.successHeader}>
        <CheckCircle size={20} aria-hidden="true" />
        <span>GRN Merge Successfully Executed!</span>
      </div>
      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
        Source batches have been consolidated into surviving GRN <strong>{mergedTarget.grnNumber}</strong>.
      </p>
      <div className={styles.successDetails}>
        {mergedMovement?.mergeInvoiceNumber && (
          <div>
            <span>Service Receipt / Invoice #: </span>
            <strong style={{ color: 'var(--color-primary)' }}>#{mergedMovement.mergeInvoiceNumber}</strong>
          </div>
        )}
        {receipts.map((receipt) => {
          const isRepack = isRepackingMemo(receipt);
          return (
            <div key={receipt.id}>
              <span>{isRepack ? 'Cash Memo (Repacking): ' : `Cash Memo (GRN ${receipt.grnNumber} Settlement): `}</span>
              <strong style={{ color: 'var(--color-success-text)' }}>
                #{receipt.receiptNumber} (₹{receipt.amountPaid.toFixed(2)})
                {receipt.challanNumber ? ` • ${receipt.challanNumber}` : ''}
              </strong>
            </div>
          );
        })}
        {(mergedMovement?.hamaliCharge ?? 0) > 0 && !hasPaidRepackMemo && (
          <div>
            <span>Repacking Bill: </span>
            <strong style={{ color: 'var(--color-warning-text)' }}>
              ₹{(mergedMovement?.hamaliCharge ?? 0).toFixed(2)} (Unpaid / Not Settled)
            </strong>
          </div>
        )}
        <div><span>Customer: </span><strong>{mergedTarget.customerName}</strong></div>
        <div><span>Commodity: </span><strong>{mergedTarget.commodityName} (Chamber {mergedTarget.chamber})</strong></div>
        <div><span>Consolidated Remaining Bags: </span><strong>{mergedTarget.closingBags ?? mergedTarget.bags} Bags</strong></div>
        <div><span>Resulting Bag Type: </span><strong>{mergedTarget.bagType}</strong></div>
        <div><span>Updated Rent Obligation: </span><strong>₹{(mergedTarget.rentAmount ?? 0).toLocaleString('en-IN')}</strong></div>
      </div>
      <div className={styles.successActions}>
        <Button variant="primary" onClick={onViewInward}>View Surviving GRN in Inward</Button>
        {mergedMovement?.id && facilityId && (
          <Button
            variant="secondary"
            leftIcon={<Printer size={14} aria-hidden="true" />}
            onClick={() => printHtmlDocument({
              url: `/api/facilities/${encodeURIComponent(facilityId)}/documents/merge-shifting-invoice/${encodeURIComponent(mergedMovement.id)}`,
              popupBlockedMessage: PRINT_MESSAGES.popupBlocked, failureMessage: PRINT_MESSAGES.grnFailed,
            })}
          >
            Print Merge Invoice
          </Button>
        )}
        {facilityId && receipts.map((receipt) => {
          const isRepack = isRepackingMemo(receipt);
          return (
            <Button
              key={receipt.id}
              variant="secondary"
              leftIcon={<Printer size={14} aria-hidden="true" />}
              onClick={() => printHtmlDocument({
                url: `/api/facilities/${encodeURIComponent(facilityId)}/rent/receipts/${encodeURIComponent(receipt.receiptNumber!)}/print`,
                popupBlockedMessage: PRINT_MESSAGES.popupBlocked, failureMessage: PRINT_MESSAGES.grnFailed,
              })}
            >
              {isRepack ? 'Print Repacking Cash Memo' : `Print GRN ${receipt.grnNumber} Cash Memo`}
            </Button>
          );
        })}
        <Button variant="outline" onClick={onReset}>Perform Another Merge</Button>
      </div>
    </div>
  );
}
