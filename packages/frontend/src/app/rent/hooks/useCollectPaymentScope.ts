'use client';

import { useMemo, useState } from 'react';
import { isOutwardDeliveryBillId, type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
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
  const { deliveries, loading, error } = useGrnDeliveries(selectedFacilityId, account.grnId);
  const unsettledDeliveries = useMemo(() => filterUnsettledDeliveries(deliveries), [deliveries]);
  const consolidatedDeliveries = useMemo(
    () => unsettledDeliveries.filter((delivery) => isOutwardDeliveryBillId(delivery.id)),
    [unsettledDeliveries],
  );
  const consolidatedGrandTotal = calculateConsolidatedGrandTotal(consolidatedDeliveries);
  const canConsolidate = consolidatedDeliveries.length > 1;

  const [selection, selectDelivery] = useState(initialDelivery?.id ?? '');
  const selectedDeliveryId = selection || (canConsolidate ? '' : unsettledDeliveries[0]?.id ?? '');

  const activeDelivery = resolveActiveCollectDelivery(
    unsettledDeliveries,
    selectedDeliveryId,
    loading ? initialDelivery : null,
  );
  const isConsolidated = !selectedDeliveryId && canConsolidate;
  const notice = getRentCollectionNotice(account);
  const header = formatCollectModalHeader({
    account,
    activeDelivery,
    isConsolidated,
    unsettledCount: consolidatedDeliveries.length,
  });

  return {
    unsettledDeliveries,
    consolidatedDeliveries,
    consolidatedGrandTotal,
    canConsolidate,
    loading,
    error,
    selectedDeliveryId,
    selectDelivery,
    activeDelivery,
    isConsolidated,
    notice,
    modalTitle: header.title,
    modalSubtitle: header.subtitle,
  };
}
