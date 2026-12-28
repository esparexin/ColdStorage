import { describe, expect, it } from 'vitest';
import type { Grn, GrnInventorySummary } from '@cold-storage/contracts';
import { deriveBagCompositionState, deriveStandardSbRateLabels } from '../deliveryBagComposition.helper';
import { deriveCreateDeliveryFormState, runDeliveryFormValidation } from '../../hooks/deliveryFormDerived.helper';
import { deriveSelectedGrnMeta } from '../../hooks/eligibleGrn.helper';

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

  it('derives full available stock for 4-bucket Unclassified and Hybrid ledger summaries without inflating S/B sides', () => {
    const unclassifiedSummary: GrnInventorySummary = {
      ...baseSummary, grnNumber: '4000', totalBags: 10,
      availableSmallBags: 0, availableBigBags: 0, availableHybridBags: 0, availableUnclassifiedBags: 10,
    };
    const metaU = deriveSelectedGrnMeta({ grn: { ...baseGrn, bags: 10, grnNumber: '4000' }, summary: unclassifiedSummary, hasTypeHandlers: true });
    expect(metaU.availableBags).toBe(10);

    const stateU = deriveBagCompositionState({
      summary: unclassifiedSummary, bagType: 'S/B', isCompositionVerified: false, rentType: 'Seasonal',
      withdrawal: { availableSmall: 0, availableBig: 0, smallBags: 4, bigBags: 6, quantity: '' },
    });
    expect(stateU.availableTotal).toBe(10);
    expect(stateU.remainingStock).toBe(0);

    const derivedU = deriveCreateDeliveryFormState({
      selectedGrn: { ...baseGrn, bags: 10 }, grnSummary: unclassifiedSummary, createDate: '2026-12-05', bagCategory: 'S/B',
      manualBagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '',
      withdrawal: { availableSmall: 0, availableBig: 0, smallBags: 4, bigBags: 6, quantity: '' },
      createVehicleNumber: 'AP09AB1234', createGpNumber: 'GP-4000', createDriverName: 'Ramesh', submitting: false,
      hamaliRate: 25, seasonalCommodityRates: { small: 135, big: 225 }, monthlyCommodityRates: { small: 40, big: 60 }, excludePeriodKeys: [],
    });
    expect(derivedU.isFormValid).toBe(true);
    expect(runDeliveryFormValidation({
      selectedGrn: { ...baseGrn, bags: 10 }, grnSummary: unclassifiedSummary,
      withdrawal: { availableSmall: 0, availableBig: 0, smallBags: 4, bigBags: 6, quantity: '' },
      createGrnId: baseGrn.id, createDate: '2026-12-05', derived: derivedU,
      manualBagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '',
      createVehicleNumber: 'AP09AB1234', createGpNumber: 'GP-4000', createDriverName: 'Ramesh',
    }).isValid).toBe(true);

    const hybridSummary: GrnInventorySummary = {
      ...baseSummary, grnNumber: '4001', totalBags: 12,
      availableSmallBags: 0, availableBigBags: 0, availableHybridBags: 12, availableUnclassifiedBags: 0,
    };
    const metaH = deriveSelectedGrnMeta({ grn: { ...baseGrn, bags: 12, bagType: 'Hybrid', isCompositionVerified: true }, summary: hybridSummary, hasTypeHandlers: false });
    expect(metaH.availableBags).toBe(12);
    expect(deriveBagCompositionState({
      summary: hybridSummary, bagType: 'Hybrid', isCompositionVerified: true, rentType: 'Seasonal',
      withdrawal: { availableSmall: 0, availableBig: 0, smallBags: '', bigBags: '', quantity: 12 },
    }).availableTotal).toBe(12);

    const dualSummary: GrnInventorySummary = {
      ...baseSummary, grnNumber: '4002', totalBags: 15,
      availableSmallBags: 3, availableBigBags: 2, availableHybridBags: 0, availableUnclassifiedBags: 10,
    };
    expect(deriveSelectedGrnMeta({ grn: { ...baseGrn, bags: 15 }, summary: dualSummary, hasTypeHandlers: true }).availableBags).toBe(15);
  });
});
