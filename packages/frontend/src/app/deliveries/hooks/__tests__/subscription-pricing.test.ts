import { describe, expect, it } from 'vitest';
import { deriveBagCompositionState } from '../../components/deliveryBagComposition.helper';
import type { CommodityRate, Grn, GrnInventorySummary } from '@cold-storage/contracts';
import { buildOutwardBreakdownState } from '../../components/outwardRentBreakdownRows.helper';
import { buildDeliverySubmitInputs, deriveCreateDeliveryFormState } from '../deliveryFormDerived.helper';

function rate(rentType: CommodityRate['rentType'], before: number, after: number): CommodityRate {
  return {
    id: rentType, commodityId: 'potato', isActive: true, rentType, smallRate: after, bigRate: after + 10,
    effectiveFrom: new Date('2026-04-15'), hamaliSnapshot: 6,
    rateHistory: [{ version: 1, effectiveFrom: new Date('2026-04-01'), smallRate: before, bigRate: before + 10, hamaliRate: 4 }],
  };
}

describe('Subscription breakdown and outward preview', () => {
  it.each([
    ['Monthly', '2026-04-25', 4, 150], ['Monthly', '2026-04-25', 6, 150],
    ['Seasonal_3M', '2026-04-25', 4, 580], ['Seasonal_3M', '2026-04-25', 6, 580],
    ['Monthly', '2026-05-17', 4, 200], ['Seasonal_3M', '2026-07-17', 4, 200],
  ] as const)('%s on %s with labour %i', (rentType, createDate, hamaliRate, expected) => {
    const date = new Date('2026-04-10');
    const selectedGrn = { rentType, date, bagType: 'S/B', hamaliRate: 4, activeHamaliRate: hamaliRate,
      completedRentThrough: createDate === '2026-04-25' && hamaliRate === 4 ? null : new Date(createDate) } as Grn;
    const seasonal = rate('Seasonal', 56, 68);
    const monthly = rate('Monthly', 13, 20);
    const form = deriveCreateDeliveryFormState({
      selectedGrn, grnSummary: null, createDate, bagCategory: 'Small & Big', manualBagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '',
      withdrawal: { availableSmall: 10, availableBig: 0, smallBags: 10, bigBags: 0, quantity: '' },
      createVehicleNumber: 'AP 26 TA 1234', createGpNumber: 'GP-A', createDriverName: 'Ramu', submitting: false, hamaliRate,
      seasonalCommodityRates: { small: 68, big: 78 }, monthlyCommodityRates: { small: 20, big: 30 },
      commodityRateDocs: { seasonal, monthly }, currentCommodityHamaliRate: 6, excludePeriodKeys: [],
    });
    expect(form.outwardRent).toBe(expected);
    const side = deriveBagCompositionState({
      rentType, bagType: 'S/B', inwardDate: date, deliveryDate: createDate, monthlyPricing: form.monthlyPricing, hamaliRate: form.activeHamaliRate,
      summary: { availableSmallBags: 10, availableBigBags: 0 } as GrnInventorySummary,
      withdrawal: { availableSmall: 10, availableBig: 0, smallBags: 10, bigBags: 0, quantity: '' },
      seasonalRates: form.initial, monthlyRates: rentType === 'Monthly' ? form.initial : { small: 20, big: 30 },
    });
    expect(side.displayRates.small * 10).toBe(expected);
    const state = buildOutwardBreakdownState({
      rentType, inwardDate: date, deliveryDate: createDate, smallBags: 10, bigBags: 0, bagType: 'S/B',
      seasonalRates: form.initial!, monthlyRates: rentType === 'Monthly' ? form.initial! : { small: 20, big: 30 },
      monthlyPricing: form.monthlyPricing, totalRent: form.outwardRent, hamaliRate: form.activeHamaliRate,
    });
    expect(state.rows.map(row => row.amount)).toEqual([expected]);
    expect(state).toMatchObject({ totalAmount: expected, hamaliAmount: 60, netStorageRent: expected - 60 });
  });

  it('carries forward agreed Hybrid rate without GRN-details renewal prompt and reflects Outward Without Repacking override', () => {
    const selectedGrn = { rentType: 'Monthly', date: new Date('2026-04-10'), bagType: 'Hybrid', bagPrice: 100,
      closingBags: 10, hamaliRate: 5, activeHamaliRate: 5 } as Grn;
    const preview = (manualBagPrice: number | '' = '', monthlyBagPrice: number | '' = '') => deriveCreateDeliveryFormState({
      selectedGrn, grnSummary: null, createDate: '2026-05-11', bagCategory: 'Hybrid', manualBagPrice, seasonalBagPrice: '', monthlyBagPrice,
      withdrawal: { availableSmall: 10, availableBig: 0, smallBags: '', bigBags: '', quantity: 2 },
      createVehicleNumber: 'AP 26 TA 1234', createGpNumber: 'GP-A', createDriverName: 'Ramu', submitting: false, hamaliRate: 5,
      seasonalCommodityRates: null, monthlyCommodityRates: null, currentCommodityHamaliRate: 10, excludePeriodKeys: [],
    });
    const carried = preview();
    expect(carried.rateGap).toBeUndefined();
    expect(carried.outwardRent).toBe(400);
    const overridden = preview(120, 120);
    expect(overridden.outwardRent).toBe(480);
    const state = buildOutwardBreakdownState({ rentType: 'Monthly', bagType: 'Hybrid', inwardDate: selectedGrn.date, deliveryDate: '2026-05-11',
      seasonalRates: { small: 900, big: 950 }, monthlyRates: { small: 400, big: 500 }, smallBags: 2, bigBags: 0,
      monthlyBagPrice: 120, monthlyPricing: overridden.monthlyPricing, totalRent: overridden.outwardRent, hamaliRate: 5 });
    expect(state.totalAmount).toBe(480);
  });

  it('blocks an unpriced April intake when only June prices exist', () => {
    const selectedGrn = { rentType: 'Monthly', date: new Date('2026-04-10'), bagType: 'S/B', hamaliRate: 4 } as Grn;
    const monthly = { ...rate('Monthly', 13, 20), effectiveFrom: new Date('2026-06-01'), rateHistory: [] };
    const form = deriveCreateDeliveryFormState({
      selectedGrn, grnSummary: null, createDate: '2026-06-15', bagCategory: 'Small & Big', manualBagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '',
      withdrawal: { availableSmall: 10, availableBig: 0, smallBags: 10, bigBags: 0, quantity: '' },
      createVehicleNumber: 'AP 26 TA 1234', createGpNumber: 'GP-A', createDriverName: 'Ramu', submitting: false, hamaliRate: 4,
      seasonalCommodityRates: null, monthlyCommodityRates: { small: 20, big: 30 }, commodityRateDocs: { seasonal: null, monthly }, excludePeriodKeys: [],
    });
    expect(form.rateGap).toContain('2026-04-10');
    expect(form.isFormValid).toBe(false);
    expect(form.outwardRent).toBe(0);
  });

  it('keeps January through March inside one three-month base', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Seasonal_3M', inwardDate: '2026-01-05', deliveryDate: '2026-03-20', smallBags: 50, bigBags: 0,
      seasonalRates: { small: 30, big: 35 }, monthlyRates: { small: 10, big: 15 }, totalRent: 1500,
    });
    expect(state.rows.map(row => row.amount)).toEqual([1500]);
  });

  it('uses each monthly boundary including a price reduction', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Monthly', inwardDate: '2026-04-01', deliveryDate: '2026-07-05', smallBags: 10, bigBags: 5, hamaliRate: 20,
      seasonalRates: { small: 0, big: 0 }, monthlyRates: { small: 30, big: 45 }, totalRent: 1425,
      monthlyPricing: { monthlyRateDoc: { smallRate: 25, bigRate: 40, effectiveFrom: '2026-06-15', hamaliSnapshot: 20,
        rateHistory: [{ smallRate: 40, bigRate: 55, effectiveFrom: '2026-05-01', hamaliRate: 20 }] } },
    });
    expect(state.rows.map(row => row.amount)).toEqual([525, 375, 375, 150]);
    expect(state.totalAmount).toBe(1425);
  });

  it('keeps Hybrid rate inputs unblocked when rates are missing, prevents S/M cross-fill, and respects explicit clear', () => {
    const grn = { rentType: 'Seasonal', date: new Date('2024-01-01'), bagType: 'S/B', hamaliRate: 25, closingBags: 10 } as Grn;
    const common = {
      selectedGrn: grn, grnSummary: null, createDate: '2026-12-29', bagCategory: 'Hybrid' as const,
      withdrawal: { availableSmall: 10, availableBig: 0, smallBags: '' as const, bigBags: '' as const, quantity: 4 },
      createVehicleNumber: 'UP32AA1111', createGpNumber: 'GP-0008', createDriverName: 'Ramesh',
      submitting: false, hamaliRate: 25, seasonalCommodityRates: null, monthlyCommodityRates: null, excludePeriodKeys: [],
    };
    const empty = deriveCreateDeliveryFormState({ ...common, manualBagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '' });
    expect(empty.rateGap).toBeUndefined();
    expect(empty.hybridRateError).toContain('Hybrid rate is required');
    expect(empty.isFormValid).toBe(false);
    expect(empty.outwardRent).toBe(0);

    const seasonalOnly = deriveCreateDeliveryFormState({ ...common, manualBagPrice: '', seasonalBagPrice: 100, monthlyBagPrice: '' });
    expect(seasonalOnly.isFormValid).toBe(false);
    expect(buildDeliverySubmitInputs({
      createGrnId: 'g1', createDate: '2026-12-29', bagCategory: 'Hybrid', derived: seasonalOnly,
      manualBagPrice: '', seasonalBagPrice: 100, monthlyBagPrice: '', createVehicleNumber: 'UP32AA1111',
      createDriverName: 'Ramesh', createWeight: '', createGpNumber: 'GP-0008', createRemarks: '', idempotencyKey: 'k1',
    }).monthlyBagPrice).toBeUndefined();

    const monthlyOnly = deriveCreateDeliveryFormState({ ...common, createDate: '2026-01-15', manualBagPrice: '', seasonalBagPrice: '', monthlyBagPrice: 30 });
    expect(monthlyOnly.isFormValid).toBe(false);
    expect(buildDeliverySubmitInputs({
      createGrnId: 'g1', createDate: '2026-01-15', bagCategory: 'Hybrid', derived: monthlyOnly,
      manualBagPrice: '', seasonalBagPrice: '', monthlyBagPrice: 30, createVehicleNumber: 'UP32AA1111',
      createDriverName: 'Ramesh', createWeight: '', createGpNumber: 'GP-0008', createRemarks: '', idempotencyKey: 'k2',
    }).seasonalBagPrice).toBeUndefined();

    const validDual = deriveCreateDeliveryFormState({ ...common, manualBagPrice: '', seasonalBagPrice: 100, monthlyBagPrice: 30 });
    expect(validDual.isFormValid).toBe(true);
    expect(validDual.outwardRent).toBe(1120);

    const cleared = deriveCreateDeliveryFormState({
      ...common, selectedGrn: { ...grn, bagType: 'Hybrid', bagPrice: 100, smallBagPrice: 100, bigBagPrice: 30 },
      manualBagPrice: null, seasonalBagPrice: null, monthlyBagPrice: 30,
    });
    expect(cleared.isFormValid).toBe(false);
    expect(cleared.outwardRent).toBe(0);
  });
});
