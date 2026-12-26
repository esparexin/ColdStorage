import type mongoose from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rateFindOne: vi.fn(),
  challanCreate: vi.fn(),
  inventoryCreate: vi.fn(),
  grnUpdateOne: vi.fn(),
  auditLog: vi.fn(),
  resolveObligation: vi.fn(),
  recordInlinePayment: vi.fn(),
}));

vi.mock('../../../../database/models/commodity-rate.model.js', () => ({
  CommodityRateModel: { findOne: mocks.rateFindOne },
}));

vi.mock('../../../../database/models/delivery-challan.model.js', () => ({
  DeliveryChallanModel: { create: mocks.challanCreate },
}));

vi.mock('../../../../database/models/inventory-transaction.model.js', () => ({
  InventoryTransactionModel: { create: mocks.inventoryCreate },
}));

vi.mock('../../../../database/models/grn.model.js', () => ({
  GrnModel: { updateOne: mocks.grnUpdateOne },
}));

vi.mock('../../../audit/audit.service.js', () => ({
  auditService: { log: mocks.auditLog },
}));

vi.mock('../delivery-payment.helper.js', () => ({
  resolveEffectiveDeliveryObligation: mocks.resolveObligation,
  recordDeliveryInlinePayment: mocks.recordInlinePayment,
}));

import {
  buildChallanLookups,
  compareChallanOrder,
  matchPaymentChallanId,
  resolveCreditedChallansForPayment as resolveDirect,
} from '../delivery-payment-attribution.helper.js';
import { resolveCreditedChallansForPayment as resolveReExported } from '../delivery-settlement-reconciliation.helper.js';
import { computeHybridDeliveryRent } from '../delivery-hybrid-rent.helper.js';
import {
  logDeliveryIssuedAudit,
  persistOutwardChallanAndLedger,
} from '../delivery-persistence.helper.js';

