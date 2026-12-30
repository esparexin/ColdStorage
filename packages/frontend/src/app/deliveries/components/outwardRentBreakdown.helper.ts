import React from 'react';
import {
  calculate3MAdditionalMonths, deriveNetStorageRate,
  calculateBoundaryMonthlySubscription,
  calculateHamaliAmount,
  calculateMonthlyElapsedCycles,
  calculateRentAmount,
  resolveActiveSubscriptionPeriodKey,
  resolveCompletedMonthlyPreRepackCycles,
  type CalculateBoundaryMonthlyInput, type ResolvedOutwardBreakdownRates,
} from '@cold-storage/contracts';
import type { DataTableColumn } from '@/components/ui';

export interface RentBreakdownItem { id: string; title: string; periodMeta: string; details: string; amount: number; }

export function deriveLivePeriodLabel(asOfDate: Date | string | null | undefined, excludePeriodKeys?: string[]): string | undefined {
  if (!asOfDate) return undefined;
  const activeKey = resolveActiveSubscriptionPeriodKey(asOfDate);
  if (!activeKey || (excludePeriodKeys && !excludePeriodKeys.includes(activeKey))) return undefined;
  const yr = new Date(asOfDate).getFullYear();
  return activeKey.startsWith('SEASON') ? `(${yr}) Mar - Dec` : activeKey.startsWith('JANUARY') ? `(${yr}) January` : `(${yr}) February`;
}

export function getPeriodMeta(periodType: string) {
  if (periodType === 'JANUARY') return { type: 'Monthly Extension', range: 'Jan 1 – Jan 31' };
  if (periodType === 'FEBRUARY') return { type: 'Monthly Extension', range: 'Feb 1 – Feb 28' };
  return { type: 'Seasonal Storage', range: 'Mar 1 – Dec 31' };
}

function extractYear(periodKey: string, fallbackLabel: string): string {
  const match = periodKey.match(/\d{4}/) || fallbackLabel.match(/\d{4}/);
  return match ? match[0] : '';
}

export function formatBagRateDetails(params: {
  isHybrid: boolean;
  totalWithdrawing: number;
  smallBags: number;
  bigBags: number;
  smallRate: number;
  bigRate: number;
  amount: number;
  months?: number;
}): string {
  const { isHybrid, totalWithdrawing, smallBags, bigBags, smallRate, bigRate, amount, months = 1 } = params;
  const mult = months > 1 ? ` × ${months}` : '';
  if (isHybrid) return `${totalWithdrawing} Bags × ₹${smallRate}${mult} (₹${amount.toLocaleString('en-IN')})`;
  const parts: string[] = [];
  if (smallBags > 0) parts.push(`${smallBags} Small × ₹${smallRate}${mult} (₹${(smallBags * smallRate * months).toLocaleString('en-IN')})`);
  if (bigBags > 0) parts.push(`${bigBags} Big × ₹${bigRate}${mult} (₹${(bigBags * bigRate * months).toLocaleString('en-IN')})`);
  return parts.join(' + ') || '0 bags';
}

