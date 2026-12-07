import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { DEFAULT_BAG_CONFIRMATION } from '../bagConfirmation.helper';
import { deriveMergeWizardMetrics } from '../mergeRepackComposition.helper';
import { validateMergeSubmit } from '../mergeStepValidation.helper';

describe('mergeBagFamilyCompatibility (Frontend)', () => {
  const baseSb = {
    id: 'grn-sb-1',
    facilityId: 'fac-1',
    customerId: 'cust-1',
    commodityId: 'cmd-1',
    grnNumber: '1001',
    date: new Date('2026-03-15'),
    bags: 100,
    closingBags: 100,
    bagType: 'S/B',
    isCompositionVerified: true,
    smallBags: 60,
    bigBags: 40,
  } as unknown as Grn;

  const baseHybrid = {
    ...baseSb,
    id: 'grn-hyb-1',
    grnNumber: '1002',
    bags: 50,
    closingBags: 50,
    bagType: 'Hybrid',
    smallBags: 0,
    bigBags: 0,
  } as unknown as Grn;

  it('flags mixed Hybrid and S/B families from stored or Step-2 confirmed bag types', () => {
    const storedMixed = deriveMergeWizardMetrics({
      targetGrn: baseHybrid,
      selectedSources: [baseSb],
      sourceConfirmations: {},
      repackMode: false,
      repackBagType: 'S/B',
      repackQuantity: '',
      repackSmall: '',
      repackBig: '',
      totalSourceBags: 100,
      targetCurrentRemaining: 50,
    });
    expect(storedMixed.hasMixedBagFamilies).toBe(true);

    const unverifiedTarget = { ...baseSb, isCompositionVerified: false } as unknown as Grn;
    const unverifiedSource = { ...baseSb, id: 'grn-src-2', grnNumber: '1003', isCompositionVerified: false } as unknown as Grn;
    const confirmedMixed = deriveMergeWizardMetrics({
      targetGrn: unverifiedTarget,
      targetConfirmation: { ...DEFAULT_BAG_CONFIRMATION, category: 'S/B', smallBags: 60, bigBags: 40 },
      selectedSources: [unverifiedSource],
      sourceConfirmations: {
        [unverifiedSource.id]: { ...DEFAULT_BAG_CONFIRMATION, category: 'Hybrid', quantity: 100, bagPrice: 20 },
      },
      repackMode: false,
      repackBagType: 'S/B',
      repackQuantity: '',
      repackSmall: '',
      repackBig: '',
      totalSourceBags: 100,
      targetCurrentRemaining: 100,
    });
    expect(confirmedMixed.hasMixedBagFamilies).toBe(true);

    const homogeneousHybrid = deriveMergeWizardMetrics({
      targetGrn: baseHybrid,
      selectedSources: [{ ...baseHybrid, id: 'grn-hyb-2' } as unknown as Grn],
      sourceConfirmations: {},
      repackMode: false,
      repackBagType: 'Hybrid',
      repackQuantity: '',
      repackSmall: '',
      repackBig: '',
      totalSourceBags: 50,
      targetCurrentRemaining: 50,
    });
    expect(homogeneousHybrid.hasMixedBagFamilies).toBe(false);
  });

  it('blocks non-repack submit when Hybrid and S/B lots are mixed, and permits Consolidated Repack', () => {
    const blocked = validateMergeSubmit({
      selectedSourceIds: ['src-1'],
      reason: 'Consolidation reason',
      isTargetLoanHold: false,
      targetGrnNumber: '1001',
      destinationChamber: 'CH-01',
      repackMode: false,
      repackBagType: 'S/B',
      isRepackFilled: false,
      repackSmall: '',
      repackBig: '',
      repackQuantity: '',
      repackBagPrice: '',
      repackSeasonalBagPrice: '',
      repackMonthlyBagPrice: '',
      hasMixedBagFamilies: true,
    });
    expect(blocked).toContain('Cannot merge Hybrid and S/B lots without repacking');

    const allowed = validateMergeSubmit({
      selectedSourceIds: ['src-1'],
      reason: 'Consolidation reason',
      isTargetLoanHold: false,
      targetGrnNumber: '1001',
      destinationChamber: 'CH-01',
      repackMode: true,
      repackBagType: 'S/B',
      isRepackFilled: true,
      repackSmall: 70,
      repackBig: 80,
      repackQuantity: '',
      repackBagPrice: '',
      repackSeasonalBagPrice: '',
      repackMonthlyBagPrice: '',
      hasMixedBagFamilies: true,
    });
    expect(allowed).toBeNull();
  });
});
