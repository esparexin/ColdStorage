'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import type { DeliveryChallan } from '@cold-storage/contracts';
import { Badge, Button } from '@/components/ui';
import {
  computeLinkedPaymentApplied,
  type RentSummaryPayment,
} from '../hooks/rentDeliveries.helper';
import { formatReceivedBy } from '../hooks/rentDisplay.helper';
import styles from '../page.module.css';

interface GatePassLinkedPaymentsProps {
  linkedPayments: RentSummaryPayment[];
  delivery: DeliveryChallan;
  totalPaid: number;
  deliveryCharge: number;
  canPrint?: boolean;
  printingReceiptNum?: string | null;
  onPrintReceipt?: (receiptNumber: string) => void;
}

export function GatePassLinkedPayments({
  linkedPayments,
  delivery,
  totalPaid,
  deliveryCharge,
  canPrint,
  printingReceiptNum,
  onPrintReceipt,
}: GatePassLinkedPaymentsProps) {
  if (linkedPayments.length === 0) return null;

  return (
    <div className={styles.gatePassLinkedPayments}>
      <span className={styles.gatePassLinkedTitle}>
        Official Cash Memo Receipt ({linkedPayments.length}):
      </span>
      {linkedPayments.map((p) => {
        const { appliedAmount, isLumpSumReceipt } = computeLinkedPaymentApplied(
          p,
          delivery,
          totalPaid,
          deliveryCharge,
        );

        return (
          <div key={p.id} className={styles.gatePassLinkedItem}>
            <div className={styles.gatePassReceiptTag}>
              <strong className={styles.receiptNumber}>{p.receiptNumber}</strong>
              <Badge variant={p.paymentMode === 'Cash' ? 'primary' : 'success'}>
                {p.paymentMode}
              </Badge>
              <span>• {new Date(p.paymentDate).toLocaleDateString('en-IN')}</span>
              <span>• Received by {formatReceivedBy(p.createdBy)}</span>
              {p.notes && <span>• {p.notes}</span>}
            </div>
            <div className={styles.gatePassReceiptActions}>
              <div className={styles.receiptAmountBlock}>
                <strong className={styles.paymentAmount}>
                  {isLumpSumReceipt
                    ? `Applied: ₹${appliedAmount.toLocaleString('en-IN')}`
                    : `₹${appliedAmount.toLocaleString('en-IN')}`}
                </strong>
                {isLumpSumReceipt && (
                  <span className={styles.receiptTotalMeta}>
                    (Receipt Total: ₹{p.amountPaid.toLocaleString('en-IN')})
                  </span>
                )}
              </div>
              {canPrint && onPrintReceipt && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onPrintReceipt(p.receiptNumber)}
                  disabled={printingReceiptNum === p.receiptNumber}
                  isLoading={printingReceiptNum === p.receiptNumber}
                  title="Print Official Cash Memo"
                  leftIcon={<Printer size={12} aria-hidden="true" />}
                >
                  Print
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
