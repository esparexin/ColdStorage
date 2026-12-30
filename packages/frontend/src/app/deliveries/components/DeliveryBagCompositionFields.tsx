import React, { useMemo } from 'react';
import {
  toExcludedPeriodKeys,
  type BagType, type GrnInventorySummary, type OutwardBagCategory, type RentSummaryDto, type RentType, type YearlyHybridRates,
} from '@cold-storage/contracts';
import { HybridYearlyRateAdjustments } from '@/components/rent/HybridYearlyRateAdjustments';
import type { GrnWithdrawal } from '../types';
import {
  applyClampedSideInput,
  applyClampedTotalInput,
  deriveBagCompositionState,
} from './deliveryBagComposition.helper';
import styles from './DeliveryBagCompositionFields.module.css';
import { OutwardRentBreakdown } from './OutwardRentBreakdown';
import { DeliveryHybridFields } from './DeliveryHybridFields';
import { DeliveryStandardSbFields } from './DeliveryStandardSbFields';

interface DeliveryBagCompositionFieldsProps {
  summary: GrnInventorySummary;
  bagType: BagType; isCompositionVerified?: boolean | null;
  rentType: RentType;
  rentMonths?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  bagPrice?: number | null;
  manualBagPrice?: number | ''; onManualBagPriceChange?: (value: number | '') => void;
  seasonalBagPrice?: number | ''; monthlyBagPrice?: number | '';
  onSeasonalBagPriceChange?: (value: number | '') => void; onMonthlyBagPriceChange?: (value: number | '') => void;
  yearlyHybridRates?: YearlyHybridRates; onYearlyHybridRatesChange?: (next: YearlyHybridRates | undefined) => void;
  completedRentThrough?: Date | string | null; lockedPeriodKeys?: string[];
  showSeasonalRate?: boolean; showMonthlyRate?: boolean;
  inwardDate?: Date | string | null; deliveryDate?: Date | string | null;
  seasonalRates?: { small: number; big: number } | null; monthlyRates?: { small: number; big: number } | null;
  withdrawal: GrnWithdrawal; bagCategory?: OutwardBagCategory;
  onQuantityChange?: (value: number | '') => void; onSmallBagsChange: (value: number | '') => void; onBigBagsChange: (value: number | '') => void;
  monthlyPricing?: import('./outwardRentBreakdown.helper').MonthlyBreakdownPricing;
  periodRatesByKey?: Record<string, { small: number; big: number }>; outwardRent?: number; fieldErrors?: Record<string, string>;
  rentSummary?: RentSummaryDto | null; hamaliRate?: number | null; currentCommodityHamaliRate?: number | null;
}

