import { describe, expect, it } from 'vitest';
import type { Grn, GrnInventorySummary } from '@cold-storage/contracts';
import { deriveBagCompositionState, deriveStandardSbRateLabels } from '../deliveryBagComposition.helper';
import { deriveCreateDeliveryFormState, runDeliveryFormValidation } from '../../hooks/deliveryFormDerived.helper';

const baseSummary: GrnInventorySummary = {
  facilityId: 'fac-1',
  grnId: 'grn-0001',
  grnNumber: '0001',
  chamber: '2',
  totalBags: 2,
  availableSmallBags: 2,
  availableBigBags: 0,
};

const baseGrn: Grn = {
  id: 'grn-0001',
  facilityId: 'fac-1',
  grnNumber: '0001',
  inwardReceiptNumber: 'RCPT-23-24-0001',
  date: new Date('2024-01-02'),
  customerId: 'cust-1',
  customerName: 'Balaji',
  commodityId: 'cmd-mirchi',
  commodityName: 'Mirchi',
  chamber: '2',
  bags: 2,
  bagType: 'S/B',
  smallBags: 0,
  bigBags: 0,
  isCompositionVerified: false,
  rentType: 'Seasonal',
  rentAmount: 0,
  hamaliRate: 25,
  hamaliAmount: 50,
  status: 'OPEN',
  isBondForLoan: false,
  bondNumber: null,
  loanStatus: 'NONE',
  createdBy: 'admin',
};

describe('Outward unclassified combined-pool semantics & UI labels', () => {
  it('omits ledger placeholder Avail counts for unclassified S/B stock and permits S/B combined or Hybrid withdrawal', () => {
    const state = deriveBagCompositionState({
      summary: baseSummary,
      bagType: 'S/B',
      isCompositionVerified: false,
      rentType: 'Seasonal',
      inwardDate: baseGrn.date,
      deliveryDate: '2026-12-05',
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      withdrawal: { availableSmall: 2, availableBig: 2, smallBags: 1, bigBags: 1, quantity: '' },
    });
    expect(state.isCombinedPool).toBe(true);
    expect(state.maxAllowedSmall).toBe(1);
    expect(state.maxAllowedBig).toBe(1);

    const labels = deriveStandardSbRateLabels({
      rentType: 'Seasonal',
      rates: { small: 135, big: 225 },
      summary: baseSummary,
      isCombinedPool: state.isCombinedPool,
    });
    expect(labels.smallRateLabel).toBe('Rate: ₹135/bag');
    expect(labels.bigRateLabel).toBe('Rate: ₹225/bag');
    expect(labels.smallRateLabel).not.toContain('Avail');
    expect(labels.bigRateLabel).not.toContain('Avail');

    const derivedOk = deriveCreateDeliveryFormState({
      selectedGrn: baseGrn,
      grnSummary: baseSummary,
      createDate: '2026-12-05',
      bagCategory: 'S/B',
      manualBagPrice: '',
      seasonalBagPrice: '',
      monthlyBagPrice: '',
      withdrawal: { availableSmall: 2, availableBig: 2, smallBags: 1, bigBags: 1, quantity: '' },
      createVehicleNumber: 'AP09AB1234',
      createGpNumber: 'GP-0001',
      createDriverName: 'Ramesh',
      submitting: false,
      hamaliRate: 25,
      seasonalCommodityRates: { small: 135, big: 225 },
      monthlyCommodityRates: { small: 40, big: 60 },
      excludePeriodKeys: [],
    });
    expect(derivedOk.isFormValid).toBe(true);

    const overTotal = runDeliveryFormValidation({
      selectedGrn: baseGrn,
      grnSummary: baseSummary,
      withdrawal: { availableSmall: 2, availableBig: 2, smallBags: 2, bigBags: 1, quantity: '' },
      createGrnId: baseGrn.id,
      createDate: '2026-12-05',
      derived: { ...derivedOk, smallBags: 2, bigBags: 1, totalWithdrawingBags: 3 },
      manualBagPrice: '',
      seasonalBagPrice: '',
      monthlyBagPrice: '',
      createVehicleNumber: 'AP09AB1234',
      createGpNumber: 'GP-0001',
      createDriverName: 'Ramesh',
    });
    expect(overTotal.isValid).toBe(false);
    expect(overTotal.errors.bags).toContain('only 2 available');
  });

  it('displays true per-side Avail counts and disables/rejects zero-balance Big side once composition is verified', () => {
    const verifiedGrn: Grn = { ...baseGrn, smallBags: 2, bigBags: 0, isCompositionVerified: true };
    const state = deriveBagCompositionState({
      summary: baseSummary,
      bagType: 'S/B',
      isCompositionVerified: true,
      rentType: 'Seasonal',
      withdrawal: { availableSmall: 2, availableBig: 0, smallBags: 1, bigBags: 0, quantity: '' },
    });
    expect(state.isCombinedPool).toBe(false);
    expect(state.maxAllowedBig).toBe(0);

    const labels = deriveStandardSbRateLabels({
      rentType: 'Seasonal',
      rates: { small: 135, big: 225 },
      summary: baseSummary,
      isCombinedPool: state.isCombinedPool,
    });
    expect(labels.smallRateLabel).toBe('Rate: ₹135/bag (Avail: 2)');
    expect(labels.bigRateLabel).toBe('Rate: ₹225/bag (Avail: 0)');

    const derived = deriveCreateDeliveryFormState({
      selectedGrn: verifiedGrn,
      grnSummary: baseSummary,
      createDate: '2026-12-05',
      bagCategory: 'S/B',
      manualBagPrice: '',
      seasonalBagPrice: '',
      monthlyBagPrice: '',
      withdrawal: { availableSmall: 2, availableBig: 0, smallBags: 1, bigBags: 1, quantity: '' },
      createVehicleNumber: 'AP09AB1234',
      createGpNumber: 'GP-0001',
      createDriverName: 'Ramesh',
      submitting: false,
      hamaliRate: 25,
      seasonalCommodityRates: { small: 135, big: 225 },
      monthlyCommodityRates: { small: 40, big: 60 },
      excludePeriodKeys: [],
    });
    expect(derived.isFormValid).toBe(false);
  });
});
