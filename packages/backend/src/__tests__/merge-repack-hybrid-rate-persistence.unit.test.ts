import { describe, expect, it } from 'vitest';
import type { MergeGrnInput } from '@cold-storage/contracts';
import { buildMergeTargetUpdates } from '../modules/internal-movement/handlers/merge-grn-remarks.helper.js';

function baseParams(overrides: Partial<Parameters<typeof buildMergeTargetUpdates>[0]> = {}): Parameters<typeof buildMergeTargetUpdates>[0] {
  const input: MergeGrnInput = overrides.input ?? {
    targetGrnId: 'grn-tgt',
    sourceGrnIds: ['grn-src'],
    movementDate: new Date('2026-12-06'),
    additionalRentAmount: 0,
    isRepackSelected: true,
    repackedBagCount: 135,
    repackBagPrice: 120,
    remarks: 'Hybrid repack persistence',
  };
  return {
    destinationChamber: 'CH-01',
    resultingBagType: 'Hybrid',
    newBags: 135,
    newSmall: 0,
    newBig: 0,
    newIsCompositionVerified: true,
    newRentAmount: 14850,
    moveDate: new Date('2026-12-06'),
    actualMovedBags: 135,
    totalMovedBags: 150,
    totalMovedSmall: 70,
    totalMovedBig: 80,
    repackVariance: 0,
    repackHamaliCharge: 1350,
    repackHamaliBags: 135,
    repackHamaliRate: 10,
    effectiveTargetRentType: 'Seasonal',
    finalCarriedRent: 0,
    totalSourcePendingRent: 0,
    sourceSummaries: ['GRN-0001'],
    mergeInvoiceNumber: 'MSH-1',
    targetGrn: { bagType: 'S/B', smallBagPrice: 100, bigBagPrice: 150, rentType: 'Seasonal' },
    ...overrides,
    input,
  };
}

describe('buildMergeTargetUpdates — Hybrid rate persistence parity', () => {
  it('persists one price on Seasonal Merge+Repack', () => {
    const { targetUpdateFields } = buildMergeTargetUpdates(baseParams());
    expect(targetUpdateFields.bagPrice).toBe(120);
    expect(targetUpdateFields.smallBagPrice).toBeNull();
    expect(targetUpdateFields.bigBagPrice).toBeNull();
  });

  it('keeps the same final price on Monthly Merge+Repack', () => {
    const { targetUpdateFields } = buildMergeTargetUpdates(
      baseParams({
        effectiveTargetRentType: 'Monthly',
        targetGrn: { bagType: 'S/B', rentType: 'Monthly' },
      }),
    );
    expect(targetUpdateFields.bagPrice).toBe(120);
    expect(targetUpdateFields.smallBagPrice).toBeNull();
    expect(targetUpdateFields.bigBagPrice).toBeNull();
  });

  it('replaces stale S/B small/big rates cleanly when only flat repackBagPrice is supplied', () => {
    const { targetUpdateFields } = buildMergeTargetUpdates(
      baseParams({
        input: {
          targetGrnId: 'grn-tgt',
          sourceGrnIds: ['grn-src'],
          movementDate: new Date('2026-12-06'),
          additionalRentAmount: 0,
          isRepackSelected: true,
          repackedBagCount: 135,
          repackBagPrice: 120,
          remarks: 'Flat rate Hybrid repack',
        },
      }),
    );
    expect(targetUpdateFields.bagPrice).toBe(120);
    expect(targetUpdateFields.smallBagPrice).toBeNull();
    expect(targetUpdateFields.bigBagPrice).toBeNull();
  });

  it('does not write any price on a nonphysical merge', () => {
    const { targetUpdateFields } = buildMergeTargetUpdates(
      baseParams({
        input: {
          targetGrnId: 'grn-tgt',
          sourceGrnIds: ['grn-src'],
          movementDate: new Date('2026-12-06'),
          additionalRentAmount: 0,
          isRepackSelected: false,
          targetBagType: 'Hybrid',
          targetSeasonalBagPrice: 120,
          targetMonthlyBagPrice: 35,
          remarks: 'Confirm Hybrid without repack',
        },
      }),
    );
    expect(targetUpdateFields.bagPrice).toBeUndefined();
    expect(targetUpdateFields.smallBagPrice).toBeUndefined();
    expect(targetUpdateFields.bigBagPrice).toBeUndefined();
  });
});