export function formatSeasonalBreakdownRows(params: {
  periods: Array<{
    periodKey: string;
    label: string;
    periodType: 'SEASON' | 'JANUARY' | 'FEBRUARY';
    smallBags: number;
    bigBags: number;
    smallRate: number;
    bigRate: number;
    amount: number;
  }>;
  isHybrid: boolean;
  totalWithdrawing: number;
  hamaliRate?: number | null;
  livePeriodLabel?: string;
  includeAdditionalHamaliRow?: boolean;
}): RentBreakdownItem[] {
  const { periods, isHybrid, totalWithdrawing, hamaliRate } = params;
  const rows: RentBreakdownItem[] = [];

  for (let i = 0; i < periods.length; i += 1) {
    const p = periods[i];
    const yr = extractYear(p.periodKey, p.label);
    const next = periods[i + 1];
    const nextYr = next ? extractYear(next.periodKey, next.label) : '';
    if (p.periodType === 'JANUARY' && next?.periodType === 'FEBRUARY' && yr && yr === nextYr) {
      const amount = Number((p.amount + next.amount).toFixed(2));
      const sameRate = p.smallRate === next.smallRate && p.bigRate === next.bigRate;
      const details = sameRate
        ? formatBagRateDetails({ isHybrid, totalWithdrawing, smallBags: p.smallBags, bigBags: p.bigBags, smallRate: p.smallRate, bigRate: p.bigRate, amount, months: 2 })
        : `Jan: ${formatBagRateDetails({ isHybrid, totalWithdrawing, smallBags: p.smallBags, bigBags: p.bigBags, smallRate: p.smallRate, bigRate: p.bigRate, amount: p.amount })} | Feb: ${formatBagRateDetails({ isHybrid, totalWithdrawing, smallBags: next.smallBags, bigBags: next.bigBags, smallRate: next.smallRate, bigRate: next.bigRate, amount: next.amount })}`;
      rows.push({ id: `JAN_FEB_${yr}`, title: `Jan - Feb ${yr}`, periodMeta: '', details, amount });
      i += 1;
      continue;
    }
    const title = p.periodType === 'SEASON' ? (yr ? `(${yr}) Mar - Dec` : p.label)
      : p.periodType === 'JANUARY' ? (yr ? `Jan ${yr}` : 'January') : (yr ? `Feb ${yr}` : 'February');
    const details = formatBagRateDetails({
      isHybrid, totalWithdrawing, smallBags: p.smallBags, bigBags: p.bigBags,
      smallRate: p.smallRate, bigRate: p.bigRate, amount: p.amount,
    });
    rows.push({ id: p.periodKey, title, periodMeta: '', details, amount: p.amount });
  }

  if (params.livePeriodLabel) {
    rows.push({ id: 'live-subscription-info', title: params.livePeriodLabel, periodMeta: '', details: 'Active Subscription (Billed at Outward)', amount: 0 });
  }
  const allowHamaliRow = periods.length === 0 || Boolean(params.includeAdditionalHamaliRow);
  return allowHamaliRow ? appendHamaliRowIfNeeded(rows, totalWithdrawing, hamaliRate) : rows;
}

export type MonthlyBreakdownPricing = Pick<CalculateBoundaryMonthlyInput, 'monthlyRateDoc' | 'startCycleIndex' | 'hamaliAlreadySettled'> & {
  configuredHamali?: number | null; gross?: number; settled?: boolean;
};

