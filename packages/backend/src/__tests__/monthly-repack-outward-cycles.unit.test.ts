import { describe, expect, it } from 'vitest';
import { computeHybridDeliveryRent } from '../modules/delivery/handlers/delivery-hybrid-rent.helper.js';
import type { ActiveLifecycleOutwardHamaliState } from '../modules/common/hamali-resolution.js';

describe('Monthly Repack → Outward Cycle Exclusion (Backend Unit)', () => {
  const session = {} as never;
  const grn = {
    date: new Date('2026-04-01'),
    rentType: 'Monthly' as const,
    commodityId: 'cmd-1',
    bagType: 'Hybrid',
    hybridRenewals: ['2026-06-01', '2026-07-01'].map(start => ({
      start, rate: 30, hamaliRate: 10, confirmedAt: new Date(start), confirmedBy: 'admin',
    })),
    bagPrice: 30,
    bigBagPrice: 30,
    smallBagPrice: 30,
  };

  it('bills only post-repack June cycle for Hybrid GENERATE (₹2,700) & DEFER (₹4,050), skipping Apr & May', async () => {
    const immediateState: ActiveLifecycleOutwardHamaliState = {
      hasLifecycleContext: true,
      generationMode: 'GENERATE',
      billedHamaliAlreadySettled: true,
      billedHamaliRate: 10,
      totalBilledHamaliBags: 135,
      alreadyCreditedOutwardBags: 0,
      repackMovementDate: new Date('2026-06-15'),
    };
    const deferredState: ActiveLifecycleOutwardHamaliState = {
      ...immediateState,
      generationMode: 'DEFER',
      billedHamaliAlreadySettled: false,
    };

    const immRes = await computeHybridDeliveryRent({
      grn,
      withdrawnTotal: 135,
      deliveryDate: new Date('2026-06-20'),
      isSeasonalEval: false,
      effectiveHamaliRate: 10,
      outwardState: immediateState,
      bagCategory: 'Hybrid',
      monthlyBagPrice: 30,
      session,
    });
    expect(immRes.expectedRentCharge).toBe(2700); // June net 20 * 135; Apr & May excluded

    const defRes = await computeHybridDeliveryRent({
      grn,
      withdrawnTotal: 135,
      deliveryDate: new Date('2026-06-20'),
      isSeasonalEval: false,
      effectiveHamaliRate: 10,
      outwardState: deferredState,
      bagCategory: 'Hybrid',
      monthlyBagPrice: 30,
      session,
    });
    expect(defRes.expectedRentCharge).toBe(4050); // June inclusive 30 * 135 (1350 deferred Hamali + 2700 net)
    expect(immRes.expectedRentCharge + 135 * 10).toBe(defRes.expectedRentCharge);

    const julyImmRes = await computeHybridDeliveryRent({
      grn,
      withdrawnTotal: 135,
      deliveryDate: new Date('2026-07-10'),
      isSeasonalEval: false,
      effectiveHamaliRate: 10,
      outwardState: immediateState,
      bagCategory: 'Hybrid',
      monthlyBagPrice: 30,
      session,
    });
    expect(julyImmRes.expectedRentCharge).toBe(5400); // June (2700) + July (2700)
  });

  it('preserves cycle 0 when repacked in Month 1 (0 completed cycles)', async () => {
    const month1State: ActiveLifecycleOutwardHamaliState = {
      hasLifecycleContext: true,
      generationMode: 'GENERATE',
      billedHamaliAlreadySettled: true,
      billedHamaliRate: 10,
      totalBilledHamaliBags: 10,
      alreadyCreditedOutwardBags: 0,
      repackMovementDate: new Date('2026-04-05'),
    };
    const res = await computeHybridDeliveryRent({
      grn,
      withdrawnTotal: 10,
      deliveryDate: new Date('2026-04-15'),
      isSeasonalEval: false,
      effectiveHamaliRate: 10,
      outwardState: month1State,
      bagCategory: 'Hybrid',
      monthlyBagPrice: 30,
      session,
    });
    expect(res.expectedRentCharge).toBe(200); // 10 * 30 - 10 * 10
  });
});
