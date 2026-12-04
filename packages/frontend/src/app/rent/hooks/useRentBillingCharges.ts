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

export interface ResolvedAccountBillingRates {
  excludePeriodKeys: string[];
  agreedRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  hamaliRate: number | undefined;
  commodityHamaliRate: number | null;
  ratesLoading: boolean;
}

/** Shared rate, cycle, and persisted inward Hamali resolution for Cash Memo & Outward History. */
export function useResolvedAccountBillingRates(
  account: RentSummaryDto,
  enabled = true,
): ResolvedAccountBillingRates {
  const {
    rates: commodityRates,
    hamaliRate: commodityHamaliRate,
    loading: commodityLoading,
  } = useCommodityRates(enabled ? (account.commodityId ?? null) : null);
  const needsGrnRate = Boolean(enabled && account.grnId && account.hamaliShare !== 0);
  const [persistedHamaliRate, setPersistedHamaliRate] = useState<number | null>(null);
  const [grnRateLoading, setGrnRateLoading] = useState<boolean>(needsGrnRate);
  const beginRequest = useRequestGuard();

  useEffect(() => {
    if (!enabled || !account.grnId || account.hamaliShare === 0) {
      setPersistedHamaliRate(null);
      setGrnRateLoading(false);
      return;
    }
    setGrnRateLoading(true);
    const isCurrent = beginRequest();
    requestApiJson<{ grn?: Pick<Grn, 'hamaliRate'> }>(`/api/grns/${encodeURIComponent(account.grnId)}`)
      .then((data) => {
        if (!isCurrent()) return;
        setPersistedHamaliRate(data.grn?.hamaliRate ?? null);
        setGrnRateLoading(false);
      })
      .catch(() => {
        if (!isCurrent()) return;
        setPersistedHamaliRate(null);
        setGrnRateLoading(false);
      });
  }, [enabled, account.grnId, account.hamaliShare, beginRequest]);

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
  const ratesLoading = enabled && (commodityLoading || grnRateLoading);

  return { excludePeriodKeys, agreedRates, monthlyRates, hamaliRate, commodityHamaliRate, ratesLoading };
}

export function useRentBillingCharges(
  account: RentSummaryDto,
  originSeason: number,
  selectedDeliveryId?: string,
  preResolvedRates?: ResolvedAccountBillingRates,
) {
  const { deliveries, loading: deliveriesLoading } = useGrnDeliveries(account.facilityId, account.grnId);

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

  const localRates = useResolvedAccountBillingRates(account, !preResolvedRates);
  const { excludePeriodKeys, agreedRates, monthlyRates, hamaliRate, commodityHamaliRate, ratesLoading } =
    preResolvedRates ?? localRates;
  const loading = deliveriesLoading || ratesLoading;

  const hamaliDue = deriveHamaliChargeFromSummary(account.totalDue, account.rentAmount, account.extensions, account.hamaliShare);
  const outwardCharges = account.outwardRentCharges ?? 0;
  const isBilledAtOutward =
    Boolean(selectedDeliveryId) || outwardCharges > 0 || (account.deliveredBags ?? 0) > 0 ||
    Boolean(account.deliveryBills && account.deliveryBills.length > 0) || activeDeliveries.length > 0;
  const effectiveStorageAmount = isBilledAtOutward ? outwardCharges : account.rentAmount;
  const storageRentTotal = effectiveStorageAmount + account.extensions.reduce((sum, e) => sum + e.finalAmount, 0) + hamaliDue;
  const unsettledCount = useMemo(() => activeDeliveries.filter((d) => (d.rentRemainingBalance ?? d.rentCharge ?? 0) > 0).length, [activeDeliveries]);
  const rows = useMemo(
    () => (isBilledAtOutward ? [] : buildRentCalculationRows({ account, originSeason, effectiveStorageAmount, hamaliDue, hamaliRate })),
    [isBilledAtOutward, account, originSeason, effectiveStorageAmount, hamaliDue, hamaliRate],
  );

  return {
    loading, activeDeliveries, excludePeriodKeys, agreedRates, monthlyRates, hamaliRate,
    commodityHamaliRate, isBilledAtOutward, storageRentTotal, unsettledCount, rows,
  };
}
