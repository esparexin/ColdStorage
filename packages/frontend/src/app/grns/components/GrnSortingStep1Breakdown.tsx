'use client';

import React, { useMemo } from 'react';
import {
  calculateOutwardSeasonalBreakdown,
  resolveCommodityHamaliRate,
  resolveEffectiveGrnRentType,
  resolveEffectiveHamaliRate,
  resolveSeasonalElapsedPeriods,
  resolveUncompletedPeriodKeys,
  toExcludedPeriodKeys,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
import { deriveLivePeriodLabel } from '@/app/deliveries/components/outwardRentBreakdown.helper';
import { resolveTransferRates } from './transferRentRates.helper';

interface GrnSortingStep1BreakdownProps {
  grn: Grn;
  commodity?: Commodity | null;
  rentSummary?: RentSummaryDto | null;
  confirmedBagType: OperationalBagType;
  smallBags: number;
  bigBags: number;
  hybridSeasonalRate?: number;
  hybridMonthlyRate?: number;
}

export function GrnSortingStep1Breakdown({
  grn,
  commodity,
  rentSummary,
  confirmedBagType,
  smallBags,
  bigBags,
  hybridSeasonalRate,
  hybridMonthlyRate,
}: GrnSortingStep1BreakdownProps) {
  const isHybrid = confirmedBagType === 'Hybrid';
  const resolvedRates = useMemo(() => {
    const base = resolveTransferRates(grn, commodity);
    if (!isHybrid) return base;
    const sOverride = hybridSeasonalRate && hybridSeasonalRate > 0 ? hybridSeasonalRate : undefined;
    const mOverride = hybridMonthlyRate && hybridMonthlyRate > 0 ? hybridMonthlyRate : undefined;
    return {
      seasonalRates: sOverride ? { small: sOverride, big: sOverride } : base.seasonalRates,
      monthlyRates: mOverride ? { small: mOverride, big: mOverride } : base.monthlyRates,
    };
  }, [grn, commodity, isHybrid, hybridSeasonalRate, hybridMonthlyRate]);

  const currentCommodityHamaliRate = useMemo(() => resolveCommodityHamaliRate(commodity), [commodity]);
  const effectiveHamaliRate = useMemo(() => resolveEffectiveHamaliRate(grn.hamaliRate, commodity), [grn.hamaliRate, commodity]);
  const excludePeriodKeys = useMemo(() => {
    const base = grn.date ? resolveUncompletedPeriodKeys(grn.date, new Date()) : [];
    const extKeys = toExcludedPeriodKeys(rentSummary?.extensions ?? []);
    return Array.from(new Set([...base, ...extKeys]));
  }, [grn.date, rentSummary?.extensions]);
  const livePeriodLabel = useMemo(() => deriveLivePeriodLabel(new Date(), excludePeriodKeys), [excludePeriodKeys]);

  const isSeasonal = grn.date
    ? resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date }) === 'Seasonal'
    : grn.rentType === 'Seasonal';
  const hasCompletedPeriods = useMemo(() => {
    if (!isSeasonal || !grn.date) return !isSeasonal;
    return resolveSeasonalElapsedPeriods(grn.date, new Date()).some((p) => !excludePeriodKeys.includes(p.key));
  }, [isSeasonal, grn.date, excludePeriodKeys]);
  const completedHamaliRate = hasCompletedPeriods || !isSeasonal ? effectiveHamaliRate : 0;

  const breakdownResult = useMemo(() => {
    if (!grn.date || smallBags + bigBags === 0) return null;
    return calculateOutwardSeasonalBreakdown({
      inwardDate: grn.date, deliveryDate: new Date(), smallBags, bigBags,
      seasonalRates: resolvedRates.seasonalRates, monthlyRates: resolvedRates.monthlyRates,
      excludePeriodKeys, hamaliRate: completedHamaliRate,
    });
  }, [grn.date, smallBags, bigBags, resolvedRates, excludePeriodKeys, completedHamaliRate]);

  return (
    <div style={{ marginTop: 'var(--space-2)' }}>
      <div style={{ marginBottom: 'var(--space-1)', fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)' }}>
        Historical Rent Assessment (Eligible Completed Subscriptions)
      </div>
      <OutwardRentBreakdown
        storageOnly
        rentType={grn.rentType}
        inwardDate={grn.date}
        deliveryDate={new Date()}
        smallBags={smallBags}
        bigBags={bigBags}
        bagType={confirmedBagType}
        bagCategory={isHybrid ? 'Hybrid' : 'S/B'}
        seasonalRates={resolvedRates.seasonalRates}
        monthlyRates={resolvedRates.monthlyRates}
        totalRent={breakdownResult?.netStorageRent ?? 0}
        hamaliRate={completedHamaliRate}
        currentCommodityHamaliRate={hasCompletedPeriods || !isSeasonal ? currentCommodityHamaliRate : 0}
        excludePeriodKeys={excludePeriodKeys}
        grnNumber={grn.grnNumber}
        livePeriodLabel={livePeriodLabel}
        caption="Historical Subscription Rent Breakdown (Completed Periods)"
      />
    </div>
  );
}
