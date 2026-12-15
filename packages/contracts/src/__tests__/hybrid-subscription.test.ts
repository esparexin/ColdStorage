import { describe, expect, it } from 'vitest';
import {
  hasHybridAgreement, confirmHybridRateSchema, hybridRenewalsSchema, hybridSubscriptions, resolveHybridBoundaryHamali,
} from '../hybrid-subscription.js';

const asOf = new Date('2026-12-14T07:00:00Z');
const row = (start: string, rate: number) => ({ start, rate, hamaliRate: 5, confirmedBy: 'operator', confirmedAt: asOf });

describe('Hybrid subscription calendar', () => {
  it.each([
    ['Monthly', '2026-10-10', '2026-11-10', '2026-12-10'],
    ['Seasonal_3M', '2026-08-10', '2026-11-10', '2026-12-10'],
    ['Seasonal', '2026-01-10', '2026-02-01', '2026-03-01'],
  ] as const)('%s requires each manual renewal and settles only once', (rentType, start, past, active) => {
    const terms = { rentType, date: new Date(start + 'T00:00:00+05:30'), bagPrice: 25, hamaliRate: 5 };
    const incomplete = hybridSubscriptions(terms, asOf);
    expect(incomplete.activeNet).toBeNull();
    expect(() => incomplete.settle(12)).toThrow(past);
    expect(() => incomplete.settle(12, true)).toThrow(past);
    expect(() => hybridSubscriptions({ ...terms, hybridRenewals: [row(active, 105)] }, asOf)).toThrow('calendar');
    const previous = { ...terms, hybridRenewals: [row(past, 35)] };
    expect(() => hybridSubscriptions(previous, asOf).settle(12)).toThrow(active);
    expect(hybridSubscriptions(previous, asOf).settle(10, true).amount).toBe(500);
    const confirmed = { ...terms, hybridRenewals: [...previous.hybridRenewals, row(active, 105)] };
    const plan = hybridSubscriptions(confirmed, asOf);
    const { amount, completedRentThrough } = plan.settle(12);
    expect(amount).toBe(600);
    expect(completedRentThrough).toEqual(new Date(active + 'T00:00:00+05:30'));
    const next = hybridSubscriptions({ ...confirmed, completedRentThrough }, asOf);
    expect(next.outward(2, 8).expectedRentCharge).toBe(216);
    expect(next.activeNet).toBe(100);
    expect(next.settle(11).amount).toBe(0);
    expect(() => hybridSubscriptions({ ...confirmed, completedRentThrough: asOf }, asOf)).toThrow('boundary');
  });

  it('distinguishes converted S/B rates from manual agreements without selecting a fallback', () => {
    const lot = { bagType: 'Hybrid', bagPrice: 120 };
    expect(hasHybridAgreement(lot)).toBe(true);
    expect(hasHybridAgreement({ ...lot, smallBagPrice: 120, bigBagPrice: 35 })).toBe(false);
    expect(hasHybridAgreement({ ...lot, bagPrice: 30, bigBagPrice: 30 })).toBe(false);
    expect(hasHybridAgreement({ ...lot, bigBagPrice: 35, hybridRenewals: [row('2026-02-01', 35)] })).toBe(true);
  });

  it('uses three distinct historical net prices plus release labor once', () => {
    const plan = hybridSubscriptions({
      rentType: 'Monthly', date: new Date('2026-10-10'), bagPrice: 100, hamaliRate: 5,
      hybridRenewals: [
        { ...row('2026-11-10', 120), hamaliRate: 8 },
        { ...row('2026-12-10', 140), hamaliRate: 9 },
      ],
    }, asOf);
    expect(plan.outward(2, 5).expectedRentCharge).toBe(686);
    expect(plan.outward(2, 12).expectedRentCharge).toBe(700);
  });

  it('rejects forged evidence, duplicate confirmations and invalid dates', () => {
    const first = row('2026-02-01', 35);
    expect(confirmHybridRateSchema.safeParse(first).success).toBe(false);
    for (const rows of [[first, first], [row('2026-03-01', 105), first], [row('2026-02-30', 40)],
      [row('2026-02-01', 5)], [{ ...first, arbitrary: true }]]) {
      expect(hybridRenewalsSchema.safeParse(rows).success).toBe(false);
    }
    expect(() => hybridSubscriptions({ date: new Date(NaN), rentType: 'Monthly' }, asOf)).toThrow('date');
  });

  it('does not guess from later or conflicting controller evidence', () => {
    const later = { smallRate: 50, bigRate: 100, effectiveFrom: new Date('2026-06-01'), hamaliSnapshot: 8 };
    expect(() => resolveHybridBoundaryHamali('2026-04-01', {}, [later])).toThrow('evidence');
    expect(() => resolveHybridBoundaryHamali('2026-07-01', {}, [later, { ...later, hamaliSnapshot: 7 }])).toThrow('evidence');
  });
});
