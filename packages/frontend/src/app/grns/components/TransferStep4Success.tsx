'use client';

import React, { useState } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import type { Grn, InternalMovementRecord, RentPayment } from '@cold-storage/contracts';
import { Button, PRINT_MESSAGES } from '@/components/ui';
import { printHtmlDocument } from '@/lib/print-document';
import { useGrnRepackBills } from './useGrnRepackBills';
import {
  buildTransferSettlementRows,
  formatTransferStockSummary,
  resolveAuthoritativeTransferChallan,
  resolveTransferDocumentUrl,
  resolveTransferSuccessFinancials,
  TRANSFER_ROW_TONE_COLOR,
} from './transferStep4Success.helper';
import styles from './TransferStep4Success.module.css';

export interface TransferStep4SuccessProps {
  facilityId: string;
  grn: Grn;
  movement: InternalMovementRecord;
  payment?: RentPayment;
  onDone: () => void;
}

export function TransferStep4Success({ facilityId, grn, movement, payment, onDone }: TransferStep4SuccessProps) {
  const [printing, setPrinting] = useState(false);
  const { oldBagsBill, repackBill } = useGrnRepackBills(facilityId, grn.id, movement.id);
  const invoiceNumber = movement.transferInvoiceNumber;
  const financials = resolveTransferSuccessFinancials(movement, grn);
  const settlementRows = buildTransferSettlementRows(
    financials,
    resolveAuthoritativeTransferChallan(financials, payment),
  );

  const handlePrint = async () => {
    setPrinting(true);
    try {
      await printHtmlDocument({
        url: resolveTransferDocumentUrl(facilityId, movement.id),
        popupBlockedMessage: PRINT_MESSAGES.popupBlocked,
        failureMessage: PRINT_MESSAGES.grnFailed,
      });
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className={styles.successNotice}>
      <div className={styles.successTitle}>
        <CheckCircle2 size={16} aria-hidden="true" />
        <span>Ownership Transfer Completed Successfully (యజమాన్య బదిలీ పూర్తయింది)</span>
      </div>

      {invoiceNumber && (
        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>Transfer Receipt / Invoice #:</span>
          <strong className={styles.detailValue} style={{ color: 'var(--color-primary-text)' }}>
            #{invoiceNumber}
          </strong>
        </div>
      )}

      <div className={styles.detailRow}>
        <span className={styles.detailLabel}>GRN / Lot Number:</span>
        <span className={styles.detailValue}>{grn.grnNumber}</span>
      </div>

      <div className={styles.detailRow}>
        <span className={styles.detailLabel}>Transferred Stock:</span>
        <span className={styles.detailValue}>
          {formatTransferStockSummary(movement.totalBagsMoved, movement.resultingBagType, grn.bagType)}
        </span>
      </div>

      {movement.toCustomerName && (
        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>New Owner (Buyer / Transferee):</span>
          <span className={styles.detailValue}>{movement.toCustomerName}</span>
        </div>
      )}

      {oldBagsBill && (
        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>
            Old-Bags Bill{oldBagsBill.challanNumber ? ` (#${oldBagsBill.challanNumber})` : ''}:
          </span>
          <span
            className={styles.detailValue}
            style={{ color: oldBagsBill.rentRemainingBalance > 0 ? 'var(--color-warning-text)' : 'var(--color-success-text)' }}
          >
            ₹{oldBagsBill.rentCharge.toFixed(2)} ({oldBagsBill.totalBags} bags — {oldBagsBill.rentRemainingBalance > 0 ? 'Unpaid' : 'Paid'})
          </span>
        </div>
      )}

      {(movement.hamaliCharge ?? 0) > 0 && (
        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>
            Repacking Bill{repackBill?.challanNumber ? ` (#${repackBill.challanNumber})` : ''}:
          </span>
          <span className={styles.detailValue} style={{ color: 'var(--color-warning-text)' }}>
            ₹{(movement.hamaliCharge ?? 0).toFixed(2)} (Unpaid)
          </span>
        </div>
      )}

      {settlementRows.map((row) => (
        <div key={row.label} className={styles.detailRow}>
          <span className={styles.detailLabel}>{row.label}</span>
          <span
            className={styles.detailValue}
            style={{ color: row.tone ? TRANSFER_ROW_TONE_COLOR[row.tone] : undefined, fontWeight: row.emphasize ? 'var(--font-bold)' : undefined }}
          >
            {row.value}
          </span>
        </div>
      ))}

      <div className={styles.actions}>
        <Button
          id="print-transfer-receipt-btn"
          variant="outline"
          size="sm"
          onClick={handlePrint}
          isLoading={printing}
          disabled={printing}
        >
          <Printer size={14} style={{ marginRight: 'var(--space-1)' }} aria-hidden="true" />
          Print Transfer Receipt
        </Button>
        <Button
          id="finish-transfer-btn"
          variant="primary"
          size="sm"
          onClick={onDone}
        >
          Done / Close
        </Button>
      </div>
    </div>
  );
}
