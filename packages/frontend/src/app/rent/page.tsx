'use client';

import React, { useState } from 'react';
import { type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { EMPTY_MESSAGES } from '@/components/ui/stateCopy';
import { usePermissions } from '@/hooks/usePermissions';
import { RentLedgerSection } from './components/RentLedgerSection';
import { RentPageModals } from './components/RentPageModals';
import { useRentData } from './hooks/useRentData';
import styles from './page.module.css';

export default function RentPage() {
  const { hasPermission } = usePermissions();
  const rent = useRentData();

  const [collectAccount, setCollectAccount] = useState<RentSummaryDto | null>(null);
  const [collectDelivery, setCollectDelivery] = useState<DeliveryChallan | null>(null);
  const [historyAccount, setHistoryAccount] = useState<RentSummaryDto | null>(null);
  const [historyDeliveryId, setHistoryDeliveryId] = useState<string | null>(null);
  const canCollect = hasPermission('rent:collect');
  const canPrint = hasPermission('rent:print');

  const handlePaymentSuccess = (summary?: RentSummaryDto) => {
    setCollectAccount(null);
    void rent.fetchRentAccounts();
    if (summary) setHistoryAccount(summary);
  };

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>Rent Billing & Payment Collection</h1>
        </div>
      </div>

      {!rent.selectedFacilityId ? (
        <FeedbackStates.Empty message={EMPTY_MESSAGES.noFacilityRent} />
      ) : (
        <RentLedgerSection
          rent={rent}
          canCollect={canCollect}
          onOpenCollect={(acc, del) => {
            setCollectAccount(acc);
            setCollectDelivery(del ? ({ ...del, id: del.deliveryId } as unknown as DeliveryChallan) : null);
          }}
          onOpenHistory={(acc, delId) => {
            setHistoryAccount(acc);
            setHistoryDeliveryId(delId ?? null);
          }}
        />
      )}

      <RentPageModals
        selectedFacilityId={rent.selectedFacilityId}
        collectAccount={collectAccount}
        collectDelivery={collectDelivery}
        historyAccount={historyAccount}
        historyDeliveryId={historyDeliveryId}
        canPrint={canPrint}
        canCollect={canCollect}
        onCloseCollect={() => { setCollectAccount(null); setCollectDelivery(null); }}
        onPaymentSuccess={handlePaymentSuccess}
        onCloseHistory={() => { setHistoryAccount(null); setHistoryDeliveryId(null); }}
        onOpenCollectFromHistory={(acc, del) => {
          setHistoryAccount(null);
          setHistoryDeliveryId(null);
          setCollectDelivery(del ?? null);
          setCollectAccount(acc);
        }}
      />
    </div>
  );
}
