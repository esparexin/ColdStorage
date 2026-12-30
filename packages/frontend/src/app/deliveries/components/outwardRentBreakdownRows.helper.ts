import {
  calculateOutwardSeasonalBreakdown, resolveHybridPeriodRatesByKey, resolveHybridYearlyMonthlyRatesMap, resolvePhysicalOutward,
  isHybridBagCategory,
  resolveDiscriminatedOutwardRates,
  resolveInclusiveBillingBreakdown,
  shouldEvaluateSeasonalBreakdown,
  type BagType,
  type DiscriminatedOutwardPricing,
  type OutwardBagCategory,
  type RentType,
  type YearlyHybridRates,
} from '@cold-storage/contracts';
import {
  appendHamaliRowIfNeeded,
  buildNonSeasonalPeriodRows,
  formatSeasonalBreakdownRows,
  type RentBreakdownItem,
} from './outwardRentBreakdown.helper';

export interface OutwardBreakdownStateParams {
  rentType: RentType;
  inwardDate?: Date | string | null;
  deliveryDate: Date | string;
  smallBags: number;
  bigBags: number;
  bagType?: BagType;
  bagCategory?: OutwardBagCategory;
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  monthlyPricing?: import('./outwardRentBreakdown.helper').MonthlyBreakdownPricing;
  periodRatesByKey?: Record<string, { small: number; big: number }>;
  yearlyHybridRates?: YearlyHybridRates;
  completedRentThrough?: Date | string | null;
  lockedPeriodKeys?: string[];
  billedNetRentAmount?: number | null;
  billedHamaliAmount?: number | null;
  seasonalRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  rentMonths?: number | null;
  totalRent: number;
  hamaliRate?: number | null;
  excludePeriodKeys?: string[];
  grnNumber?: string;
  isRatesInclusiveOfHamali?: boolean;
  livePeriodLabel?: string;
  reconcileToTotalRent?: boolean;
  storageOnly?: boolean;
}

export interface OutwardBreakdownState {
  storageRent: number;
  netStorageRent: number;
  hamaliAmount: number;
  additionalHamaliAmount: number;
  totalAmount: number;
  rows: RentBreakdownItem[];
  breakdownNotice?: string;
}

function preservePersistedTotalState(
  state: OutwardBreakdownState,
  totalRent: number,
  billedNetRentAmount?: number | null,
  billedHamaliAmount?: number | null,
): OutwardBreakdownState {
  if (!(totalRent > 0) || Math.abs(totalRent - state.totalAmount) <= 0.01) {
    return state;
  }
  if (
    billedNetRentAmount != null && billedHamaliAmount != null &&
    Math.abs(billedNetRentAmount + billedHamaliAmount - totalRent) <= 0.01
  ) {
    const rows: RentBreakdownItem[] = [{
      id: 'persisted-net-storage', title: 'Net Storage Rent', periodMeta: '',
      details: 'Persisted challan snapshot (per-period breakdown unavailable)', amount: billedNetRentAmount,
    }, ...(billedHamaliAmount > 0 ? [{
      id: 'persisted-hamali', title: 'Hamali Charges', periodMeta: '',
      details: 'Persisted challan snapshot', amount: billedHamaliAmount,
    }] : [])];
    return {
      storageRent: billedNetRentAmount, netStorageRent: billedNetRentAmount, hamaliAmount: billedHamaliAmount,
      additionalHamaliAmount: billedHamaliAmount, totalAmount: totalRent, rows,
      breakdownNotice: 'Per-period breakdown unavailable for this legacy bill; persisted totals preserved.',
    };
  }
  return {
    storageRent: totalRent, netStorageRent: totalRent, hamaliAmount: 0, additionalHamaliAmount: 0, totalAmount: totalRent,
    rows: [{
      id: 'historical-bill-total', title: 'Persisted Challan Total', periodMeta: '',
      details: 'Historical period breakdown unavailable', amount: totalRent,
    }],
    breakdownNotice: 'Detailed period breakdown is unavailable for this legacy bill; persisted total is preserved.',
  };
}

