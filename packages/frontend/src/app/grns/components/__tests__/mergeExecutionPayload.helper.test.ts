import { describe, expect, it } from 'vitest';
import type { Commodity, Grn } from '@cold-storage/contracts';
import { deriveMergeWizardMetrics } from '../mergeRepackComposition.helper';
import {
  buildMergeExecuteArgs,
  buildTargetMergeExecutionFields,
} from '../mergeExecutionPayload.helper';
import { DEFAULT_BAG_CONFIRMATION } from '../bagConfirmation.helper';

describe('deriveMergeWizardMetrics & target execution helpers', () => {
  const sampleTargetGrn = {
    id: 'grn-target-1',
    facilityId: 'fac-1',
    customerId: 'cust-1',
    commodityId: 'cmd-1',
    grnNumber: '1001',
    bags: 100,
    closingBags: 100,
    bagType: 'S/B',
    isCompositionVerified: true,
    smallBags: 60,
    bigBags: 40,
  } as unknown as Grn;

  const sampleSourceGrn = {
    id: 'grn-source-1',
    facilityId: 'fac-1',
    customerId: 'cust-1',
    commodityId: 'cmd-1',
    grnNumber: '1002',
    bags: 50,
    closingBags: 50,
    bagType: 'S/B',
    isCompositionVerified: true,
    smallBags: 30,
    bigBags: 20,
  } as unknown as Grn;

  it('retains the rate and resulting bag type without computing a repack charge', () => {
    const commodities = [{ id: 'cmd-1', isHamaliApplicable: true, hamaliRate: 15 }] as unknown as Commodity[];
    const res = deriveMergeWizardMetrics({
      targetGrn: sampleTargetGrn,
      selectedSources: [sampleSourceGrn],
      sourceConfirmations: {},
      commodities,
      repackMode: true,
      repackBagType: 'S/B',
      repackQuantity: '',
      repackSmall: 30,
      repackBig: 20,
      totalSourceBags: 50,
      targetCurrentRemaining: 100,
    });
    expect(res.commodityHamaliRate).toBe(15);
    expect(res.actualRepackedBags).toBe(50);
    expect(res).not.toHaveProperty('repackHamaliCharge');
    expect(res.resultingBagType).toBe('S/B');
  });

  it('sends target composition overrides whenever target is unverified (even if live subscription) and omits only when verified', () => {
    const sentWhenUnverifiedLive = buildTargetMergeExecutionFields({
      isTargetLiveSubscription: true,
      targetGrn: { isCompositionVerified: false },
      targetConfirmation: { ...DEFAULT_BAG_CONFIRMATION, category: 'S/B', smallBags: 60, bigBags: 40 },
      targetCurrentRemaining: 100,
    });
    expect(sentWhenUnverifiedLive.tSmall).toBe(60);
    expect(sentWhenUnverifiedLive.tBig).toBe(40);
    expect(sentWhenUnverifiedLive.tCat).toBe('S/B');

    const skippedWhenVerified = buildTargetMergeExecutionFields({
      isTargetLiveSubscription: true,
      targetGrn: { isCompositionVerified: true },
      targetConfirmation: { ...DEFAULT_BAG_CONFIRMATION, category: 'S/B', smallBags: 60, bigBags: 40 },
      targetCurrentRemaining: 100,
    });
    expect(skippedWhenVerified).toEqual({
      tSmall: undefined, tBig: undefined, tCat: undefined, tQty: undefined,
      tPrice: undefined, tSeasonalPrice: undefined, tMonthlyPrice: undefined,
    });

    const editable = buildTargetMergeExecutionFields({
      isTargetLiveSubscription: false,
      targetGrn: { isCompositionVerified: false },
      targetConfirmation: { ...DEFAULT_BAG_CONFIRMATION, category: 'S/B', smallBags: 60, bigBags: 40 },
      targetCurrentRemaining: 100,
    });
    expect(editable.tSmall).toBe(60);
    expect(editable.tBig).toBe(40);
    expect(editable.tCat).toBe('S/B');

    const args = buildMergeExecuteArgs({
      targetGrnId: 't1',
      selectedSourceIds: ['s1'],
      reason: 'Consolidate',
      remarks: 'Test note',
      movementDate: '2026-06-01',
      referenceWeight: 500,
      effectiveChamber: 'CH-1',
      partyMark: 'PM-1',
      targetGrn: { isCompositionVerified: true, storageMark: '', grnNumber: '1001' },
      targetConfirmation: DEFAULT_BAG_CONFIRMATION,
      targetCurrentRemaining: 100,
      isTargetLiveSubscription: false,
      sourceConfirmations: {},
      idempotencyKey: 'idem-ui-key-123',
      payloadParams: {
        repackMode: false, repackBagType: 'S/B', repackSmall: '', repackBig: '', repackQuantity: '',
        repackBagPrice: '', repackSeasonalBagPrice: '', repackMonthlyBagPrice: '',
        isRepackFilled: false, isRepackRequired: false, movedSmall: 30, movedBig: 20, totalSourceBags: 50,
        primaryConf: { ...DEFAULT_BAG_CONFIRMATION, category: 'S/B', smallBags: 30, bigBags: 20 },
      },
    });
    expect(args[0]).toBe('t1');
    expect(args[1]).toEqual(['s1']);
    expect(args[2]).toBe('Consolidate');
    expect(args[8]).toBe(500);
    expect(args[18]).toBe('CH-1');
    expect(args[26]).toBe('PM-1');
    expect(args[27]).toBe('1001');
    expect(args[32]).toBe('idem-ui-key-123');
  });
});
