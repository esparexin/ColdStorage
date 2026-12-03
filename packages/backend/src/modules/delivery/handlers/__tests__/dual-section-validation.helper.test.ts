import { afterEach, describe, expect, it, vi } from 'vitest';
import type mongoose from 'mongoose';
import * as ledgerBalanceModule from '../../../inventory/ledger-balance.js';
import * as dualRentModule from '../dual-section-rent.helper.js';
import * as dualValidationModule from '../dual-section-validation.helper.js';
import { resolveDeliveryPlan } from '../delivery-plan.helper.js';

const mockSession = {} as mongoose.ClientSession;

describe('dual-section validation and Hybrid ledger allocation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unclassified S/B dispatch when quantity disagrees with small + big', () => {
    const pools: dualValidationModule.MergedStockPools = {
      isMerged: true,
      initialUnclassified: 20,
      initialConfirmedSmall: 10,
      initialConfirmedBig: 10,
      initialConfirmedHybrid: 0,
      confirmedBagType: 'S/B',
      availableUnclassified: 20,
      availableConfirmedSmall: 10,
      availableConfirmedBig: 10,
      availableConfirmedHybrid: 0,
      availableConfirmedTotal: 20,
    };

    expect(() =>
      dualValidationModule.validateDualSectionDispatch(
        {
          grnId: 'grn-1',
          date: new Date('2026-10-24'),
          unclassifiedDispatch: { bagType: 'S/B', quantity: 15, smallBags: 5, bigBags: 5 },
        },
        pools,
      ),
    ).toThrow(/Unclassified small \(5\) and big \(5\) bags must equal requested quantity \(15\)/);
  });

  it('allocates non-zero finalSmall and finalBig via allocateHybridSplit for Dual-Section Hybrid', async () => {
    vi.spyOn(dualValidationModule, 'resolveMergedStockPools').mockResolvedValue({
      isMerged: true,
      initialUnclassified: 20,
      initialConfirmedSmall: 0,
      initialConfirmedBig: 0,
      initialConfirmedHybrid: 30,
      confirmedBagType: 'Hybrid',
      availableUnclassified: 20,
      availableConfirmedSmall: 0,
      availableConfirmedBig: 0,
      availableConfirmedHybrid: 30,
      availableConfirmedTotal: 30,
    });
    vi.spyOn(ledgerBalanceModule, 'readLedgerBalance').mockResolvedValue({
      smallBags: 15,
      bigBags: 35,
      total: 50,
    });
    vi.spyOn(dualRentModule, 'computeDualSectionRent').mockResolvedValue({
      expectedRentCharge: 1200,
      unclassifiedRent: 1200,
      confirmedRent: 0,
      hamaliIncludedInExpectedRent: true,
    });

    const plan = await resolveDeliveryPlan({
      facilityId: 'fac-1',
      grn: {
        id: 'grn-1',
        grnNumber: '0013',
        date: new Date('2026-10-20'),
        rentType: 'Seasonal',
        commodityId: 'cmd-1',
        bags: 50,
        customerName: 'Balaji',
      },
      input: {
        grnId: 'grn-1',
        date: new Date('2026-10-24'),
        unclassifiedDispatch: { bagType: 'Hybrid', quantity: 12, seasonalBagPrice: 100 },
      },
      deliveryDate: new Date('2026-10-24'),
      session: mockSession,
      billedPeriods: [],
    });

    expect(plan.isHybrid).toBe(true);
    expect(plan.withdrawnTotal).toBe(12);
    expect(plan.finalSmall + plan.finalBig).toBe(12);
    expect(plan.finalSmall).toBe(12);
    expect(plan.finalBig).toBe(0);
  });
});
