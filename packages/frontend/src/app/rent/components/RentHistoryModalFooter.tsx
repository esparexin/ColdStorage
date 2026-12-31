'use client';

import React from 'react';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import { resolveRentModalPayAction } from '../hooks/rentBillView.helper';
import styles from '../page.module.css';
import accordionStyles from './RentBillingAccordion.module.css';

interface RentHistoryModalFooterProps {
  account: RentSummaryDto;
  deliveries?: DeliveryChallan[];
  selectedDelivery?: DeliveryChallan;
  canCollect?: boolean;
  onClose: () => void;
  onOpenCollect?: (account: RentSummaryDto, delivery?: DeliveryChallan) => void;
}

export function RentHistoryModalFooter({
  account,
  deliveries = [],
  selectedDelivery,
  canCollect,
  onClose,
  onOpenCollect,
}: RentHistoryModalFooterProps) {
  const payAction = resolveRentModalPayAction({ account, deliveries, selectedDelivery });

  return (
    <div className={styles.modalFooterContent}>
      <div className={accordionStyles.footerBalanceMeta}>
        {canCollect && payAction.canPay && (
          <span className={styles.outstandingBadge}>
            {payAction.balanceLabel} <strong>₹{payAction.displayedBalance.toLocaleString('en-IN')}</strong>
          </span>
        )}
        {canCollect && payAction.balanceMismatchNote && (
          <span className={accordionStyles.billMetaHint}>{payAction.balanceMismatchNote}</span>
        )}
      </div>
      <div className={styles.footerActions}>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        {canCollect && payAction.canPay && onOpenCollect && (
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              onOpenCollect(account, payAction.collectDelivery);
            }}
          >
            {payAction.payLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