describe('delivery extracted helpers characterization parity', () => {
  const fakeSession = { id: 'session-1' } as unknown as mongoose.ClientSession;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('delivery-payment-attribution.helper', () => {
    it('preserves exact re-export identity with reconciliation helper', () => {
      expect(resolveReExported).toBe(resolveDirect);
    });

    it('sorts outward challans before del-rpk- challans and resolves id/number/gp priority', () => {
      const challans = [
        { id: 'del-rpk-1', challanNumber: 'CHL-RPK', gpNumber: 'GP-9', date: new Date('2026-10-01') },
        { id: 'del-2', challanNumber: 'CHL-2', gpNumber: 'GP-2', date: new Date('2026-11-05'), createdAt: new Date('2026-11-05T10:00:00Z') },
        { id: 'del-1', challanNumber: 'CHL-1', gpNumber: 'GP-1', date: new Date('2026-11-05'), createdAt: new Date('2026-11-05T08:00:00Z') },
      ];
      const sorted = [...challans].sort(compareChallanOrder);
      expect(sorted.map((c) => c.id)).toEqual(['del-1', 'del-2', 'del-rpk-1']);

      const lookups = buildChallanLookups(sorted);
      expect(matchPaymentChallanId({ deliveryId: 'del-2', challanNumber: 'CHL-1', gpNumber: 'GP-1' }, lookups)).toBe('del-2');
      expect(matchPaymentChallanId({ challanNumber: 'CHL-1', gpNumber: 'GP-9' }, lookups)).toBe('del-1');
      expect(matchPaymentChallanId({ gpNumber: 'GP-9' }, lookups)).toBe('del-rpk-1');
      expect(matchPaymentChallanId({ gpNumber: 'UNKNOWN' }, lookups)).toBeNull();
    });
  });

  describe('delivery-hybrid-rent.helper', () => {
    it('rejects missing Hybrid rates instead of falling back to S/B CommodityRates, and computes Seasonal_3M with explicit Hybrid rates', async () => {
      await expect(
        computeHybridDeliveryRent({
          grn: { id: 'grn-1', date: new Date('2026-06-01T00:00:00Z'), rentType: 'Seasonal_3M', commodityId: 'com-1' } as never,
          withdrawnTotal: 10,
          deliveryDate: new Date('2026-10-15T00:00:00Z'),
          isSeasonalEval: false,
          effectiveHamaliRate: 20,
          bagCategory: 'Small',
          session: fakeSession,
        }),
      ).rejects.toThrow('Hybrid rate is required');

      const res = await computeHybridDeliveryRent({
        grn: { id: 'grn-1', date: new Date('2026-06-01T00:00:00Z'), rentType: 'Seasonal_3M', commodityId: 'com-1',
          hybridRenewals: ['2026-09-01', '2026-10-01'].map(start => ({ start, rate: 25, hamaliRate: 20, confirmedBy: 'admin', confirmedAt: new Date(start) })) } as never,
        withdrawnTotal: 10, deliveryDate: new Date('2026-10-15T00:00:00Z'),
        isSeasonalEval: false,
        effectiveHamaliRate: 20,
        bagCategory: 'Hybrid',
        seasonalBagPrice: 120,
        monthlyBagPrice: 25,
        session: fakeSession,
      });

      expect(mocks.rateFindOne).not.toHaveBeenCalled();
      expect(res.effectiveRates).toEqual({ small: 120, big: 120 });
      expect(res.expectedRentCharge).toBe(1300);
    });

    it('uses Seasonal evaluation breakdown or Monthly cycles without extra DB queries when rates provided', async () => {
      const monthly = await computeHybridDeliveryRent({
        grn: { id: 'grn-2', date: new Date('2026-06-01T00:00:00Z'), rentType: 'Monthly', commodityId: 'com-1' } as never,
        withdrawnTotal: 4,
        deliveryDate: new Date('2026-06-20T00:00:00Z'),
        isSeasonalEval: false,
        effectiveHamaliRate: null,
        bagCategory: 'Small',
        monthlyBagPrice: 30,
        session: fakeSession,
      });

      expect(mocks.rateFindOne).not.toHaveBeenCalled();
      expect(monthly).toEqual({ expectedRentCharge: 120, effectiveRates: { small: 30, big: 30 }, hamaliIncludedInExpectedRent: true });

      const seasonal = await computeHybridDeliveryRent({
        grn: { id: 'grn-3', date: new Date('2026-03-10T00:00:00Z'), rentType: 'Seasonal', commodityId: 'com-1' } as never,
        withdrawnTotal: 5,
        deliveryDate: new Date('2026-05-01T00:00:00Z'),
        isSeasonalEval: true,
        effectiveHamaliRate: 15,
        seasonalBagPrice: 115,
        monthlyBagPrice: 25,
        isRatesInclusiveOfHamali: true,
        session: fakeSession,
      });
      expect(seasonal.effectiveRates).toEqual({ small: 115, big: 115 });
      expect(seasonal.expectedRentCharge).toBe(575);
    });
  });

  describe('delivery-persistence.helper', () => {
    const baseGrn = {
      id: 'grn-10',
      grnNumber: '10',
      customerId: 'cust-1',
      customerName: 'Alpha',
      commodityId: 'com-1',
      commodityName: 'Potato',
      chamber: 'C1',
      bagType: 'S',
      bags: 10,
      rentType: 'Seasonal',
      date: new Date('2026-04-01T00:00:00Z'),
      rentAmount: 1000,
      hamaliAmount: 0,
    };

    it('closes GRN only when both closing stock and remaining liability reach 0', async () => {
      mocks.challanCreate.mockResolvedValue([{ id: 'del-10' }]);
      mocks.inventoryCreate.mockResolvedValue([{}]);
      mocks.resolveObligation.mockResolvedValue(1000);
      mocks.recordInlinePayment.mockResolvedValue({ paidAmount: 500 });

      await persistOutwardChallanAndLedger({
        facilityId: 'fac-1',
        grn: baseGrn,
        input: { grnId: 'grn-10', smallBags: 5, bigBags: 0, paymentAmount: 500, paymentMode: 'Cash' },
        deliveryDate: new Date('2026-05-01T00:00:00Z'),
        challanNumber: 'CHL-010',
        deliveryId: 'del-10',
        gpNumber: 'GP-10',
        deliveryRentCharge: 500,
        outwardSnapshot: { movementId: null, billScope: 'OUTWARD', hamaliGenerationMode: null, billedHamaliRate: null, billedHamaliBags: 0, billedNetRentAmount: 500, billedHamaliAmount: 0 },
        isHybrid: false,
        finalSmall: 5,
        finalBig: 0,
        withdrawnTotal: 5,
        available: { smallBags: 5, bigBags: 0, total: 5 },
        hasUnclassifiedGenesis: false,
        rentBalanceTotalPaid: 500,
        userId: 'user-1',
        session: fakeSession,
      });

      expect(mocks.challanCreate).toHaveBeenCalledWith(expect.any(Array), { session: fakeSession, ordered: true });
      expect(mocks.inventoryCreate).toHaveBeenCalledWith(expect.any(Array), { session: fakeSession, ordered: true });
      expect(mocks.grnUpdateOne).toHaveBeenCalledWith({ id: 'grn-10' }, { $set: { status: 'CLOSED' } }, { session: fakeSession });
    });

    it('keeps GRN OPEN when remaining liability > 0 and logs post-commit delivery audit', async () => {
      mocks.challanCreate.mockResolvedValue([{ id: 'del-11' }]);
      mocks.inventoryCreate.mockResolvedValue([{}]);
      mocks.resolveObligation.mockResolvedValue(1000);
      mocks.recordInlinePayment.mockResolvedValue({ paidAmount: 200 });

      await persistOutwardChallanAndLedger({
        facilityId: 'fac-1',
        grn: baseGrn,
        input: { grnId: 'grn-10', smallBags: 5, bigBags: 0, paymentAmount: 200, paymentMode: 'Cash' },
        deliveryDate: new Date('2026-05-01T00:00:00Z'),
        challanNumber: 'CHL-011',
        deliveryId: 'del-11',
        gpNumber: null,
        deliveryRentCharge: 500,
        outwardSnapshot: { movementId: null, billScope: 'OUTWARD', hamaliGenerationMode: null, billedHamaliRate: null, billedHamaliBags: 0, billedNetRentAmount: 500, billedHamaliAmount: 0 },
        isHybrid: false,
        finalSmall: 5,
        finalBig: 0,
        withdrawnTotal: 5,
        available: { smallBags: 5, bigBags: 0, total: 5 },
        hasUnclassifiedGenesis: false,
        rentBalanceTotalPaid: 500,
        userId: 'user-1',
        session: fakeSession,
      });

      expect(mocks.grnUpdateOne).not.toHaveBeenCalled();

      await logDeliveryIssuedAudit('fac-1', {
        id: 'del-11',
        facilityId: 'fac-1',
        challanNumber: 'CHL-011',
        date: new Date('2026-05-01T00:00:00Z'),
        grnId: 'grn-10',
        grnNumber: '10',
        customerId: 'cust-1',
        customerName: 'Alpha',
        commodityId: 'com-1',
        commodityName: 'Potato',
        chamber: 'C1',
        bagType: 'S',
        bagCategory: null,
        totalBags: 5,
        smallBags: 5,
        bigBags: 0,
        rentCharge: 500,
        status: 'ISSUED',
        issuedBy: 'user-1',
      } as never, 'user-1');

      expect(mocks.auditLog).toHaveBeenCalledWith(expect.objectContaining({
        eventType: 'DELIVERY_ISSUED',
        facilityId: 'fac-1',
        resourceId: 'del-11',
      }));
    });
  });
});
