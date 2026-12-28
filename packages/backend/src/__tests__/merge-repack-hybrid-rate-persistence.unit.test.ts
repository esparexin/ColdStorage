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
    repackSeasonalBagPrice: 120,
    repackMonthlyBagPrice: 35,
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
  it('persists Seasonal (smallBagPrice) & Monthly (bigBagPrice) rates on Seasonal Merge+Repack instead of clearing to null', () => {
    const { targetUpdateFields } = buildMergeTargetUpdates(baseParams());
    expect(targetUpdateFields.bagPrice).toBe(120);
    expect(targetUpdateFields.smallBagPrice).toBe(120);
    expect(targetUpdateFields.bigBagPrice).toBe(35);
  });

  it('prefers Monthly rate for bagPrice while keeping both Seasonal & Monthly Hybrid rates on Monthly Merge+Repack', () => {
    const { targetUpdateFields } = buildMergeTargetUpdates(
      baseParams({
        effectiveTargetRentType: 'Monthly',
        targetGrn: { bagType: 'S/B', rentType: 'Monthly' },
      }),
    );
    expect(targetUpdateFields.bagPrice).toBe(35);
    expect(targetUpdateFields.smallBagPrice).toBe(120);
    expect(targetUpdateFields.bigBagPrice).toBe(35);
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
    expect(targetUpdateFields.smallBagPrice).toBe(120);
    expect(targetUpdateFields.bigBagPrice).toBe(120);
  });

  it('persists confirmed Hybrid rates when Merge without Repacking confirms Target as Hybrid', () => {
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
    expect(targetUpdateFields.bagPrice).toBe(120);
    expect(targetUpdateFields.smallBagPrice).toBe(120);
    expect(targetUpdateFields.bigBagPrice).toBe(35);
  });

  it('preserves existing Target running rates during Merge Without Repacking and updates on Hybrid+Repack without null writes', () => {
    const { targetUpdateFields: preservedHybrid } = buildMergeTargetUpdates(
      baseParams({
        targetGrn: { bagType: 'Hybrid', bagPrice: 110, smallBagPrice: 110, bigBagPrice: 110, rentType: 'Seasonal' },
        input: {
          targetGrnId: 'grn-tgt',
          sourceGrnIds: ['grn-src'],
          movementDate: new Date('2026-12-06'),
          additionalRentAmount: 0,
          isRepackSelected: false,
          targetBagType: 'Hybrid',
          targetBagPrice: 999,
          remarks: 'Merge without repacking keeps target Hybrid rate',
        },
      }),
    );
    expect(preservedHybrid.bagPrice).toBeUndefined();
    expect(preservedHybrid.smallBagPrice).toBeUndefined();
    expect(preservedHybrid.bigBagPrice).toBeUndefined();

    const { targetUpdateFields: preservedSb } = buildMergeTargetUpdates(
      baseParams({
        resultingBagType: 'S/B',
        repackFallbackRates: { smallRate: 999, bigRate: 999 },
        targetGrn: { bagType: 'S/B', smallBagPrice: 100, bigBagPrice: 150, rentType: 'Seasonal' },
        input: {
          targetGrnId: 'grn-tgt',
          sourceGrnIds: ['grn-src'],
          movementDate: new Date('2026-12-06'),
          additionalRentAmount: 0,
          isRepackSelected: false,
          remarks: 'Merge without repacking keeps target S/B rates',
        },
      }),
    );
    expect(preservedSb.smallBagPrice).toBeUndefined();
    expect(preservedSb.bigBagPrice).toBeUndefined();

    const { targetUpdateFields: repackedHybrid } = buildMergeTargetUpdates(
      baseParams({
        targetGrn: { bagType: 'Hybrid', bagPrice: 110, smallBagPrice: 110, bigBagPrice: 110, rentType: 'Seasonal' },
        input: {
          targetGrnId: 'grn-tgt',
          sourceGrnIds: ['grn-src'],
          movementDate: new Date('2026-12-06'),
          additionalRentAmount: 0,
          isRepackSelected: true,
          repackedBagCount: 135,
          repackBagPrice: 130,
          remarks: 'Repacking existing Hybrid target updates agreed rate cleanly',
        },
      }),
    );
    expect(repackedHybrid.bagPrice).toBe(130);
    expect(repackedHybrid.smallBagPrice).toBe(130);
    expect(repackedHybrid.bigBagPrice).toBe(130);
  });
});
