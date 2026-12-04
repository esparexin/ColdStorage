'use client';

import { useEffect, useMemo, useState } from 'react';
import { toExcludedPeriodKeys, type Grn, type RentSummaryDto } from '@cold-storage/contracts';
import { useCommodityRates } from '@/app/commodities/hooks/useCommodityRates';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';
import { deriveHamaliChargeFromSummary } from './rentDisplay.helper';
import { useGrnDeliveries } from './useGrnDeliveries';
import {
  buildRentCalculationRows,
  resolveBillingHamaliRate,
  resolveBillingOutwardRates,
  selectBillingCommodityRates,
} from './rentBillingCharges.helper';

/** Shared rate, cycle, and persisted inward Hamali resolution for Cash Memo & Outward History. */
export function useResolvedAccountBillingRates(account: RentSummaryDto) {
  const { rates: commodityRates, hamaliRate: commodityHamaliRate } = useCommodityRates(account.commodityId ?? null);
  const [persistedHamaliRate, setPersistedHamaliRate] = useState<number | null>(null);
  const beginRequest = useRequestGuard();

  useEffect(() => {
    if (!account.grnId || account.hamaliShare === 0) {
      setPersistedHamaliRate(null);
      return;
    }
    const isCurrent = beginRequest();
    requestApiJson<{ grn?: Pick<Grn, 'hamaliRate'> }>(`/api/grns/${encodeURIComponent(account.grnId)}`)
      .then((data) => {
        if (isCurrent()) setPersistedHamaliRate(data.grn?.hamaliRate ?? null);
      })
      .catch(() => {
        if (isCurrent()) setPersistedHamaliRate(null);
      });
  }, [account.grnId, account.hamaliShare, beginRequest]);

  const { activeCommodityRate, monthlyCommodityRate } = useMemo(
    () => selectBillingCommodityRates(commodityRates, account.rentType),
    [commodityRates, account.rentType],
  );
  const excludePeriodKeys = useMemo(() => toExcludedPeriodKeys(account.extensions ?? []), [account.extensions]);
  const agreedRates = useMemo(() => resolveBillingOutwardRates(account, activeCommodityRate), [account, activeCommodityRate]);
  const monthlyRates = useMemo(
    () => (monthlyCommodityRate ? { small: monthlyCommodityRate.smallRate, big: monthlyCommodityRate.bigRate } : agreedRates),
    [monthlyCommodityRate, agreedRates],
  );
  const hamaliRate = useMemo(
    () => resolveBillingHamaliRate(account, { hamaliRate: commodityHamaliRate }, persistedHamaliRate),
    [account, commodityHamaliRate, persistedHamaliRate],
  );

  return { excludePeriodKeys, agreedRates, monthlyRates, hamaliRate, commodityHamaliRate };
}

export function useRentBillingCharges(
  account: RentSummaryDto,
  originSeason: number,
  selectedDeliveryId?: string,
) {
  const { deliveries, loading } = useGrnDeliveries(account.facilityId, account.grnId);

  const activeDeliveries = useMemo(() => {
    const valid = deliveries
      .filter((d) => d.status !== 'REVERSED')
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    if (selectedDeliveryId) {
      const match = valid.filter((d) => d.id === selectedDeliveryId);
      if (match.length > 0) return match;
    }
    return valid;
  }, [deliveries, selectedDeliveryId]);

  const {
    excludePeriodKeys,
    agreedRates,
    monthlyRates,
    hamaliRate,
    commodityHamaliRate,
  } = useResolvedAccountBillingRates(account);

  const hamaliDue = deriveHamaliChargeFromSummary(
    account.totalDue,
    account.rentAmount,
    account.extensions,
    account.hamaliShare,
  );
  const outwardCharges = account.outwardRentCharges ?? 0;
  const isBilledAtOutward =
    Boolean(selectedDeliveryId) ||
    outwardCharges > 0 ||
    (account.deliveredBags ?? 0) > 0 ||
    Boolean(account.deliveryBills && account.deliveryBills.length > 0) ||
    activeDeliveries.length > 0;
  const effectiveStorageAmount = isBilledAtOutward ? outwardCharges : account.rentAmount;

  const storageRentTotal =
    effectiveStorageAmount +
    account.extensions.reduce((sum, e) => sum + e.finalAmount, 0) +
    hamaliDue;

  const unsettledCount = useMemo(
    () => activeDeliveries.filter((d) => (d.rentRemainingBalance ?? d.rentCharge ?? 0) > 0).length,
    [activeDeliveries],
  );

  const rows = useMemo(() => {
    if (isBilledAtOutward) return [];
    return buildRentCalculationRows({
      account,
      originSeason,
      effectiveStorageAmount,
      hamaliDue,
      hamaliRate,
    });
  }, [
    isBilledAtOutward,
    account,
    originSeason,
    effectiveStorageAmount,
    hamaliDue,
    hamaliRate,
  ]);

  return {
    loading,
    activeDeliveries,
    excludePeriodKeys,
    agreedRates,
    monthlyRates,
    hamaliRate,
    commodityHamaliRate,
    isBilledAtOutward,
    storageRentTotal,
    unsettledCount,
    rows,
  };
}
