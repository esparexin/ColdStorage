import { describe, expect, it } from 'vitest';
import type { Grn, RentDeliveryBill } from '@cold-storage/contracts';
import { deriveCreateDeliveryFormState } from '../deliveryFormDerived.helper';

function makeGrn(overrides: Partial<Grn> = {}): Grn {
  return {
    id: 'grn-0005',
    facilityId: 'fac-1',
    grnNumber: 'GRN-0005',
    inwardReceiptNumber: 'RCPT-0005',
    date: new Date('2026-04-01'),
    customerId: 'cust-1',
    customerName: 'Farmer A',
    commodityId: 'cmd-1',
    commodityName: 'Mirchi',
    chamber: 'CH-01',
    bags: 10,
    bagType: 'S/B',
    smallBags: 5,
    bigBags: 5,
    rentType: 'Seasonal',
    rentAmount: 1000,
    hamaliRate: 20,
    hamaliAmount: 0,
    activeMovementId: 'mov-repack-1',
    activeHamaliRate: 25,
    status: 'OPEN',
    loanStatus: 'NOT_TAKEN',
    totalBagsWeight: 500,
    smallBagPrice: 100,
    bigBagPrice: 150,
    bondNumber: null,
    isBondForLoan: false,
    isCompositionVerified: true,
    createdBy: 'usr-1',
    createdAt: new Date('2026-04-01'),
    updatedAt: new Date('2026-06-15'),
    ...overrides,
  };
}

function makeBill(overrides: Partial<RentDeliveryBill> = {}): RentDeliveryBill {
  return {
    deliveryId: 'del-rpk-1',
    challanNumber: 'DC-001',
    date: new Date('2026-06-15'),
    totalBags: 10,
    smallBags: 5,
    bigBags: 5,
    rentCharge: 250,
    rentTotalPaid: 0,
    rentRemainingBalance: 250,
    rentPaymentStatus: 'Not Settled',
    movementId: 'mov-repack-1',
    billScope: 'REPACK_NEW_BAGS',
    hamaliGenerationMode: 'GENERATE',
    billedHamaliRate: 25,
    billedHamaliBags: 10,
    billedHamaliAmount: 250,
    ...overrides,
  };
}

describe('deriveCreateDeliveryFormState — Phase 2E.1 Repack Hamali parity', () => {
  const base = {
    grnSummary: null,
    createDate: '2026-07-01',
    bagCategory: 'Small & Big' as const,
    manualBagPrice: '' as const,
    seasonalBagPrice: '' as const,
    monthlyBagPrice: '' as const,
    withdrawal: { smallBags: 5, bigBags: 5, availableSmall: 5, availableBig: 5, quantity: 0 },
    createVehicleNumber: 'AP09AB1234',
    createGpNumber: 'GP-1',
    createDriverName: 'Driver',
    submitting: false,
    hamaliRate: 25,
    seasonalCommodityRates: { small: 100, big: 150 },
    monthlyCommodityRates: { small: 20, big: 30 },
    excludePeriodKeys: [],
  };

  it('keeps April target prices after a May merge and a July partial outward', () => {
    const state = deriveCreateDeliveryFormState({
      ...base, selectedGrn: makeGrn({
        smallBagPrice: null, bigBagPrice: null, activeMovementId: null, hamaliRate: 8, activeHamaliRate: 8,
        completedRentThrough: new Date('2026-05-15'), bags: 130, smallBags: 80, bigBags: 50,
      }),
      withdrawal: { smallBags: 25, bigBags: 15, availableSmall: 80, availableBig: 50, quantity: 0 },
      seasonalCommodityRates: { small: 85, big: 110 }, currentCommodityHamaliRate: 10,
      commodityRateDocs: { monthly: null, seasonal: {
        id: 'rate', commodityId: 'cmd-1', rentType: 'Seasonal', isActive: true,
        smallRate: 85, bigRate: 110, hamaliSnapshot: 10, effectiveFrom: new Date('2026-05-01'),
        rateHistory: [{ version: 1, smallRate: 68, bigRate: 98, hamaliRate: 8, effectiveFrom: new Date('2026-04-01') }],
      } },
    });
    expect(state.activeHamaliRate).toBe(8);
    expect(state.periodRatesByKey?.SEASON_2026).toEqual({ small: 68, big: 98 });
    expect(state.outwardRent).toBe(3250);
  });

  it('uses net storage rates (₹1,000) when Immediate REPACK_NEW_BAGS Hamali was billed, and original storage plus latest labour (₹1,300) when Deferred', () => {
    const grn = makeGrn();
    const immediate = deriveCreateDeliveryFormState({
      ...base,
      selectedGrn: grn,
      deliveryBills: [makeBill()],
    });
    expect(immediate.outwardRent).toBe(1000);
    expect(immediate.inwardHamaliAlreadySettled).toBe(true);
    expect(immediate.activeHamaliRate).toBe(25);

    const deferred = deriveCreateDeliveryFormState({
      ...base,
      selectedGrn: grn,
      deliveryBills: [], currentCommodityHamaliRate: 25,
    });
    expect(deferred.outwardRent).toBe(1300);
    expect(deferred.inwardHamaliAlreadySettled).toBe(false);
    expect(deferred.activeHamaliRate).toBe(20);
  });

  it('deducts one-time Monthly Immediate Hamali credit on partial outward', () => {
    const grn = makeGrn({
      rentType: 'Monthly',
      smallBagPrice: 40,
      bigBagPrice: 50,
      rentMonths: 1,
    });
    const partial = deriveCreateDeliveryFormState({
      ...base,
      selectedGrn: grn,
      createDate: '2026-04-15',
      withdrawal: { smallBags: 3, bigBags: 2, availableSmall: 5, availableBig: 5, quantity: 0 },
      deliveryBills: [makeBill()],
    });
    // Gross 1 mo: 3*40 + 2*50 = 220; one-time credit for 5 bags @ ₹25 = 125 -> 95
    expect(partial.outwardRent).toBe(95);
    expect(partial.inwardHamaliAlreadySettled).toBe(true);
  });

  it('skips completed Apr & May cycles settled prior to June repack on Monthly out-of-month outward', () => {
    const grn = makeGrn({
      date: new Date('2026-04-01'),
      rentType: 'Monthly',
      smallBagPrice: 30,
      bigBagPrice: 30,
      hamaliRate: 10,
      activeHamaliRate: 10,
    });
    const immediateJuneOnly = deriveCreateDeliveryFormState({
      ...base,
      selectedGrn: grn,
      createDate: '2026-06-20',
      hamaliRate: 10,
      monthlyCommodityRates: { small: 30, big: 30 },
      withdrawal: { smallBags: 135, bigBags: 0, availableSmall: 135, availableBig: 0, quantity: 0 },
      deliveryBills: [makeBill({ date: new Date('2026-06-15'), totalBags: 135, smallBags: 135, bigBags: 0, billedHamaliRate: 10, billedHamaliBags: 135, billedHamaliAmount: 1350, rentCharge: 1350 })],
    });
    expect(immediateJuneOnly.outwardRent).toBe(2700);
    expect(immediateJuneOnly.inwardHamaliAlreadySettled).toBe(true);
  });
});
