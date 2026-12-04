'use client';

import { useMemo } from 'react';
import { toExcludedPeriodKeys, type RentSummaryDto } from '@cold-storage/contracts';
import { useCommodityRates } from '@/app/commodities/hooks/useCommodityRates';
import { deriveHamaliChargeFromSummary } from './rentDisplay.helper';
import { useGrnDeliveries } from './useGrnDeliveries';
import {
  buildRentCalculationRows,
  resolveBillingHamaliRate,
  resolveBillingOutwardRates,
  selectBillingCommodityRates,
} from './rentBillingCharges.helper';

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

  const { rates: commodityRates, hamaliRate: commodityHamaliRate } = useCommodityRates(
    account.commodityId ?? null,
  );
  const { activeCommodityRate, monthlyCommodityRate } = useMemo(
    () => selectBillingCommodityRates(commodityRates, account.rentType),
    [commodityRates, account.rentType],
  );

  const excludePeriodKeys = useMemo(
    () => toExcludedPeriodKeys(account.extensions ?? []),
    [account.extensions],
  );

  const agreedRates = useMemo(
    () => resolveBillingOutwardRates(account, activeCommodityRate),
    [account, activeCommodityRate],
  );

  const monthlyRates = useMemo(
    () =>
      monthlyCommodityRate
        ? { small: monthlyCommodityRate.smallRate, big: monthlyCommodityRate.bigRate }
        : agreedRates,
    [monthlyCommodityRate, agreedRates],
  );

  const hamaliRate = useMemo(
    () => resolveBillingHamaliRate(account, { hamaliRate: commodityHamaliRate }),
    [account, commodityHamaliRate],
  );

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
      excludePeriodKeys,
      hamaliDue,
      hamaliRate,
    });
  }, [
    isBilledAtOutward,
    account,
    originSeason,
    effectiveStorageAmount,
    excludePeriodKeys,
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
