'use client';

import React from 'react';
import type { RentSummaryDto } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import styles from '../page.module.css';

interface RentHistoryModalFooterProps {
  account: RentSummaryDto;
  canCollect?: boolean;
  onClose: () => void;
  onOpenCollect?: (account: RentSummaryDto) => void;
}

export function RentHistoryModalFooter({
  account,
  canCollect,
  onClose,
  onOpenCollect,
}: RentHistoryModalFooterProps) {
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
              onOpenCollect(account);
            }}
          >
            Pay ₹{account.remainingBalance.toLocaleString('en-IN')}
          </Button>
        )}
      </div>
    </div>
  );
}
