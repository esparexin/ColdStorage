import { describe, expect, it } from 'vitest';
import {
  calculateRepackHamaliSummary,
  evaluateMergeBagFamilyCompatibility,
  formatRepackStockLabel,
  MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE,
  REPACK_DECISION_COPY,
  resolveMergeParticipantBagFamily,
  resolveRepackedBagCount,
  transferOwnershipInputSchema,
  validateRepackingInputs,
} from '../index.js';

describe('Repacking SSOT Contracts', () => {
  it('resolves repacked bag counts uniformly for S/B and Hybrid', () => {
    expect(resolveRepackedBagCount({ bagType: 'S/B', smallBags: 30, bigBags: 20 })).toBe(50);
    expect(resolveRepackedBagCount({ bagType: 'Hybrid', quantity: 45 })).toBe(45);
    expect(resolveRepackedBagCount({ bagType: 'S/B', smallBags: '', bigBags: '', fallbackBags: 10 })).toBe(10);
  });

  it('calculates repacking hamali only when Generate Hamali Charge is active', () => {
    expect(REPACK_DECISION_COPY.generateLabel).toBe('Generate Hamali Charge');
    expect(REPACK_DECISION_COPY.deferLabel).toBe('Do Not Generate Now');

    const generated = calculateRepackHamaliSummary({
      isRepackSelected: true,
      bagType: 'S/B',
      smallBags: 40,
      bigBags: 15,
      hamaliRate: 25,
    });
    expect(generated).toEqual({
      isRepackSelected: true,
      decision: 'GENERATE',
      bagType: 'S/B',
      totalBags: 55,
      hamaliRate: 25,
      hamaliCharge: 1375,
    });

    const deferred = calculateRepackHamaliSummary({
      isRepackSelected: false,
      bagType: 'S/B',
      smallBags: 40,
      bigBags: 15,
      hamaliRate: 25,
    });
    expect(deferred.hamaliCharge).toBe(0);
    expect(deferred.totalBags).toBe(0);
    expect(deferred.decision).toBe('DEFER');
  });

  it('validates repacking inputs uniformly across S/B, Hybrid, and destination chamber', () => {
    expect(
      validateRepackingInputs({
        isRepackSelected: true,
        bagType: 'S/B',
        smallBags: 0,
        bigBags: 0,
        destinationChamber: 'CH-01',
        requireChamberWhenRepacking: true,
      }),
    ).toContain('greater than zero');

    expect(
      validateRepackingInputs({
        isRepackSelected: true,
        bagType: 'Hybrid',
        quantity: 25,
        destinationChamber: 'CH-01',
        requireChamberWhenRepacking: true,
      }),
    ).toContain('per-bag rate');

    expect(
      validateRepackingInputs({
        isRepackSelected: true,
        bagType: 'Hybrid',
        quantity: 25,
        seasonalBagPrice: 200,
        destinationChamber: 'CH-01',
        requireChamberWhenRepacking: true,
      }),
    ).toBeNull();
  });

  it('formats stock label cleanly for repacked and deferred decisions', () => {
    expect(
      formatRepackStockLabel({
        isRepackSelected: true,
        bagType: 'S/B',
        smallBags: 12,
        bigBags: 8,
        nonRepackBags: 20,
      }),
    ).toBe('20 Bags (12 Small, 8 Big), S/B');

    expect(
      formatRepackStockLabel({
        isRepackSelected: false,
        bagType: 'S/B',
        nonRepackBags: 20,
      }),
    ).toBe('20 Bags');
  });

  it('validates idempotencyKey and repack pricing fields on transferOwnershipInputSchema', () => {
    const parsed = transferOwnershipInputSchema.parse({
      grnId: 'grn-1',
      newCustomerId: 'cust-2',
      remarks: 'Transfer with repacking bill',
      isRepackSelected: true,
      resultingBagType: 'Hybrid',
      repackedQuantity: 40,
      repackSeasonalBagPrice: 210,
      idempotencyKey: 'trf-idem-123',
    });
    expect(parsed.isRepackSelected).toBe(true);
    expect(parsed.repackSeasonalBagPrice).toBe(210);
    expect(parsed.idempotencyKey).toBe('trf-idem-123');
  });

  it('enforces Hybrid vs S/B bag-type family compatibility during Merge without Repacking', () => {
    expect(resolveMergeParticipantBagFamily({ storedBagType: 'Hybrid' })).toBe('Hybrid');
    expect(resolveMergeParticipantBagFamily({ storedBagType: 'S+B' })).toBe('S/B');
    expect(resolveMergeParticipantBagFamily({ storedBagType: 'S/B', confirmedCategory: 'Mixed' })).toBe('Hybrid');
    expect(resolveMergeParticipantBagFamily({ storedBagType: 'S/B', confirmedSmallBags: 10, confirmedBigBags: 0 })).toBe('S/B');

    expect(
      evaluateMergeBagFamilyCompatibility({
        target: { storedBagType: 'S' },
        sources: [{ storedBagType: 'B' }, { storedBagType: 'S+B' }, { storedBagType: 'S/B' }],
        isRepackSelected: false,
      }),
    ).toMatchObject({ compatible: true, hasMixedFamilies: false, errorMessage: null });

    expect(
      evaluateMergeBagFamilyCompatibility({
        target: { storedBagType: 'Hybrid' },
        sources: [{ storedBagType: 'Hybrid' }],
        isRepackSelected: false,
      }),
    ).toMatchObject({ compatible: true, hasMixedFamilies: false, errorMessage: null });

    for (const sbType of ['S', 'B', 'S+B', 'S/B'] as const) {
      expect(
        evaluateMergeBagFamilyCompatibility({
          target: { storedBagType: 'Hybrid' },
          sources: [{ storedBagType: sbType }],
          isRepackSelected: false,
        }),
      ).toMatchObject({ compatible: false, hasMixedFamilies: true, errorMessage: MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE });

      expect(
        evaluateMergeBagFamilyCompatibility({
          target: { storedBagType: sbType },
          sources: [{ storedBagType: 'Hybrid' }],
          isRepackSelected: false,
        }),
      ).toMatchObject({ compatible: false, hasMixedFamilies: true, errorMessage: MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE });
    }

    expect(
      evaluateMergeBagFamilyCompatibility({
        target: { storedBagType: 'S/B', confirmedCategory: 'Hybrid' },
        sources: [{ storedBagType: 'S+B' }],
        isRepackSelected: false,
      }).compatible,
    ).toBe(false);

    expect(
      evaluateMergeBagFamilyCompatibility({
        target: { storedBagType: 'Hybrid' },
        sources: [{ storedBagType: 'S+B' }],
        isRepackSelected: true,
      }),
    ).toMatchObject({ compatible: true, hasMixedFamilies: true, errorMessage: null });
  });
});
