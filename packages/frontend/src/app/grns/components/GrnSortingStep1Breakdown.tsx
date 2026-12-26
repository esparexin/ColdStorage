'use client';

import React, { useMemo } from 'react';
import {
  resolveHybridAgreement, computeRepackPriorStockBill, resolveEffectiveGrnRentType, resolveEffectiveHamaliRate, toExcludedPeriodKeys,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type RentSummaryDto,
} from '@cold-storage/contracts';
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
    const { seasonalRate: sOverride, monthlyRate: mOverride } = resolveHybridAgreement(grn, {
      seasonalBagPrice: hybridSeasonalRate, monthlyBagPrice: hybridMonthlyRate,
    });
    return {
      seasonalRates: sOverride ? { small: sOverride, big: sOverride } : { small: 0, big: 0 },
      monthlyRates: mOverride ? { small: mOverride, big: mOverride } : { small: 0, big: 0 },
    };
  }, [grn, commodity, isHybrid, hybridSeasonalRate, hybridMonthlyRate]);

  const bill = computeRepackPriorStockBill({
    hybridRenewals: grn.hybridRenewals,
    seasonalRateDoc: commodity?.rates?.find(r => r.rentType === 'Seasonal' && r.isActive !== false),
    monthlyRateDoc: commodity?.rates?.find(r => r.rentType === 'Monthly' && r.isActive !== false),
    storedRentAmount: grn.rentAmount, intakeHamaliRate: grn.hamaliRate,
    inwardDate: grn.date, movementDate: new Date(), completedRentThrough: grn.completedRentThrough,
    effectiveRentType: resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date }),
    bagType: confirmedBagType, isHybrid, oldTotalBags: smallBags + bigBags, oldSmallBags: smallBags, oldBigBags: bigBags,
    ...resolvedRates, bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
    excludePeriodKeys: toExcludedPeriodKeys(rentSummary?.extensions ?? []), storageOnly: true,
    hamaliRate: grn.activeHamaliRate ?? resolveEffectiveHamaliRate(grn.hamaliRate, commodity),
  });
  return bill ? <strong>Completed Rent ₹{bill.amount.toLocaleString('en-IN')}</strong> : null;
}