export function buildNonSeasonalPeriodRows(params: {
  monthlyPricing?: MonthlyBreakdownPricing;
  isSeasonal3M: boolean;
  isHybrid: boolean;
  storageOnly?: boolean;
  completedRentThrough?: Date | string | null;
  bagCategory?: string;
  inwardDate?: Date | string | null;
  deliveryDate: Date | string;
  rentMonths?: number | null;
  totalRent: number;
  totalWithdrawing: number;
  hamaliRate?: number | null;
  isRatesInclusiveOfHamali?: boolean;
  yearlyMonthlyRatesByYear?: Record<string, number>;
  resolved: ResolvedOutwardBreakdownRates;
}): { rows: RentBreakdownItem[]; derivedTotal: number } {
  const { isSeasonal3M, isHybrid, storageOnly, completedRentThrough, bagCategory, inwardDate, deliveryDate, rentMonths, totalRent, totalWithdrawing, hamaliRate, isRatesInclusiveOfHamali, yearlyMonthlyRatesByYear, resolved } = params;
  const hVal = typeof hamaliRate === 'number' && hamaliRate > 0 ? hamaliRate : 0;
  const rows: RentBreakdownItem[] = [];
  let derivedTotal = totalRent;
  const elapsedCompleted = storageOnly && inwardDate
    ? Math.max(0, calculateMonthlyElapsedCycles(inwardDate, deliveryDate) - 1)
    : undefined;
  const start = storageOnly && inwardDate
    ? resolveCompletedMonthlyPreRepackCycles(inwardDate, completedRentThrough)
    : (params.monthlyPricing?.startCycleIndex ?? 0);
  const pricing = { ...params.monthlyPricing, monthlyRateDoc: isHybrid ? undefined : params.monthlyPricing?.monthlyRateDoc, firstEligibleCycleIndex: start };

  if (isSeasonal3M) {
    if (storageOnly && elapsedCompleted !== undefined && elapsedCompleted < 3) {
      return { rows, derivedTotal: 0 };
    }
    const baseRate = (rate: number) => pricing.hamaliAlreadySettled && isRatesInclusiveOfHamali !== false ? deriveNetStorageRate(rate, hVal) : rate;
    const baseRateS = baseRate(resolved.effectiveSeasonalRates.small);
    const baseRateB = baseRate(resolved.effectiveSeasonalRates.big);
    const baseAmt = start < 3 && totalWithdrawing > 0 ? calculateRentAmount({
      rentType: 'Seasonal_3M', bags: totalWithdrawing, bagType: isHybrid ? 'Hybrid' : 'S+B',
      smallBags: resolved.smallBags, bigBags: resolved.bigBags,
      ...(isHybrid ? { bagPrice: baseRateS } : { smallBagPrice: baseRateS, bigBagPrice: baseRateB }), rentMonths: 1,
    }) : 0;
    if (start < 3 && (baseAmt > 0 || totalRent > 0)) {
      const displayBase = baseAmt > 0 ? baseAmt : totalRent;
      rows.push({
        id: 'seasonal-3m-base', title: 'Seasonal (3 Months) Storage', periodMeta: '',
        details: formatBagRateDetails({ isHybrid, totalWithdrawing, smallBags: resolved.smallBags, bigBags: resolved.bigBags, smallRate: baseRateS, bigRate: baseRateB, amount: displayBase }),
        amount: displayBase,
      });
    }
    const extraMonths = elapsedCompleted !== undefined
      ? Math.max(0, elapsedCompleted - Math.max(3, start))
      : (inwardDate ? calculate3MAdditionalMonths(inwardDate, deliveryDate) : 0);
    if (extraMonths > 0 && inwardDate && totalWithdrawing > 0) {
      const extra = calculateBoundaryMonthlySubscription({
        inwardDate, deliveryDate, bagType: isHybrid ? 'Hybrid' : 'S+B', bagCategory,
        smallBags: resolved.smallBags, bigBags: resolved.bigBags, totalBags: totalWithdrawing,
        cycle0Rates: { small: resolved.effectiveMonthlyRates.small, big: resolved.effectiveMonthlyRates.big, single: resolved.effectiveMonthlyRates.small },
        ...pricing, startCycleIndex: Math.max(3, start),
        ...(elapsedCompleted !== undefined ? { cycleCountOverride: extraMonths } : {}),
        hamaliRate: hVal, isHamaliApplicable: hVal > 0, isRatesInclusiveOfHamali,
        ...(yearlyMonthlyRatesByYear ? { yearlyMonthlyRatesByYear } : {}),
      });
      for (const c of extra.cycles) {
        rows.push({
          id: `extra-month-${c.cycleIndex}`,
          title: c.boundaryDate ? c.boundaryDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : `Month ${c.cycleIndex + 1}`,
          periodMeta: '',
          details: formatBagRateDetails({ isHybrid, totalWithdrawing, smallBags: resolved.smallBags, bigBags: resolved.bigBags, smallRate: c.smallRate, bigRate: c.bigRate, amount: c.amount }),
          amount: c.amount,
        });
      }
      if (baseAmt > 0 || start >= 3) derivedTotal = Number((baseAmt + extra.totalRent).toFixed(2));
    } else if (storageOnly && baseAmt > 0) {
      derivedTotal = Number(baseAmt.toFixed(2));
    }
    return { rows, derivedTotal };
  }

  const completedMonthlyCount = elapsedCompleted !== undefined ? Math.max(0, elapsedCompleted - start) : undefined;
  const mSub = totalWithdrawing > 0 && (completedMonthlyCount === undefined || completedMonthlyCount > 0)
    ? calculateBoundaryMonthlySubscription({
        ...pricing, inwardDate, deliveryDate, rentMonths, bagType: isHybrid ? 'Hybrid' : 'S+B', bagCategory,
        smallBags: resolved.smallBags, bigBags: resolved.bigBags, totalBags: totalWithdrawing,
        cycle0Rates: { small: resolved.effectiveMonthlyRates.small, big: resolved.effectiveMonthlyRates.big, single: resolved.effectiveMonthlyRates.small },
        ...(completedMonthlyCount !== undefined ? { cycleCountOverride: completedMonthlyCount } : {}),
        hamaliRate: hVal, isHamaliApplicable: hVal > 0, isRatesInclusiveOfHamali,
        ...(yearlyMonthlyRatesByYear ? { yearlyMonthlyRatesByYear } : {}),
      })
    : { totalRent: 0, cycles: [] };
  if (mSub.cycles.length > 0 && (mSub.totalRent > 0 || totalRent > 0)) {
    derivedTotal = mSub.totalRent > 0 ? mSub.totalRent : totalRent;
    for (const c of mSub.cycles) {
      const amt = mSub.cycles.length === 1 && mSub.totalRent === 0 ? totalRent : c.amount;
      rows.push({
        id: mSub.cycles.length === 1 ? 'single-period' : `monthly-cycle-${c.cycleIndex}`,
        title: mSub.cycles.length === 1 ? 'Monthly Storage' : (c.boundaryDate ? c.boundaryDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : `Month ${c.cycleIndex + 1}`),
        periodMeta: mSub.cycles.length === 1 ? '1 cycle' : '',
        details: formatBagRateDetails({ isHybrid, totalWithdrawing, smallBags: resolved.smallBags, bigBags: resolved.bigBags, smallRate: c.smallRate, bigRate: c.bigRate, amount: amt }),
        amount: amt,
      });
    }
  }
  return { rows, derivedTotal };
}

