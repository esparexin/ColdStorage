import {
  calculate3MAdditionalMonths,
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
  const extra3MMonths = isSeasonal3M && inwardDate ? calculate3MAdditionalMonths(inwardDate, deliveryDate) : 0;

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
    });
    netStorageRent = seasonalBreakdown.netStorageRent ?? seasonalBreakdown.totalRent;
    additionalHamaliAmount = seasonalBreakdown.hamaliAmount;
    hamaliAmount = Number(((seasonalBreakdown.includedHamaliAmount ?? 0) + seasonalBreakdown.hamaliAmount).toFixed(2));
    totalAmount = seasonalBreakdown.totalAmount;
  } else {
    const activeRates = isSeasonal || isSeasonal3M ? resolved.effectiveSeasonalRates : resolved.effectiveMonthlyRates;
    let detailsFormula = '';
    if (isHybrid) {
      const seasonalPerBag =
        typeof seasonalBagPrice === 'number' && seasonalBagPrice > 0
          ? seasonalBagPrice
          : typeof bagPrice === 'number' && bagPrice > 0
            ? bagPrice
            : activeRates.small;
      const monthlyPerBag =
        typeof monthlyBagPrice === 'number' && monthlyBagPrice > 0
          ? monthlyBagPrice
          : typeof bagPrice === 'number' && bagPrice > 0
            ? bagPrice
            : resolved.effectiveMonthlyRates.small;
      if (isSeasonal3M && extra3MMonths > 0) {
        detailsFormula = `${totalWithdrawing} Bags × ₹${Number(seasonalPerBag).toFixed(2)} (3-mo) + ${extra3MMonths} mo × ₹${Number(monthlyPerBag).toFixed(2)}`;
      } else if (isSeasonal3M) {
        detailsFormula = `${totalWithdrawing} Bags × ₹${Number(seasonalPerBag).toFixed(2)} (3-mo season total)`;
      } else if (isSeasonal) {
        detailsFormula = `${totalWithdrawing} Bags × ₹${Number(seasonalPerBag).toFixed(2)}`;
      } else {
        detailsFormula = `${totalWithdrawing} Bags × ₹${Number(monthlyPerBag).toFixed(2)}`;
      }
    } else {
      detailsFormula =
        smallBags > 0 && bigBags > 0
          ? `${smallBags} Small × ₹${activeRates.small} (₹${(smallBags * activeRates.small).toLocaleString('en-IN')}) + ${bigBags} Big × ₹${activeRates.big} (₹${(bigBags * activeRates.big).toLocaleString('en-IN')})`
          : smallBags > 0
            ? `${smallBags} Small × ₹${activeRates.small} (₹${(smallBags * activeRates.small).toLocaleString('en-IN')})`
            : `${bigBags} Big × ₹${activeRates.big} (₹${(bigBags * activeRates.big).toLocaleString('en-IN')})`;
    }

    const billing = resolveInclusiveBillingBreakdown({
      grossRentTotal: totalRent,
      bags: totalWithdrawing,
      hamaliRate,
      hasBilledStoragePeriod: totalRent > 0,
      isRatesInclusiveOfHamali,
    });
    netStorageRent = billing.netStorageRent;
    additionalHamaliAmount = billing.additionalHamaliAmount;
    hamaliAmount = billing.inwardHamaliAmount;
    totalAmount = billing.totalAmount;

    rows = appendHamaliRowIfNeeded(
      [
        {
          id: 'single-period',
          title: isSeasonal ? 'Seasonal Storage' : isSeasonal3M ? 'Seasonal (3 Months) Storage' : 'Monthly Storage',
          periodMeta: isSeasonal || isSeasonal3M ? '' : `${rentMonths ?? 1} cycle${(rentMonths ?? 1) === 1 ? '' : 's'}`,
          details: `${detailsFormula}${isSeasonal || isSeasonal3M ? '' : ` × ${rentMonths ?? 1} mo`}`,
          amount: totalRent,
        },
      ],
      totalWithdrawing,
      additionalHamaliAmount > 0 ? hamaliRate : 0,
    );
  }

  const state: OutwardBreakdownState = { storageRent, netStorageRent, hamaliAmount, additionalHamaliAmount, totalAmount, rows };
  return reconcileToTotalRent ? reconcilePersistedBreakdown(state, totalRent, totalWithdrawing) : state;
}