export function DeliveryBagCompositionFields({
  summary, bagType, isCompositionVerified, rentType, rentMonths, smallBagPrice, bigBagPrice, bagPrice,
  manualBagPrice, onManualBagPriceChange, seasonalBagPrice, monthlyBagPrice, onSeasonalBagPriceChange, onMonthlyBagPriceChange,
  yearlyHybridRates, onYearlyHybridRatesChange, completedRentThrough, lockedPeriodKeys,
  showSeasonalRate, showMonthlyRate, inwardDate, deliveryDate, seasonalRates, monthlyRates, withdrawal, bagCategory,
  onQuantityChange, onSmallBagsChange, onBigBagsChange, outwardRent = 0, periodRatesByKey, monthlyPricing,
  hamaliRate, currentCommodityHamaliRate, fieldErrors = {}, rentSummary,
}: DeliveryBagCompositionFieldsProps) {
  const { bags: bagsError, smallBags: smallError, bigBags: bigError } = fieldErrors;
  const state = deriveBagCompositionState({
    summary, bagType, isCompositionVerified, rentType, bagCategory, withdrawal, smallBagPrice, bigBagPrice, bagPrice,
    inwardDate, deliveryDate, seasonalRates, monthlyRates, monthlyPricing, hamaliRate, periodRatesByKey,
  });
  const excludePeriodKeys = useMemo(
    () => toExcludedPeriodKeys(rentSummary?.extensions ?? []),
    [rentSummary?.extensions],
  );

  const handleRateInput =
    (fn?: (v: number | '') => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value.trim();
      if (!val) { fn?.(''); return; }
      const parsed = parseFloat(val);
      if (!isNaN(parsed) && parsed >= 0) fn?.(parsed);
    };

  return (
    <>
      {state.isHybrid ? (
        <DeliveryHybridFields
          availableTotal={state.availableTotal}
          withdrawal={withdrawal}
          bagsError={bagsError}
          onQuantityChange={(e) => applyClampedTotalInput(e.target.value, state.availableTotal, onQuantityChange)}
          showSeasonalRate={showSeasonalRate}
          showMonthlyRate={showMonthlyRate}
          seasonalBagPrice={seasonalBagPrice}
          monthlyBagPrice={monthlyBagPrice}
          manualBagPrice={manualBagPrice}
          onRateInput={handleRateInput}
          onSeasonalBagPriceChange={onSeasonalBagPriceChange}
          onMonthlyBagPriceChange={onMonthlyBagPriceChange}
          onManualBagPriceChange={onManualBagPriceChange}
          fieldErrors={fieldErrors}
          remainingStock={state.remainingStock}
        />
      ) : (
        <DeliveryStandardSbFields
          summary={summary}
          rentType={state.isSeasonalTransitioned ? 'Seasonal' : rentType}
          rates={state.displayRates}
          availableTotal={state.availableTotal}
          maxAllowedSmall={state.maxAllowedSmall}
          maxAllowedBig={state.maxAllowedBig}
          isCombinedPool={state.isCombinedPool}
          withdrawal={withdrawal}
          bagsError={bagsError}
          smallError={smallError}
          bigError={bigError}
          onSmallChange={(e) =>
            applyClampedSideInput(e.target.value, state.bigQty, state.availableTotal, state.isCombinedPool ? undefined : summary.availableSmallBags, onSmallBagsChange)
          }
          onBigChange={(e) =>
            applyClampedSideInput(e.target.value, state.smallQty, state.availableTotal, state.isCombinedPool ? undefined : summary.availableBigBags, onBigBagsChange)
          }
          remainingStock={state.remainingStock}
        />
      )}

      {bagsError && !smallError && !bigError && !state.isHybrid && (
        <span id="delivery-bags-error" className={styles.fieldErrorText} role="alert">
          {bagsError}
        </span>
      )}

      {state.isHybrid && onYearlyHybridRatesChange && (
        <HybridYearlyRateAdjustments
          rentType={rentType} inwardDate={inwardDate} operationalDate={deliveryDate || new Date().toISOString().split('T')[0]}
          completedRentThrough={completedRentThrough} excludePeriodKeys={excludePeriodKeys} lockedPeriodKeys={lockedPeriodKeys}
          baseSeasonalRate={typeof seasonalBagPrice === 'number' ? seasonalBagPrice : (typeof manualBagPrice === 'number' ? manualBagPrice : bagPrice)}
          baseMonthlyRate={typeof monthlyBagPrice === 'number' ? monthlyBagPrice : (typeof manualBagPrice === 'number' ? manualBagPrice : bagPrice)}
          value={yearlyHybridRates} onChange={onYearlyHybridRatesChange} errors={fieldErrors}
        />
      )}

      <OutwardRentBreakdown
        rentType={rentType} inwardDate={inwardDate} deliveryDate={deliveryDate || new Date().toISOString().split('T')[0]}
        smallBags={state.isHybrid ? state.hybridQty : state.smallQty} bigBags={state.isHybrid ? 0 : state.bigQty}
        bagType={state.isHybrid ? 'Hybrid' : bagType} bagCategory={bagCategory}
        bagPrice={state.isHybrid ? (typeof manualBagPrice === 'number' ? manualBagPrice : (!showSeasonalRate && !showMonthlyRate ? bagPrice : undefined)) : undefined}
        seasonalBagPrice={state.isHybrid && typeof seasonalBagPrice === 'number' ? seasonalBagPrice : undefined}
        monthlyBagPrice={state.isHybrid && typeof monthlyBagPrice === 'number' ? monthlyBagPrice : undefined}
        yearlyHybridRates={state.isHybrid ? yearlyHybridRates : undefined} completedRentThrough={completedRentThrough} lockedPeriodKeys={lockedPeriodKeys}
        seasonalRates={state.effectiveSeasonalRates} monthlyRates={state.effectiveMonthlyRates}
        rentMonths={rentMonths} totalRent={outwardRent} periodRatesByKey={periodRatesByKey} monthlyPricing={monthlyPricing}
        hamaliRate={hamaliRate} currentCommodityHamaliRate={currentCommodityHamaliRate} excludePeriodKeys={excludePeriodKeys}
      />
    </>
  );
}
