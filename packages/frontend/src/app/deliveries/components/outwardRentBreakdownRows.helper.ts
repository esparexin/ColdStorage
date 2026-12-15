import {
  calculateOutwardSeasonalBreakdown,
  isHybridBagCategory,
  resolveDiscriminatedOutwardRates,
  resolveInclusiveBillingBreakdown,
  shouldEvaluateSeasonalBreakdown,
  type BagType,
  type DiscriminatedOutwardPricing,
  type OutwardBagCategory,
  type RentType,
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
}

function reconcilePersistedBreakdown(
  state: OutwardBreakdownState,
  totalRent: number,
  totalWithdrawing: number,
): OutwardBreakdownState {
  if (!(totalRent > 0) || Math.abs(totalRent - state.totalAmount) <= 0.01) {
    return state;
  }
  const hamaliIdx = state.rows.findIndex((r) => r.id === 'hamali-charges');
  if (hamaliIdx >= 0 && totalRent >= state.netStorageRent) {
    const persistedHamali = Number((totalRent - state.netStorageRent).toFixed(2));
    const perBag = totalWithdrawing > 0 ? Number((persistedHamali / totalWithdrawing).toFixed(2)) : 0;
    const rows = state.rows.map((r, idx) =>
      idx === hamaliIdx
        ? { ...r, details: perBag > 0 ? `${totalWithdrawing} bags × ₹${perBag.toFixed(2)} / bag` : r.details, amount: persistedHamali }
        : r,
    );
    return { ...state, hamaliAmount: persistedHamali, additionalHamaliAmount: persistedHamali, totalAmount: totalRent, rows };
  }
  const diff = Number((totalRent - state.totalAmount).toFixed(2));
  const netStorageRent = totalRent >= state.hamaliAmount
    ? Number((totalRent - state.hamaliAmount).toFixed(2))
    : 0;
  const hamaliAmount = totalRent >= state.hamaliAmount ? state.hamaliAmount : totalRent;
  return {
    ...state,
    netStorageRent,
    hamaliAmount,
    totalAmount: totalRent,
    rows: [
      ...state.rows,
      { id: 'persisted-bill-adjustment', title: 'Billed Adjustment', periodMeta: '', details: 'Persisted challan amount', amount: diff },
    ],
  };
}

export function buildOutwardBreakdownState(params: OutwardBreakdownStateParams): OutwardBreakdownState {
  const {
    rentType, inwardDate, deliveryDate, smallBags, bigBags, bagType, bagCategory,
    bagPrice, seasonalBagPrice, monthlyBagPrice, seasonalRates, monthlyRates,
    rentMonths, totalRent, hamaliRate, excludePeriodKeys, grnNumber,
    isRatesInclusiveOfHamali, livePeriodLabel, reconcileToTotalRent,
  } = params;

  const isSeasonalTransitioned = shouldEvaluateSeasonalBreakdown({
    rentType,
    inwardDate,
    deliveryDate,
    hasSeasonalRates: Boolean(
      (seasonalRates && (seasonalRates.small > 0 || seasonalRates.big > 0)) ||
        (typeof seasonalBagPrice === 'number' && seasonalBagPrice > 0),
    ),
  });
  const isSeasonal = rentType === 'Seasonal' || isSeasonalTransitioned;
  const isSeasonal3M = rentType === 'Seasonal_3M';
  const isHybrid = bagType === 'Hybrid' || isHybridBagCategory(bagCategory);
  const totalWithdrawing = smallBags + bigBags;

  if (isHybrid && (bagPrice != null || (seasonalBagPrice == null && monthlyBagPrice == null))) {
    const billing = resolveInclusiveBillingBreakdown({
      grossRentTotal: totalRent, bags: totalWithdrawing, hamaliRate: params.storageOnly ? 0 : hamaliRate,
      hasBilledStoragePeriod: totalRent > 0, isRatesInclusiveOfHamali: true,
    });
    return {
      storageRent: totalRent, netStorageRent: billing.netStorageRent, totalAmount: totalRent,
      hamaliAmount: billing.inwardHamaliAmount, additionalHamaliAmount: 0,
      rows: [{ id: 'hybrid', title: 'Hybrid', periodMeta: '', amount: totalRent,
        details: bagPrice == null ? String(totalWithdrawing) + ' bags' : String(totalWithdrawing) + ' bags × ₹' + bagPrice }],
    };
  }

  const discriminatedPricing: DiscriminatedOutwardPricing = isHybrid
    ? {
        isHybrid: true,
        totalBags: totalWithdrawing,
        bagPrice: typeof bagPrice === 'number' && bagPrice > 0 ? bagPrice : undefined,
        seasonalBagPrice: typeof seasonalBagPrice === 'number' && seasonalBagPrice > 0 ? seasonalBagPrice : undefined,
        monthlyBagPrice: typeof monthlyBagPrice === 'number' && monthlyBagPrice > 0 ? monthlyBagPrice : undefined,
      }
    : {
        isHybrid: false,
        seasonalRates,
        monthlyRates,
        smallBags,
        bigBags,
      };

  const resolved = resolveDiscriminatedOutwardRates(discriminatedPricing);
  const seasonalBreakdown =
    isSeasonal && inwardDate && totalWithdrawing > 0
      ? calculateOutwardSeasonalBreakdown({
          inwardDate,
          deliveryDate,
          smallBags: resolved.smallBags,
          bigBags: resolved.bigBags,
          seasonalRates: resolved.effectiveSeasonalRates,
          monthlyRates: resolved.effectiveMonthlyRates,
          excludePeriodKeys,
          hamaliRate,
          isRatesInclusiveOfHamali,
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
      isSeasonal3M, isHybrid, bagCategory, inwardDate, deliveryDate, rentMonths,
      totalRent, totalWithdrawing, hamaliRate, isRatesInclusiveOfHamali, resolved,
    });
    const billing = resolveInclusiveBillingBreakdown({
      grossRentTotal: derivedTotal,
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

  if (params.storageOnly) {
    const storageRows = rows.filter((row) => row.id !== 'hamali-charges');
    const adjustment = Number((totalRent - storageRows.reduce((sum, row) => sum + row.amount, 0)).toFixed(2));
    if (adjustment) storageRows.push({
      id: 'storage-adjustment', title: 'Storage rent adjustment', periodMeta: '',
      details: 'Agreed storage rent', amount: adjustment,
    });
    return { storageRent: totalRent, netStorageRent: totalRent, totalAmount: totalRent,
      hamaliAmount: 0, additionalHamaliAmount: 0, rows: storageRows };
  }
  const state: OutwardBreakdownState = { storageRent, netStorageRent, hamaliAmount, additionalHamaliAmount, totalAmount, rows };
  return reconcileToTotalRent ? reconcilePersistedBreakdown(state, totalRent, totalWithdrawing) : state;
}