export function appendHamaliRowIfNeeded(rows: RentBreakdownItem[], totalWithdrawing: number, hamaliRate?: number | null): RentBreakdownItem[] {
  if (typeof hamaliRate === 'number' && hamaliRate > 0 && totalWithdrawing > 0 && !rows.some((r) => r.id === 'hamali-charges')) {
    return [...rows, { id: 'hamali-charges', title: 'Hamali Charges', periodMeta: '', details: `${totalWithdrawing} bags × ₹${hamaliRate.toFixed(2)} / bag`, amount: calculateHamaliAmount(totalWithdrawing, hamaliRate) }];
  }
  return rows;
}

export const breakdownColumns: DataTableColumn<RentBreakdownItem>[] = [
  {
    key: 'dates',
    header: 'Rent Dates',
    render: (r) => (
      r.periodMeta
        ? React.createElement('div', null,
            React.createElement('div', { style: { fontWeight: 'var(--font-medium)' } }, r.title),
            React.createElement('div', { style: { fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' } }, r.periodMeta),
          )
        : React.createElement('div', { style: { fontWeight: 'var(--font-medium)' } }, r.title)
    ),
  },
  {
    key: 'details',
    header: 'Rent Details',
    render: (r) => React.createElement('span', { style: { color: 'var(--color-text-secondary)' } }, r.details),
  },
  {
    key: 'amount',
    header: 'Amount',
    align: 'right',
    render: (r) => (
      React.createElement('span', { style: { fontWeight: 'var(--font-medium)' } },
        `₹${r.amount.toLocaleString('en-IN')}`,
      )
    ),
  },
];
