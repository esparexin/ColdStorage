'use client';

import { useEffect, useMemo, useState } from 'react';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import {
  calculateConsolidatedGrandTotal,
  filterUnsettledDeliveries,
  formatCollectModalHeader,
  resolveActiveCollectDelivery,
} from './collectPayment.helper';
import { getRentCollectionNotice } from './rentDisplay.helper';
import { useGrnDeliveries } from './useGrnDeliveries';

export function useCollectPaymentScope(
  selectedFacilityId: string,
  account: RentSummaryDto,
  initialDelivery?: DeliveryChallan | null,
) {
  const { deliveries } = useGrnDeliveries(selectedFacilityId, account.grnId);
  const unsettledDeliveries = useMemo(() => filterUnsettledDeliveries(deliveries), [deliveries]);
  const consolidatedGrandTotal = useMemo(
    () => calculateConsolidatedGrandTotal(unsettledDeliveries),
    [unsettledDeliveries],
  );

  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string>(initialDelivery?.id ?? '');
  const [userSelected, setUserSelected] = useState<boolean>(Boolean(initialDelivery));

  useEffect(() => {
    if (!userSelected && !initialDelivery && unsettledDeliveries.length === 1) {
      setSelectedDeliveryId(unsettledDeliveries[0].id);
    }
  }, [unsettledDeliveries, userSelected, initialDelivery]);

  const activeDelivery = resolveActiveCollectDelivery(
    unsettledDeliveries,
    selectedDeliveryId,
    initialDelivery,
  );
  const isConsolidated = !activeDelivery && unsettledDeliveries.length > 1;
  const notice = getRentCollectionNotice(account);
  const header = formatCollectModalHeader({
    account,
    activeDelivery,
    isConsolidated,
    unsettledCount: unsettledDeliveries.length,
  });

  const selectDelivery = (id: string) => {
    setUserSelected(true);
    setSelectedDeliveryId(id);
  };

  return {
    unsettledDeliveries,
    consolidatedGrandTotal,
    selectedDeliveryId,
    selectDelivery,
    activeDelivery,
    isConsolidated,
    notice,
    modalTitle: header.title,
    modalSubtitle: header.subtitle,
  };
}