export function buildOutwardBreakdownState(params: OutwardBreakdownStateParams): OutwardBreakdownState {
  const {
    rentType, inwardDate, deliveryDate, smallBags, bigBags, bagType, bagCategory,
    bagPrice, seasonalBagPrice, monthlyBagPrice, periodRatesByKey, seasonalRates, monthlyRates,
    rentMonths, hamaliRate, excludePeriodKeys, grnNumber,
    isRatesInclusiveOfHamali, livePeriodLabel, reconcileToTotalRent,
  } = params;

  const preview = params.monthlyPricing;
  const totalRent = preview?.gross ?? params.totalRent;
  const isSeasonalTransitioned = shouldEvaluateSeasonalBreakdown({
    rentType,
    inwardDate,
    deliveryDate,
    hasSeasonalRates: Boolean(
      (seasonalRates && (seasonalRates.small > 0 || seasonalRates.big > 0)) ||
        (typeof seasonalBagPrice === 'number' && seasonalBagPrice > 0),
    ),
  });
  const isSeasonal = rentType !== 'Seasonal_3M' && isSeasonalTransitioned;
  const isSeasonal3M = rentType === 'Seasonal_3M';
  const isHybrid = bagType === 'Hybrid' || isHybridBagCategory(bagCategory);
  const totalWithdrawing = smallBags + bigBags;

  if ((params.storageOnly && !(totalRent > 0)) || (isHybrid && !reconcileToTotalRent && totalRent <= 0)) {
    return { storageRent: 0, netStorageRent: 0, hamaliAmount: 0, additionalHamaliAmount: 0, totalAmount: 0, rows: [] };
  }
  const discriminatedPricing: DiscriminatedOutwardPricing = isHybrid
    ? {
        isHybrid: true, totalBags: totalWithdrawing,
        bagPrice: typeof bagPrice === 'number' && bagPrice > 0 ? bagPrice : undefined,
        seasonalBagPrice: typeof seasonalBagPrice === 'number' && seasonalBagPrice > 0 ? seasonalBagPrice : undefined,
        monthlyBagPrice: typeof monthlyBagPrice === 'number' && monthlyBagPrice > 0 ? monthlyBagPrice : undefined,
      }
    : { isHybrid: false, seasonalRates, monthlyRates, smallBags, bigBags };

  const resolved = resolveDiscriminatedOutwardRates(discriminatedPricing);
  const hamaliSettled = Boolean(params.storageOnly || params.monthlyPricing?.settled || params.monthlyPricing?.hamaliAlreadySettled);
  const yrInput = isHybrid && inwardDate ? {
    rentType, inwardDate, operationalDate: deliveryDate, completedRentThrough: params.completedRentThrough,
    excludePeriodKeys, completedOnly: Boolean(params.storageOnly),
    baseSeasonalRate: resolved.effectiveSeasonalRates.small, baseMonthlyRate: resolved.effectiveMonthlyRates.small,
    yearlyHybridRates: params.yearlyHybridRates, lockedPeriodKeys: params.lockedPeriodKeys,
  } : null;
  const effectivePeriodRatesByKey = periodRatesByKey ?? (yrInput && isSeasonal && (params.yearlyHybridRates || params.storageOnly)
    ? resolveHybridPeriodRatesByKey({ ...yrInput, hamaliRate, isRatesInclusiveOfHamali, hamaliAlreadySettled: hamaliSettled })
    : undefined);
  const yearlyMonthlyRatesByYear = yrInput && params.yearlyHybridRates ? resolveHybridYearlyMonthlyRatesMap(yrInput) : undefined;
  const seasonalBreakdown = isSeasonal && inwardDate && totalWithdrawing > 0
    ? calculateOutwardSeasonalBreakdown({
        inwardDate, deliveryDate, smallBags: resolved.smallBags, bigBags: resolved.bigBags,
        periodRatesByKey: effectivePeriodRatesByKey, seasonalRates: resolved.effectiveSeasonalRates,
        monthlyRates: resolved.effectiveMonthlyRates, excludePeriodKeys,
        hamaliRate, isRatesInclusiveOfHamali, hamaliAlreadySettled: hamaliSettled,
      })
    : null;

  // Single calculation projection: authoritative storage rent derives directly from the breakdown SSOT
  const storageRent = isSeasonal && seasonalBreakdown ? seasonalBreakdown.totalRent : totalRent;

  // Development/test assertion: verify that upstream totalRent matches breakdown totalRent
  if (process.env.NODE_ENV !== 'production' && !reconcileToTotalRent && isSeasonal && seasonalBreakdown) {
    if (typeof totalRent === 'number' && totalRent > 0 && Math.abs(totalRent - seasonalBreakdown.totalRent) > 0.01) {
      console.warn(
        `[OutwardRentBreakdown] Mismatch detected: upstream totalRent (₹${totalRent}) != breakdown totalRent (₹${seasonalBreakdown.totalRent}) for GRN ${grnNumber ?? 'N/A'}`,
      );
    }
  }

  let rows: RentBreakdownItem[];
  let netStorageRent: number;
  let hamaliAmount: number;
  let additionalHamaliAmount: number;
  let totalAmount: number;

  if (
    isSeasonal &&
    seasonalBreakdown &&
    (seasonalBreakdown.periods.length > 0 || (typeof hamaliRate === 'number' && hamaliRate > 0) || Boolean(livePeriodLabel))
  ) {
    rows = formatSeasonalBreakdownRows({
      periods: seasonalBreakdown.periods,
      isHybrid,
      totalWithdrawing,
      hamaliRate: seasonalBreakdown.hamaliAmount > 0 ? hamaliRate : 0,
      livePeriodLabel,
      includeAdditionalHamaliRow: seasonalBreakdown.hamaliAmount > 0,
    });
    netStorageRent = seasonalBreakdown.netStorageRent ?? seasonalBreakdown.totalRent;
    additionalHamaliAmount = seasonalBreakdown.hamaliAmount;
    hamaliAmount = Number(((seasonalBreakdown.includedHamaliAmount ?? 0) + seasonalBreakdown.hamaliAmount).toFixed(2));
    totalAmount = seasonalBreakdown.totalAmount;
  } else {
    const { rows: periodRows, derivedTotal } = buildNonSeasonalPeriodRows({
      monthlyPricing: params.storageOnly ? { ...params.monthlyPricing, hamaliAlreadySettled: true } : params.monthlyPricing,
      isSeasonal3M, isHybrid, storageOnly: params.storageOnly, completedRentThrough: params.completedRentThrough,
      bagCategory, inwardDate, deliveryDate, rentMonths,
      totalRent, totalWithdrawing, hamaliRate, isRatesInclusiveOfHamali, yearlyMonthlyRatesByYear, resolved,
    });
    const billing = resolveInclusiveBillingBreakdown({
      grossRentTotal: derivedTotal, inwardHamaliAlreadySettled: hamaliSettled,
      bags: totalWithdrawing,
      hamaliRate,
      hasBilledStoragePeriod: derivedTotal > 0,
      isRatesInclusiveOfHamali,
    });
    netStorageRent = billing.netStorageRent;
    additionalHamaliAmount = billing.additionalHamaliAmount;
    hamaliAmount = billing.inwardHamaliAmount;
    totalAmount = billing.totalAmount;
    rows = appendHamaliRowIfNeeded(periodRows, totalWithdrawing, additionalHamaliAmount > 0 ? hamaliRate : 0);
  }

  if (!reconcileToTotalRent && preview?.gross && preview.configuredHamali != null && !preview.settled && preview.configuredHamali !== hamaliRate) {
    const bill = resolvePhysicalOutward({ gross: totalRent, bags: totalWithdrawing, subscriptionHamali: hamaliRate ?? 0, configuredHamali: preview.configuredHamali });
    const first = rows[0];
    if (first) {
      const amount = Number((first.amount + bill.totalAmount - totalRent).toFixed(2));
      const net = Number((amount - bill.hamaliAmount).toFixed(2));
      rows[0] = { ...first, amount, details: `₹${net} + ${totalWithdrawing} × ₹${bill.rate}` };
    }
    return { storageRent: bill.netStorageRent, netStorageRent: bill.netStorageRent, hamaliAmount: bill.hamaliAmount,
      additionalHamaliAmount: 0, totalAmount: bill.totalAmount, rows };
  }
  if (params.storageOnly) {
    const storageRows = rows.filter((row) => row.id !== 'hamali-charges');
    const storageTotal = Number(storageRows.reduce((sum, row) => sum + row.amount, 0).toFixed(2));
    return { storageRent: storageTotal, netStorageRent: storageTotal, totalAmount: storageTotal,
      hamaliAmount: 0, additionalHamaliAmount: 0, rows: storageRows };
  }
  const state: OutwardBreakdownState = { storageRent, netStorageRent, hamaliAmount, additionalHamaliAmount, totalAmount, rows };
  return reconcileToTotalRent
    ? preservePersistedTotalState(state, totalRent, params.billedNetRentAmount, params.billedHamaliAmount)
    : state;
}
