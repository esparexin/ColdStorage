import { describe, expect, it } from 'vitest';
import { buildOutwardBreakdownState } from '../../../deliveries/components/outwardRentBreakdownRows.helper';
import { makeSourceGrn } from './mergeRentAssessment.test-fixtures';
import type { Grn } from '@cold-storage/contracts';
import { DEFAULT_BAG_CONFIRMATION } from '../bagConfirmation.helper';
import {
  buildBagSplitPatch,
  buildBagTypeChangePatch,
  buildHybridPricePatch,
} from '../mergeBagTypeFields.helper';
import { buildInitialStep2Confirmations, deriveTargetStep2Summary } from '../mergeStep2.helper';
import { deriveStep3SourceContext, deriveStep3TargetContext } from '../mergeStep3.helper';

describe('mergeBagTypeFields.helper', () => {
  it('toggles between S/B and Hybrid cleanly without carrying over S/B splits', () => {
    const toHybrid = buildBagTypeChangePatch('Hybrid', 40, DEFAULT_BAG_CONFIRMATION, false);
    expect(toHybrid).toMatchObject({
      category: 'Hybrid',
      quantity: 40,
      smallBags: 40,
      bigBags: 0,
      seasonalBagPrice: '',
    });

    const toHybridPrefilled = buildBagTypeChangePatch('Hybrid', 40, DEFAULT_BAG_CONFIRMATION, false, {
      seasonalBagPrice: 120,
      monthlyBagPrice: 25,
      bagPrice: 120,
    });
    expect(toHybridPrefilled).toMatchObject({
      category: 'Hybrid',
      quantity: 40,
      seasonalBagPrice: 120,
      monthlyBagPrice: 25,
      bagPrice: 120,
    });

    const toSb = buildBagTypeChangePatch('S/B', 40, { ...DEFAULT_BAG_CONFIRMATION, seasonalBagPrice: 90 }, true);
    expect(toSb).toMatchObject({
      category: 'S/B',
      smallBags: '',
      bigBags: '',
      seasonalBagPrice: '',
    });
  });

  it('clamps S/B split inputs and clears hybrid prices', () => {
    const patch = buildBagSplitPatch('small', '35', 40, { ...DEFAULT_BAG_CONFIRMATION, bigBags: 15 });
    expect(patch).toMatchObject({
      category: 'S/B',
      smallBags: 25,
      bigBags: 15,
      seasonalBagPrice: '',
      monthlyBagPrice: '',
      bagPrice: '',
    });

    const cleared = buildBagSplitPatch('big', '', 40, DEFAULT_BAG_CONFIRMATION);
    expect(cleared).toEqual({ bigBags: '', confirmedBigBags: '' });
    expect(buildBagSplitPatch('small', '-5', 40, DEFAULT_BAG_CONFIRMATION)).toBeNull();
  });

  it('parses hybrid rate inputs and syncs bagPrice for seasonal rate', () => {
    expect(buildHybridPricePatch('seasonalBagPrice', '120')).toEqual({ seasonalBagPrice: 120, bagPrice: 120 });
    expect(buildHybridPricePatch('monthlyBagPrice', '25.5')).toEqual({ monthlyBagPrice: 25.5 });
    expect(buildHybridPricePatch('bagPrice', '')).toEqual({ bagPrice: '' });
    expect(buildHybridPricePatch('bagPrice', '-1')).toBeNull();
  });
});

