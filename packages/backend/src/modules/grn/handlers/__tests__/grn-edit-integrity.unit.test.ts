import { describe, expect, it, vi } from 'vitest';
import type mongoose from 'mongoose';
import { computeGrnTabLiability } from '../../grn-tab-query.helper.js';
import { assertCorrectionAllowed, isStructuralEdit } from '../grn-edit-guards.js';
import { resolveRentEdit } from '../grn-edit-rent.js';

vi.mock('../../../commodities/commodity-rate.service.js', () => ({
  commodityRateService: {
    validateSubmittedRates: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../../../database/models/rent-payment.model.js', () => ({
  RentPaymentModel: {
    find: vi.fn(() => ({
      lean: () => ({
        exec: vi.fn().mockResolvedValue([]),
      }),
    })),
  },
}));

describe('GRN Edit Rent & Tab Liability Integrity (Unit)', () => {
  it('keeps bagPrice null instead of 0 when finalRentAmount is 0 during edit', async () => {
    const update = await resolveRentEdit({
      facilityId: 'fac-1',
      grnId: 'grn-1',
      grnNumber: '0001',
      grn: {
        commodityId: 'cmd-1',
        rentType: 'Seasonal',
        rentMonths: 10,
        rentAmount: 0,
        bagPrice: null,
        smallBagPrice: null,
        bigBagPrice: null,
      },
      finalCommodityId: 'cmd-1',
      input: { reason: 'Correct bags count', bags: 120 },
      finalBags: 120,
      finalBagType: 'S/B',
      finalSmallBags: 0,
      finalBigBags: 0,
      bagsChanged: true,
      session: {} as mongoose.ClientSession,
    });

    expect(update.rentAmount).toBe(0);
    expect(update.bagPrice).toBeNull();
  });

  it('includes extensions and inward hamaliShare in tab liability so unpaid zero-stock GRNs are not closed', () => {
    const withExtension = computeGrnTabLiability({
      rentType: 'Seasonal',
      inwardDate: new Date('2025-04-01'),
      bags: 50,
      rentAmount: 0,
      outwardRentCharges: 5000,
      repackCharges: 0,
      extensionAmounts: [600],
      hamaliRate: 0,
      hamaliAmount: 0,
    });
    expect(withExtension).toBe(5600);

    const withHamali = computeGrnTabLiability({
      rentType: 'Seasonal',
      inwardDate: new Date('2026-04-01'),
      bags: 50,
      rentAmount: 5000,
      outwardRentCharges: 0,
      repackCharges: 0,
      extensionAmounts: [],
      hamaliRate: 5,
      hamaliAmount: 250,
    });
    expect(withHamali).toBe(5250);
  });

  it('treats totalBagsWeight as structural and blocks structural edits after internal movements', () => {
    expect(isStructuralEdit({ reason: 'Weight update', totalBagsWeight: 4800 }, false)).toBe(true);
    expect(() =>
      assertCorrectionAllowed(
        { status: 'OPEN', grnNumber: '0009' },
        { hasMovement: true, activeChallans: 0, structural: true },
      ),
    ).toThrow('GRN_MOVED:');
  });
});
