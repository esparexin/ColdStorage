'use client';

import React from 'react';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import styles from '../page.module.css';

interface RentHistoryModalFooterProps {
  account: RentSummaryDto;
  selectedDelivery?: DeliveryChallan;
  canCollect?: boolean;
  onClose: () => void;
  onOpenCollect?: (account: RentSummaryDto, delivery?: DeliveryChallan) => void;
}

export function RentHistoryModalFooter({
  account,
  selectedDelivery,
  canCollect,
  onClose,
  onOpenCollect,
}: RentHistoryModalFooterProps) {
  const collectTarget =
    selectedDelivery && (selectedDelivery.rentRemainingBalance ?? selectedDelivery.rentCharge ?? 0) > 0
      ? selectedDelivery
      : undefined;

  return (
    <div className={styles.modalFooterContent}>
      <div>
        {canCollect && account.remainingBalance > 0 && (
          <span className={styles.outstandingBadge}>
            Balance Due: <strong>₹{account.remainingBalance.toLocaleString('en-IN')}</strong>
          </span>
        )}
      </div>
      <div className={styles.footerActions}>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        {canCollect && account.remainingBalance > 0 && onOpenCollect && (
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              onOpenCollect(account, collectTarget);
            }}
          >
            Pay ₹{account.remainingBalance.toLocaleString('en-IN')}
          </Button>
        )}
      </div>
    </div>
  );
}
