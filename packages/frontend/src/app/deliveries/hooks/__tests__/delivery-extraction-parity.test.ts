import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import type { GrnWithdrawal } from '../../types';
import {
  getFilteredDeliveryEmptyMessage,
  resolveDeliveryTabSlug,
} from '../deliveryTabPersistence.helper';
import {
  deriveSelectedGrnMeta,
  getEligibleGrnActionMeta,
} from '../eligibleGrn.helper';
import {
  applyClampedSideInput,
  applyClampedTotalInput,
  deriveBagCompositionState,
} from '../../components/deliveryBagComposition.helper';
import { buildOutwardBreakdownState } from '../../components/outwardRentBreakdownRows.helper';
import {
  buildDeliverySubmitInputs,
  deriveCreateDeliveryFormState,
  runDeliveryFormValidation,
} from '../deliveryFormDerived.helper';

const makeGrn = (overrides: Partial<Grn> = {}): Grn => ({
  id: 'grn-1',
  facilityId: 'fac-1',
  grnNumber: '0001',
  date: new Date('2026-04-01T00:00:00Z'),
  customerId: 'cust-1',
  customerName: 'Test Customer',
  commodityId: 'com-1',
  commodityName: 'Potato',
  chamber: 'C1',
  bagType: 'S/B',
  smallBags: 0,
  bigBags: 0,
  bags: 50,
  closingBags: 50,
  rentType: 'Seasonal',
  rentAmount: 0,
  status: 'OPEN',
  createdBy: 'u-1',
  createdAt: new Date('2026-04-01T00:00:00Z'),
  updatedAt: new Date('2026-04-01T00:00:00Z'),
  ...overrides,
} as Grn);

