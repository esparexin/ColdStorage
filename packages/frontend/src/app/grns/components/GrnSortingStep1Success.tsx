'use client';

import React, { useState } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import type { SortGrnResult } from '@cold-storage/contracts';
import { Button, PRINT_MESSAGES } from '@/components/ui';
import { printHtmlDocument } from '@/lib/print-document';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep1SuccessProps {
  facilityId: string;
  sortingResult: SortGrnResult;
  onFinishSorting: () => void;
  onProceedToRepack: () => void;
}

export function GrnSortingStep1Success({
  facilityId,
  sortingResult,
  onFinishSorting,
  onProceedToRepack,
}: GrnSortingStep1SuccessProps) {
  const [printing, setPrinting] = useState(false);

  const runPrint = async (url: string, failureMessage: string) => {
    setPrinting(true);
    try {
      await printHtmlDocument({ url, popupBlockedMessage: PRINT_MESSAGES.popupBlocked, failureMessage });
    } finally {
      setPrinting(false);
    }
  };

  const handlePrintCashMemo = () => {
    if (!sortingResult.receiptNumber) return;
    void runPrint(
      `/api/facilities/${encodeURIComponent(facilityId)}/rent/receipts/${encodeURIComponent(sortingResult.receiptNumber)}/print`,
      PRINT_MESSAGES.grnFailed,
    );
  };

  const handlePrintSettlementBill = () => {
    if (!sortingResult.deliveryId) return;
    void runPrint(
      `/api/facilities/${encodeURIComponent(facilityId)}/documents/challan/${encodeURIComponent(sortingResult.deliveryId)}`,
      PRINT_MESSAGES.grnFailed,
    );
  };

  return (
    <div className={styles.billSuccessNotice}>
      <div className={styles.billTitle}>
        <CheckCircle2 size={16} aria-hidden="true" />
        <span>
          {sortingResult.receiptNumber
            ? 'Sorting Confirmed, Rent Bill Issued & Settled'
            : sortingResult.challanNumber
              ? sortingResult.billedAmount <= 0
                ? 'Sorting Confirmed & Zero-Value Rent Bill Issued (₹0 · Settled)'
                : 'Sorting Confirmed & Rent Bill Issued (Pending Payment)'
              : 'Sorting Confirmed (Active Subscription Preserved)'}
        </span>
      </div>
      {sortingResult.challanNumber && (
        <div className={styles.billDetailRow}>
          <span>Rent Bill (Challan):</span>
          <strong>#{sortingResult.challanNumber}</strong>
        </div>
      )}
      <div className={styles.billDetailRow}>
        <span>Cash Memo (Receipt):</span>
        <strong>
          {sortingResult.receiptNumber
            ? `#${sortingResult.receiptNumber}`
            : sortingResult.billedAmount > 0
              ? 'Unpaid / Collect in Rent'
              : 'N/A (Zero dues)'}
        </strong>
      </div>
      <div className={styles.billDetailRow}>
        <span>Billed Amount:</span>
        <strong>₹{sortingResult.billedAmount.toFixed(2)}</strong>
      </div>
      <div style={{ marginTop: 'var(--space-2)', display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        {sortingResult.receiptNumber ? (
          <Button
            id="print-sorting-cash-memo-btn"
            variant="secondary"
            size="sm"
            onClick={handlePrintCashMemo}
            isLoading={printing}
            disabled={printing}
          >
            <Printer size={14} style={{ marginRight: 'var(--space-1)' }} aria-hidden="true" />
            Print Cash Memo
          </Button>
        ) : sortingResult.deliveryId && sortingResult.challanNumber ? (
          <Button
            id="print-sorting-settlement-bill-btn"
            variant="secondary"
            size="sm"
            onClick={handlePrintSettlementBill}
            isLoading={printing}
            disabled={printing}
          >
            <Printer size={14} style={{ marginRight: 'var(--space-1)' }} aria-hidden="true" />
            Print Settlement Bill
          </Button>
        ) : null}
        <Button
          id="finish-sorting-btn"
          variant="outline"
          size="sm"
          onClick={onFinishSorting}
        >
          Finish Sorting
        </Button>
        <Button
          id="proceed-to-repack-btn"
          variant="primary"
          size="sm"
          onClick={onProceedToRepack}
        >
          Continue to Repacking/Rebagging →
        </Button>
      </div>
    </div>
  );
}
