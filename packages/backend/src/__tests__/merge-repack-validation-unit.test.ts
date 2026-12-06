import { describe, expect, it } from 'vitest';
import { validateMergeRepackedCounts } from '../modules/internal-movement/handlers/merge-grn-validation.helper.js';

describe('validateMergeRepackedCounts (Unit)', () => {
  const targetGrn = {
    bagType: 'S/B' as const,
    bags: 30,
    smallBags: 2,
    bigBags: 28,
    date: new Date('2026-04-01'),
    grnNumber: '0007',
    isCompositionVerified: true,
  };

  const sourceGrn = {
    id: 'grn-source-0011',
    grnNumber: '0011',
    inwardReceiptNumber: 'RCPT-0011',
    customerName: 'B SEENAIAH',
    chamber: 'CH-01',
    date: new Date('2026-04-01'),
    bags: 96,
    bagType: 'S/B' as const,
    smallBags: 48,
    bigBags: 48,
    commodityId: 'cmd-1',
    rentType: 'Seasonal' as const,
    rentAmount: 2000,
    status: 'OPEN' as const,
    loanStatus: 'NONE' as const,
  };

  it('reconciles repacking 96 source bags into 140 bags (70 Small + 70 Big)', () => {
    const result = validateMergeRepackedCounts({
      targetGrn,
      sourceGrns: [sourceGrn],
      totalMovedBags: 96,
      movementDate: new Date('2026-04-05'),
      isRepackSelected: true,
      repackedSmallBags: 70,
      repackedBigBags: 70,
    });

    expect(result.actualMovedBags).toBe(140);
    expect(result.smallMoved).toBe(70);
    expect(result.bigMoved).toBe(70);
    // Final repacked counts are authoritative; variance is zero.
    expect(result.repackVariance).toBe(0);
    expect(result.explicitConfirmation).toBe(true);
  });

  it('reconciles repacking with reduction/waste into 25 bags (15 Small + 10 Big)', () => {
    const result = validateMergeRepackedCounts({
      targetGrn: {
        ...targetGrn,
        bags: 8,
        smallBags: 4,
        bigBags: 4,
      },
      sourceGrns: [{
        ...sourceGrn,
        bags: 30,
      }],
      totalMovedBags: 30,
      movementDate: new Date('2026-04-05'),
      isRepackSelected: true,
      repackedSmallBags: 15,
      repackedBigBags: 10,
    });

    expect(result.actualMovedBags).toBe(25);
    expect(result.smallMoved).toBe(15);
    expect(result.bigMoved).toBe(10);
    // Final repacked counts are authoritative; variance is zero.
    expect(result.repackVariance).toBe(0);
    expect(result.explicitConfirmation).toBe(true);
  });

  it('reconciles repacking source bags into Hybrid bag category with confirmed quantity', () => {
    const result = validateMergeRepackedCounts({
      targetGrn,
      sourceGrns: [sourceGrn],
      totalMovedBags: 96,
      movementDate: new Date('2026-04-05'),
      isRepackSelected: true,
      sourceBagCategory: 'Hybrid',
      sourceQuantity: 50,
      sourceBagPrice: 25,
      repackedBagCount: 50,
    });
    expect(result.actualMovedBags).toBe(50);
    expect(result.explicitConfirmation).toBe(true);
  });

  it('enforces composition confirmation even for current-year live subscription target GRN', () => {
    const unverifiedLiveTarget = {
      ...targetGrn,
      bags: 96,
      smallBags: 0,
      bigBags: 0,
      date: new Date('2026-04-01'),
      isCompositionVerified: false,
      rentType: 'Seasonal',
    };
    const verifiedSource = {
      ...sourceGrn,
      date: new Date('2026-04-01'),
      isCompositionVerified: true,
    };
    expect(() =>
      validateMergeRepackedCounts({
        targetGrn: unverifiedLiveTarget,
        sourceGrns: [verifiedSource],
        totalMovedBags: 96,
        movementDate: new Date('2026-06-01'),
        isRepackSelected: false,
      }),
    ).toThrow('Confirmed small and big bag counts are required when merging lots with unverified composition');

    const confirmed = validateMergeRepackedCounts({
      targetGrn: unverifiedLiveTarget,
      sourceGrns: [verifiedSource],
      totalMovedBags: 96,
      movementDate: new Date('2026-06-01'),
      isRepackSelected: false,
      targetConfirmation: { smallBags: 60, bigBags: 36, currentBags: 96 },
    });
    expect(confirmed.actualMovedBags).toBe(96);
    expect(confirmed.explicitConfirmation).toBe(true);
  });

  it('enforces composition check when target GRN belongs to historical season', () => {
    const historicalTarget = {
      ...targetGrn,
      date: new Date('2024-04-01'),
      isCompositionVerified: false,
      rentType: 'Seasonal',
    };
    const verifiedSource = {
      ...sourceGrn,
      date: new Date('2024-04-01'),
      isCompositionVerified: true,
    };
    expect(() =>
      validateMergeRepackedCounts({
        targetGrn: historicalTarget,
        sourceGrns: [verifiedSource],
        totalMovedBags: 96,
        movementDate: new Date('2026-06-01'),
        isRepackSelected: false,
      }),
    ).toThrow('Confirmed small and big bag counts are required when merging lots with unverified composition');
  });

  it('rejects merge dates predating target receipt and future-season sources via extracted guard', () => {
    expect(() =>
      validateMergeRepackedCounts({
        targetGrn: { ...targetGrn, date: new Date('2026-05-10'), isCompositionVerified: true },
        sourceGrns: [{ ...sourceGrn, date: new Date('2026-04-10'), isCompositionVerified: true }],
        totalMovedBags: 96,
        movementDate: new Date('2026-05-01'),
      }),
    ).toThrow('Merge date cannot predate target GRN');

    expect(() =>
      validateMergeRepackedCounts({
        targetGrn: { ...targetGrn, date: new Date('2024-05-10'), isCompositionVerified: true },
        sourceGrns: [{ ...sourceGrn, date: new Date('2026-04-10'), isCompositionVerified: true }],
        totalMovedBags: 96,
        movementDate: new Date('2026-06-01'),
      }),
    ).toThrow('Season incompatibility: cannot merge future Season');
  });

  it('blocks mixing Hybrid and S/B lots during merge without repacking, while allowing homogeneous or consolidated repack', () => {
    const hybridTarget = { ...targetGrn, bagType: 'Hybrid' as const, smallBags: 0, bigBags: 0 };
    const verifiedSbSource = { ...sourceGrn, isCompositionVerified: true };

    expect(() =>
      validateMergeRepackedCounts({
        targetGrn: hybridTarget,
        sourceGrns: [verifiedSbSource],
        totalMovedBags: 96,
        movementDate: new Date('2026-04-05'),
        isRepackSelected: false,
      }),
    ).toThrow('Cannot merge Hybrid and S/B lots without repacking');

    expect(() =>
      validateMergeRepackedCounts({
        targetGrn,
        sourceGrns: [{ ...verifiedSbSource, bagType: 'Hybrid' as const, smallBags: 0, bigBags: 0 }],
        totalMovedBags: 96,
        movementDate: new Date('2026-04-05'),
        isRepackSelected: false,
        sourceBagCategory: 'Hybrid',
        sourceQuantity: 96,
        sourceBagPrice: 20,
      }),
    ).toThrow('Cannot merge Hybrid and S/B lots without repacking');

    const withRepack = validateMergeRepackedCounts({
      targetGrn: hybridTarget,
      sourceGrns: [verifiedSbSource],
      totalMovedBags: 96,
      movementDate: new Date('2026-04-05'),
      isRepackSelected: true,
      repackedSmallBags: 70,
      repackedBigBags: 56,
    });
    expect(withRepack.actualMovedBags).toBe(126);

    const sameHybrid = validateMergeRepackedCounts({
      targetGrn: hybridTarget,
      sourceGrns: [{ ...verifiedSbSource, bagType: 'Hybrid' as const, smallBags: 0, bigBags: 0 }],
      totalMovedBags: 96,
      defaultSmallMoved: 96,
      defaultBigMoved: 0,
      movementDate: new Date('2026-04-05'),
      isRepackSelected: false,
      sourceBagCategory: 'Hybrid',
      sourceQuantity: 96,
      sourceBagPrice: 20,
    });
    expect(sameHybrid.actualMovedBags).toBe(96);
  });
});