describe('deliveries extracted helpers characterization parity', () => {
  it('resolves tab URL slugs and filtered empty messages consistently', () => {
    expect(resolveDeliveryTabSlug('CLOSED')).toBe('closed');
    expect(resolveDeliveryTabSlug('DUE')).toBe('due');
    expect(resolveDeliveryTabSlug('')).toBe('all');
    expect(resolveDeliveryTabSlug('ACTIVE')).toBe('active');

    expect(getFilteredDeliveryEmptyMessage('0099', 'ACTIVE')).toContain('"0099"');
    expect(getFilteredDeliveryEmptyMessage('', 'CLOSED')).toContain('closed delivery challans');
    expect(getFilteredDeliveryEmptyMessage('', 'DUE')).toContain('due payments');
    expect(getFilteredDeliveryEmptyMessage('', 'ACTIVE')).toContain('active delivery challans');
    expect(getFilteredDeliveryEmptyMessage('', '')).toBe('No delivery challans found.');
  });

  it('derives eligible GRN action states and selected GRN card metadata', () => {
    const loanGrn = makeGrn({ loanStatus: 'TAKEN', grnNumber: '0010' });
    expect(getEligibleGrnActionMeta(loanGrn)).toMatchObject({
      isLoanHold: true,
      isDisabled: true,
      label: 'Loan Hold',
    });

    const emptyGrn = makeGrn({ closingBags: 0, bags: 0, grnNumber: '0011' });
    expect(getEligibleGrnActionMeta(emptyGrn)).toMatchObject({
      isLoanHold: false,
      isDisabled: true,
      label: 'Exhausted',
    });

    const openGrn = makeGrn({
      isCompositionVerified: true,
      bagType: 'S+B',
      smallBags: 20,
      bigBags: 30,
      remarks: '[MERGE RECEIVED on 2026-05-01: from GRN 0002, GRN 0003]',
    });
    const meta = deriveSelectedGrnMeta({
      grn: openGrn,
      hasTypeHandlers: true,
      bagCategory: 'Hybrid',
    });
    expect(meta.hasTypeSelection).toBe(false);
    expect(meta.isHybrid).toBe(false);
    expect(meta.mergedFrom).toBe('0002, 0003');
    expect(meta.mergedDate).toBe('2026-05-01');
  });

  it('derives bag composition limits and clamps user inputs for combined vs segregated pools', () => {
    const state = deriveBagCompositionState({
      summary: { availableSmallBags: 30, availableBigBags: 20 } as never,
      bagType: 'S+B',
      rentType: 'Monthly',
      inwardDate: '2026-03-05',
      deliveryDate: '2026-05-05',
      seasonalRates: { small: 110, big: 140 },
      monthlyRates: { small: 20, big: 30 },
      withdrawal: { availableSmall: 30, availableBig: 20, smallBags: 10, bigBags: 5, quantity: '' },
    });
    expect(state.availableTotal).toBe(50);
    expect(state.isCombinedPool).toBe(false);
    expect(state.remainingStock).toBe(35);
    expect(state.maxAllowedSmall).toBe(30);
    expect(state.maxAllowedBig).toBe(20);

    let sideResult: number | '' = '';
    applyClampedSideInput('45', 5, 50, 30, (v) => { sideResult = v; });
    expect(sideResult).toBe(30);

    let totalResult: number | '' = '';
    applyClampedTotalInput('999', 50, (v) => { totalResult = v; });
    expect(totalResult).toBe(50);
  });

  it('computes outward breakdown rows across Seasonal SSOT and Seasonal_3M Hybrid cycles', () => {
    const seasonal = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2026-03-15',
      deliveryDate: '2026-06-15',
      smallBags: 10,
      bigBags: 5,
      bagType: 'S+B',
      seasonalRates: { small: 100, big: 120 },
      monthlyRates: { small: 20, big: 25 },
      totalRent: 1600,
    });
    expect(seasonal.storageRent).toBe(1600);
    expect(seasonal.rows[0].amount).toBe(1600);

    const monthlyHybrid = buildOutwardBreakdownState({
      rentType: 'Monthly',
      inwardDate: '2026-03-01',
      deliveryDate: '2026-04-15',
      smallBags: 10,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      monthlyBagPrice: 20,
      seasonalRates: { small: 0, big: 0 },
      monthlyRates: { small: 20, big: 20 },
      rentMonths: 2,
      totalRent: 400,
    });
    expect(monthlyHybrid.rows).toHaveLength(2);
    expect(monthlyHybrid.rows[0]).toMatchObject({
      title: 'Mar 2026',
      periodMeta: '',
      amount: 200,
    });
    expect(monthlyHybrid.rows[0].details).toContain('20');
    expect(monthlyHybrid.rows[1]).toMatchObject({
      title: 'Apr 2026',
      periodMeta: '',
      amount: 200,
    });
  });

  it('derives form validity, validates errors, and builds Hybrid submit payloads consistently', () => {
    const grn = makeGrn({ smallBagPrice: 100, bigBagPrice: 120 });
    const summary = { availableSmallBags: 30, availableBigBags: 20 } as never;
    const withdrawal: GrnWithdrawal = { availableSmall: 30, availableBig: 20, smallBags: '', bigBags: '', quantity: 10 };

    const derived = deriveCreateDeliveryFormState({
      selectedGrn: grn,
      grnSummary: summary,
      createDate: '2026-06-15',
      bagCategory: 'Hybrid',
      manualBagPrice: '',
      seasonalBagPrice: 110,
      monthlyBagPrice: 25,
      withdrawal,
      createVehicleNumber: 'UP32AA1111',
      createGpNumber: 'GP-0010',
      createDriverName: 'Ramesh',
      submitting: false,
      hamaliRate: 0,
      seasonalCommodityRates: { small: 110, big: 130 },
      monthlyCommodityRates: { small: 25, big: 30 },
      excludePeriodKeys: [],
    });

    expect(derived.isHybrid).toBe(true);
    expect(derived.isFormValid).toBe(true);

    const validRes = runDeliveryFormValidation({
      selectedGrn: grn,
      grnSummary: summary,
      withdrawal,
      createGrnId: grn.id,
      createDate: '2026-06-15',
      derived,
      manualBagPrice: '',
      seasonalBagPrice: 110,
      monthlyBagPrice: 25,
      createVehicleNumber: 'UP32AA1111',
      createGpNumber: 'GP-0010',
      createDriverName: 'Ramesh',
    });
    expect(validRes.isValid).toBe(true);

    const submitInputs = buildDeliverySubmitInputs({
      createGrnId: grn.id,
      createDate: '2026-06-15',
      bagCategory: 'Hybrid',
      derived,
      manualBagPrice: '',
      seasonalBagPrice: 110,
      monthlyBagPrice: 25,
      createVehicleNumber: 'UP32AA1111',
      createDriverName: 'Ramesh',
      createWeight: '',
      createGpNumber: 'GP-0010',
      createRemarks: '',
      idempotencyKey: 'del-key-1',
    });
    expect(submitInputs).toMatchObject({
      bagType: 'Hybrid',
      quantity: 10,
      smallBags: 0,
      bigBags: 0,
      seasonalBagPrice: 110,
    });
  });
});
