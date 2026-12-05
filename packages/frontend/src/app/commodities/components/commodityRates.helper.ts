import { validateSubscriptionRateAboveHamali, type Commodity, type CommodityRate, type CommodityRentType } from '@cold-storage/contracts';

export interface CommodityRatesFormState {
  seasonalSmall: number | '';
  seasonalBig: number | '';
  monthlySmall: number | '';
  monthlyBig: number | '';
}

export const EMPTY_RATES_FORM: CommodityRatesFormState = {
  seasonalSmall: '',
  seasonalBig: '',
  monthlySmall: '',
  monthlyBig: '',
};

export type CommodityRatesDraftState = Record<keyof CommodityRatesFormState, string>;

export const EMPTY_RATES_DRAFT: CommodityRatesDraftState = {
  seasonalSmall: '',
  seasonalBig: '',
  monthlySmall: '',
  monthlyBig: '',
};

/** Preserves partial decimal keystrokes like "10." or "10.0" while typing. */
export function sanitizeRateDraftInput(raw: string, previous: string): string {
  const trimmed = raw.trim();
  return /^\d*\.?\d*$/.test(trimmed) ? trimmed : previous;
}

export function toRatesFormState(draft: CommodityRatesDraftState): CommodityRatesFormState {
  return {
    seasonalSmall: parseRateInput(draft.seasonalSmall),
    seasonalBig: parseRateInput(draft.seasonalBig),
    monthlySmall: parseRateInput(draft.monthlySmall),
    monthlyBig: parseRateInput(draft.monthlyBig),
  };
}

export function hydrateRatesDraft(rates: StoredCommodityRate[]): CommodityRatesDraftState | null {
  const form = hydrateRatesForm(rates);
  if (!form) return null;
  return {
    seasonalSmall: form.seasonalSmall === '' ? '' : String(form.seasonalSmall),
    seasonalBig: form.seasonalBig === '' ? '' : String(form.seasonalBig),
    monthlySmall: form.monthlySmall === '' ? '' : String(form.monthlySmall),
    monthlyBig: form.monthlyBig === '' ? '' : String(form.monthlyBig),
  };
}

export function parseRateInput(raw: string): number | '' {
  const trimmed = raw.trim();
  if (trimmed === '' || !/^\d*\.?\d*$/.test(trimmed) || trimmed === '.') return '';
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : '';
}

function checkRate(value: number | '', label: string, errors: Record<string, string>, key: string, hamaliRate?: number): void {
  if (typeof value !== 'number' || !(value > 0)) {
    errors[key] = `${label} must be greater than zero`;
  } else if (value > 100000) {
    errors[key] = `${label} cannot exceed ₹100,000`;
  } else {
    const err = validateSubscriptionRateAboveHamali(value, hamaliRate, label);
    if (err) errors[key] = err;
  }
}

export function validateRatesForm(state: CommodityRatesFormState, hamaliRate?: number): Record<string, string> {
  const errors: Record<string, string> = {};
  checkRate(state.seasonalSmall, 'Seasonal small-bag rate', errors, 'seasonalSmall', hamaliRate);
  checkRate(state.seasonalBig, 'Seasonal big-bag rate', errors, 'seasonalBig', hamaliRate);
  checkRate(state.monthlySmall, 'Monthly small-bag rate', errors, 'monthlySmall', hamaliRate);
  checkRate(state.monthlyBig, 'Monthly big-bag rate', errors, 'monthlyBig', hamaliRate);
  return errors;
}

export interface RateUpsertPayload {
  rentType: CommodityRentType;
  smallRate: number;
  bigRate: number;
}

export type StoredCommodityRate = Pick<CommodityRate, 'rentType' | 'smallRate' | 'bigRate'>;

/** Maps fetched controller rows onto the form; null when nothing is configured yet. */
export function hydrateRatesForm(rates: StoredCommodityRate[]): CommodityRatesFormState | null {
  if (rates.length === 0) return null;
  const byType = new Map(rates.map((r) => [r.rentType, r]));
  return {
    seasonalSmall: byType.get('Seasonal')?.smallRate ?? '',
    seasonalBig: byType.get('Seasonal')?.bigRate ?? '',
    monthlySmall: byType.get('Monthly')?.smallRate ?? '',
    monthlyBig: byType.get('Monthly')?.bigRate ?? '',
  };
}

/** Both payloads are always sent together so seasonal/monthly stay in sync. */
export function buildRatePayloads(state: CommodityRatesFormState): RateUpsertPayload[] {
  return [
    { rentType: 'Seasonal', smallRate: Number(state.seasonalSmall), bigRate: Number(state.seasonalBig) },
    { rentType: 'Monthly', smallRate: Number(state.monthlySmall), bigRate: Number(state.monthlyBig) },
  ];
}

export interface RateMatrixRow {
  title: string;
  subtitle: string;
  smallKey: 'seasonalSmall' | 'monthlySmall';
  smallId: string;
  smallAriaLabel: string;
  bigKey: 'seasonalBig' | 'monthlyBig';
  bigId: string;
  bigAriaLabel: string;
}

/** Builds the 2x2 Price Controller rates matrix rows for seasonal and monthly subscriptions. */
export function getRateMatrixRows(commodity: Pick<Commodity, 'seasonDuration'>): RateMatrixRow[] {
  return [
    {
      title: 'Seasonal Subscription',
      subtitle: commodity.seasonDuration === 'Seasonal_3M' ? '3 Months (₹/bag)' : 'March–December (₹/bag)',
      smallKey: 'seasonalSmall',
      smallId: 'rate-seasonal-small',
      smallAriaLabel: 'Seasonal Small-Bag Rate (₹/bag)',
      bigKey: 'seasonalBig',
      bigId: 'rate-seasonal-big',
      bigAriaLabel: 'Seasonal Big-Bag Rate (₹/bag)',
    },
    {
      title: 'Monthly Subscription',
      subtitle: 'Per month (₹/bag/month)',
      smallKey: 'monthlySmall',
      smallId: 'rate-monthly-small',
      smallAriaLabel: 'Monthly Small-Bag Rate (₹/bag/month)',
      bigKey: 'monthlyBig',
      bigId: 'rate-monthly-big',
      bigAriaLabel: 'Monthly Big-Bag Rate (₹/bag/month)',
    },
  ];
}

/** Resolves a single rate field for a commodity from the rates lookup map. */
export function getCommodityRateValue(
  ratesMap: Record<string, CommodityRate[]> | undefined,
  commodityId: string,
  field: keyof CommodityRatesFormState,
): number | '' {
  const commodityRates = ratesMap?.[commodityId];
  if (!commodityRates || commodityRates.length === 0) return '';
  const hydrated = hydrateRatesForm(commodityRates);
  return hydrated ? hydrated[field] : '';
}

/** Formats a numeric commodity rate cell in rupees. */
export function formatCommodityRateValue(val: number): string {
  return `₹${val % 1 === 0 ? val : val.toFixed(2)}`;
}
