'use client';

import React, { useMemo } from 'react';
import {
  resolveHybridAgreement, computeRepackPriorStockBill, resolveEffectiveGrnRentType, resolveEffectiveHamaliRate,
  resolveRepackedLockedPeriodKeys, resolveUncompletedPeriodKeys, settledStoragePeriods, toExcludedPeriodKeys,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type RentSummaryDto,
  type YearlyHybridRates,
} from '@cold-storage/contracts';
import { OutwardRentBreakdown } from '@/app/deliveries/components/OutwardRentBreakdown';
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
  yearlyHybridRates?: YearlyHybridRates;
}

export function GrnSortingStep1Breakdown({
  grn, commodity, rentSummary, confirmedBagType, smallBags, bigBags, hybridSeasonalRate, hybridMonthlyRate, yearlyHybridRates,
}: GrnSortingStep1BreakdownProps) {
  const isHybrid = confirmedBagType === 'Hybrid';
  const asOf = useMemo(() => new Date(), []);
  const effectiveRentType = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate: asOf });
  const resolvedRates = useMemo(() => {
    const base = resolveTransferRates(grn, commodity);
    if (!isHybrid) return base;
    const { seasonalRate: sOverride, monthlyRate: mOverride } = resolveHybridAgreement(grn, {
      seasonalBagPrice: hybridSeasonalRate, monthlyBagPrice: hybridMonthlyRate,
    });
    return {
      seasonalRates: sOverride ? { small: sOverride, big: sOverride } : { small: 0, big: 0 },
      monthlyRates: mOverride ? { small: mOverride, big: mOverride } : { small: 0, big: 0 },
    };
  }, [grn, commodity, isHybrid, hybridSeasonalRate, hybridMonthlyRate]);

  const excludePeriodKeys = [
    ...resolveUncompletedPeriodKeys(grn.date, asOf),
    ...settledStoragePeriods(grn.date, grn.completedRentThrough),
    ...toExcludedPeriodKeys(rentSummary?.extensions ?? []),
  ];
  const hamaliRate = grn.activeHamaliRate ?? resolveEffectiveHamaliRate(grn.hamaliRate, commodity);
  const bill = computeRepackPriorStockBill({
    hybridRenewals: grn.hybridRenewals,
    seasonalRateDoc: commodity?.rates?.find((r) => r.rentType === 'Seasonal' && r.isActive !== false),
    monthlyRateDoc: commodity?.rates?.find((r) => r.rentType === 'Monthly' && r.isActive !== false),
    storedRentAmount: grn.rentAmount, intakeHamaliRate: grn.hamaliRate,
    inwardDate: grn.date, movementDate: asOf, completedRentThrough: grn.completedRentThrough,
    effectiveRentType, bagType: confirmedBagType, isHybrid, oldTotalBags: smallBags + bigBags,
    oldSmallBags: smallBags, oldBigBags: bigBags, ...resolvedRates,
    bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
    excludePeriodKeys: toExcludedPeriodKeys(rentSummary?.extensions ?? []), storageOnly: true,
    hamaliRate, yearlyHybridRates: isHybrid ? yearlyHybridRates : undefined,
  });

  if (!bill || bill.amount <= 0) return null;
  return (
    <OutwardRentBreakdown
      storageOnly hideHeader rentType={effectiveRentType} inwardDate={grn.date} deliveryDate={asOf}
      smallBags={isHybrid ? smallBags + bigBags : smallBags} bigBags={isHybrid ? 0 : bigBags}
      bagType={confirmedBagType} bagCategory={isHybrid ? 'Hybrid' : 'S/B'}
      seasonalBagPrice={isHybrid ? resolvedRates.seasonalRates.small : undefined}
      monthlyBagPrice={isHybrid ? resolvedRates.monthlyRates.small : undefined}
      yearlyHybridRates={isHybrid ? yearlyHybridRates : undefined} completedRentThrough={grn.completedRentThrough}
      lockedPeriodKeys={isHybrid ? resolveRepackedLockedPeriodKeys(grn) : undefined}
      seasonalRates={resolvedRates.seasonalRates} monthlyRates={resolvedRates.monthlyRates}
      totalRent={bill.amount} hamaliRate={hamaliRate} excludePeriodKeys={excludePeriodKeys}
      grnNumber={grn.grnNumber} totalLabel="Completed Prior Storage Rent"
    />
  );
}