describe('mergeStep2.helper & mergeStep3.helper', () => {
  const targetGrn = {
    id: 't-1',
    grnNumber: '2001',
    date: '2026-04-10',
    bags: 50,
    closingBags: 50,
    bagType: 'S/B',
    rentType: 'Seasonal',
    isCompositionVerified: true,
    smallBags: 30,
    bigBags: 20,
    smallBagPrice: 100,
    bigBagPrice: 150,
    commodityId: 'cmd-1',
    commodityName: 'Chilli',
    chamber: 'A1',
  } as unknown as Grn;

  const sourceGrn = {
    ...targetGrn,
    id: 's-1',
    grnNumber: '1999',
    date: '2025-05-10',
    bags: 20,
    closingBags: 20,
    smallBags: 10,
    bigBags: 10,
  } as unknown as Grn;

  it('derives target step 2 summary and initial confirmations', () => {
    const summary = deriveTargetStep2Summary({
      targetGrn,
      targetCurrentRemaining: 50,
      isTargetHybrid: false,
      movementDate: '2026-06-01',
    });
    expect(summary.isTargetLiveSubscription).toBe(true);
    expect(summary.isTargetConfirmed).toBe(true);
    expect(summary.confirmedClassificationLabel).toBe('Confirmed: S/B (30 Small, 20 Big)');

    const init = buildInitialStep2Confirmations(targetGrn, [sourceGrn], 50, 20);
    expect(init.initialSourceConfirmations['s-1']?.smallBags).toBe(10);
    expect(init.initialTargetConfirmation.bigBags).toBe(20);
    expect(init.derivedFallback.smallBags).toBe(10);
  });

  it('derives step 3 target and source settlement contexts', () => {
    const tCtx = deriveStep3TargetContext({
      targetGrn,
      movementDate: '2026-06-01',
      commodityHamaliRate: 0,
    });
    expect(tCtx.targetSeason).toBe(2026);
    expect(tCtx.targetCalc.totalAmountToPay).toBe(0);

    const sCtx = deriveStep3SourceContext({
      source: sourceGrn,
      targetGrnDate: targetGrn.date,
      movementDate: '2026-06-01',
      commodityHamaliRate: 0,
    });
    expect(sCtx.rentCalc.totalRent).toBeGreaterThan(0);
    expect(sCtx.isSettled).toBe(false);
  });
});

it('shows only net storage periods for Merge #2006 and #2007 using the unchanged Outward renderer', () => {
  const common = {
    commodityHamaliRate: 25, movementDate: '2026-12-12',
    commodities: [{ id: 'mirchi', name: 'Mirchi', isActive: true, isHamaliApplicable: true, rates: [
      { id: 'm', commodityId: 'mirchi', rentType: 'Monthly' as const, smallRate: 40, bigRate: 60, isActive: true },
    ] }],
  };
  const targetGrn = makeSourceGrn({
    commodityId: 'mirchi', grnNumber: '2006', date: new Date('2026-01-03'), rentAmount: 0,
    bags: 2, closingBags: 2, smallBags: 1, bigBags: 1, isCompositionVerified: true,
    smallBagPrice: 135, bigBagPrice: 225, hamaliRate: 25,
  });
  const source = { ...targetGrn, id: 'source', grnNumber: '2007', date: new Date('2025-02-07') };
  const target = deriveStep3TargetContext({ ...common, targetGrn });
  const previous = deriveStep3SourceContext({ ...common, source, targetGrnDate: targetGrn.date });
  for (const [preview, amounts, totalAmount] of [
    [target.preview, [50, 50, 0], 100],
    [previous.preview, [50, 310, 50, 50, 0], 460],
  ] as const) {
    const state = buildOutwardBreakdownState(preview);
    expect(state.rows.map(row => row.amount)).toEqual(amounts);
    expect(state.rows[0].details).toContain('₹15');
    expect(state.rows[0].details).toContain('₹35');
    expect(JSON.stringify(state.rows)).not.toMatch(/hamali|adjustment/i);
    expect(state).toMatchObject({ hamaliAmount: 0, additionalHamaliAmount: 0, totalAmount });
  }
});

it('uses entered Hybrid storage rates once and preserves a zero-rate commodity', () => {
  const source = makeSourceGrn({
    bagType: 'Hybrid', bags: 2, closingBags: 2, date: new Date('2025-03-01'), rentAmount: 0,
  });
  for (const rate of [0, 10]) {
    const { preview } = deriveStep3SourceContext({
      source, targetGrnDate: '2026-03-01', movementDate: '2026-12-12', commodityHamaliRate: rate,
      conf: { ...DEFAULT_BAG_CONFIRMATION, category: 'Hybrid', seasonalBagPrice: 120, monthlyBagPrice: 35 },
    });
    const state = buildOutwardBreakdownState(preview);
    expect(state.rows.map(row => row.amount)).toEqual([2 * (120 - rate), 2 * (35 - rate), 2 * (35 - rate), 0]);
    expect(state.hamaliAmount).toBe(0);
  }
});
