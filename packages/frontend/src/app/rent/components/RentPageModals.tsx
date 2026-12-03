'use client';

import React from 'react';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { CollectPaymentModal } from './CollectPaymentModal';
import { RentHistoryModal } from './RentHistoryModal';

interface RentPageModalsProps {
  selectedFacilityId: string | null;
  collectAccount: RentSummaryDto | null;
  collectDelivery: DeliveryChallan | null;
  historyAccount: RentSummaryDto | null;
  historyDeliveryId: string | null;
  canPrint: boolean;
  canCollect: boolean;
  onCloseCollect: () => void;
  onPaymentSuccess: (summary?: RentSummaryDto) => void;
  onCloseHistory: () => void;
  onOpenCollectFromHistory: (acc: RentSummaryDto, del?: DeliveryChallan) => void;
}

export function RentPageModals({
  selectedFacilityId,
  collectAccount,
  collectDelivery,
  historyAccount,
  historyDeliveryId,
  canPrint,
  canCollect,
  onCloseCollect,
  onPaymentSuccess,
  onCloseHistory,
  onOpenCollectFromHistory,
}: RentPageModalsProps) {
  if (!selectedFacilityId) return null;

  return (
    <>
      {collectAccount && (
        <CollectPaymentModal
          account={collectAccount}
          delivery={collectDelivery}
          selectedFacilityId={selectedFacilityId}
          onClose={onCloseCollect}
          onPaymentSuccess={onPaymentSuccess}
        />
      )}

      {historyAccount && (
        <RentHistoryModal
          account={historyAccount}
          selectedDeliveryId={historyDeliveryId ?? undefined}
          selectedFacilityId={selectedFacilityId}
          canPrint={canPrint}
          canCollect={canCollect}
          onClose={onCloseHistory}
          onOpenCollect={onOpenCollectFromHistory}
        />
      )}
    </>
  );
}
