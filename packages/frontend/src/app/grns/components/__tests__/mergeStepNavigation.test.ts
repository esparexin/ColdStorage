import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { DEFAULT_BAG_CONFIRMATION } from '../bagConfirmation.helper';
import { canNavigateMergeStep } from '../mergeStepValidation.helper';

describe('canNavigateMergeStep', () => {
  const unverifiedTarget = {
    id: 'tgt-1', grnNumber: '1001', date: new Date('2026-04-01'),
    bags: 100, closingBags: 100, bagType: 'S/B', isCompositionVerified: false, rentType: 'Seasonal',
  } as unknown as Grn;
  const unverifiedSource = {
    id: 'src-1', grnNumber: '2001', bags: 50, closingBags: 50, bagType: 'S/B', isCompositionVerified: false,
  } as unknown as Grn;

  it('blocks jumping directly to Step 3 or 4 when Step 2 bag confirmations are incomplete', () => {
    const base = {
      targetGrnId: 'tgt-1', isTargetLoanHold: false, targetGrn: unverifiedTarget,
      targetCurrentRemaining: 100, selectedSourceIds: ['src-1'], selectedSources: [unverifiedSource],
      sourceConfirmations: {}, targetConfirmation: DEFAULT_BAG_CONFIRMATION, movementDate: '2026-08-01',
    };
    expect(canNavigateMergeStep({ ...base, targetStep: 1 })).toBe(true);
    expect(canNavigateMergeStep({ ...base, targetStep: 2 })).toBe(true);
    expect(canNavigateMergeStep({ ...base, targetStep: 3 })).toBe(false);
    expect(canNavigateMergeStep({ ...base, targetStep: 4 })).toBe(false);

    const confirmed = {
      ...base,
      sourceConfirmations: { 'src-1': { ...DEFAULT_BAG_CONFIRMATION, category: 'S/B' as const, smallBags: 25, bigBags: 25 } },
      targetConfirmation: { ...DEFAULT_BAG_CONFIRMATION, category: 'S/B' as const, smallBags: 60, bigBags: 40 },
    };
    expect(canNavigateMergeStep({ ...confirmed, targetStep: 3 })).toBe(true);
    expect(canNavigateMergeStep({ ...confirmed, targetStep: 4 })).toBe(true);
  });
});
