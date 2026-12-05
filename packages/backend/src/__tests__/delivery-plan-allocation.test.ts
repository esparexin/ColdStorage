import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { grnService } from '../modules/grn/grn.service.js';
import { readLedgerBalance } from '../modules/inventory/ledger-balance.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const TEST_USER = 'usr-del-plan-test';

describe('Delivery Plan Bag Allocation & Edge Validations', () => {
  let facilityId: string;
  let customerId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    facilityId = await seedFacility({ name: 'Plan Test Facility' });
    customerId = await seedCustomer({ facilityId, name: 'Plan Test Customer' });
    await CommodityModel.create({
      id: 'cmd-wheat-plan',
      name: 'Wheat Plan',
      normalizedName: 'wheat plan',
      isActive: true,
      defaultBagType: 'S/B',
    });
  });

  it('allocates outward withdrawal to big bags when only big bags remain in confirmed S/B lot', async () => {
    const { grn } = await grnService.createGrn(
      facilityId,
      {
        grnNumber: 'GRN-PLAN-01',
        date: new Date(),
        customerId,
        commodityId: 'cmd-wheat-plan',
        chamber: 'CH-01',
        bags: 100,
        bagType: 'S/B',
        smallBags: 0,
        bigBags: 100,
        rentType: 'Seasonal',
        bagPrice: 15,
      },
      TEST_USER,
    );

    const res = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, quantity: 25 },
      TEST_USER,
    );

    expect(res.delivery.smallBags).toBe(0);
    expect(res.delivery.bigBags).toBe(25);
    expect(res.delivery.rentCharge).toBe(25 * 15);

    const bal = await readLedgerBalance(facilityId, grn.id);
    expect(bal.total).toBe(75);
    expect(bal.smallBags).toBe(0);
    expect(bal.bigBags).toBe(75);
  });

  it('rejects unspecific delivery quantity when both small and big bags exist in verified S/B lot', async () => {
    const { grn } = await grnService.createGrn(
      facilityId,
      {
        grnNumber: 'GRN-PLAN-02',
        date: new Date(),
        customerId,
        commodityId: 'cmd-wheat-plan',
        chamber: 'CH-01',
        bags: 100,
        bagType: 'S/B',
        smallBags: 40,
        bigBags: 60,
        rentType: 'Seasonal',
        bagPrice: 15,
      },
      TEST_USER,
    );

    await expect(
      deliveryService.createDelivery(
        facilityId,
        { grnId: grn.id, quantity: 20 },
        TEST_USER,
      ),
    ).rejects.toThrow('Small and big bag composition required for delivery when both bag types are in stock');
  });

  it('rejects dual-section dispatch payload when target GRN is not a merged consignment', async () => {
    const { grn } = await grnService.createGrn(
      facilityId,
      {
        grnNumber: 'GRN-PLAN-03',
        date: new Date(),
        customerId,
        commodityId: 'cmd-wheat-plan',
        chamber: 'CH-01',
        bags: 50,
        bagType: 'S',
        rentType: 'Seasonal',
        bagPrice: 12,
      },
      TEST_USER,
    );

    await expect(
      deliveryService.createDelivery(
        facilityId,
        {
          grnId: grn.id,
          unclassifiedDispatch: { bagType: 'S/B', quantity: 10 },
        },
        TEST_USER,
      ),
    ).rejects.toThrow("is not a merged consignment and does not support dual-section dispatch");
  });

  it('preserves unclassified combined-pool semantics across Inward, partial Outward, and Hybrid without exposing ledger placeholders as verified split', async () => {
    const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    try {
      const { GrnModel } = await import('../database/models/grn.model.js');
      const { grn } = await grnService.createGrn(
        facilityId,
        {
          grnNumber: 'GRN-UNVERIFIED-01',
          date: new Date('2025-04-01'),
          customerId,
          commodityId: 'cmd-wheat-plan',
          chamber: 'CH-02',
          bags: 2,
          bagType: 'S/B',
          rentType: 'Seasonal',
          smallBagPrice: 135,
          bigBagPrice: 225,
        },
        TEST_USER,
      );

      expect(grn.bagType).toBe('S/B');
      expect(grn.isCompositionVerified).toBe(false);
      expect(grn.smallBags).toBe(0);
      expect(grn.bigBags).toBe(0);

      // Partial outward of 1 Big bag must succeed from 2-bag combined pool (even though ledger placeholder is 2S/0B)
      const partialOut = await deliveryService.createDelivery(
        facilityId,
        { grnId: grn.id, smallBags: 0, bigBags: 1, date: new Date('2025-06-01') },
        TEST_USER,
      );
      expect(partialOut.delivery.rentCharge).toBe(225);

      // Remaining stock stays unclassified (partial outward never classifies remaining bags)
      const grnAfter = await GrnModel.findOne({ id: grn.id }).lean();
      expect(grnAfter?.bagType).toBe('S/B');
      expect(grnAfter?.isCompositionVerified).toBe(false);
      expect(grnAfter?.smallBags).toBe(0);
      expect(grnAfter?.bigBags).toBe(0);
      expect((await readLedgerBalance(facilityId, grn.id)).total).toBe(1);

      // Over-withdrawal exceeding remaining combined stock is rejected
      await expect(
        deliveryService.createDelivery(facilityId, { grnId: grn.id, smallBags: 1, bigBags: 1, date: new Date('2025-06-02') }, TEST_USER),
      ).rejects.toThrow('exceeds the available balance');

      // Verified single-side lot strictly rejects opposite bag type
      const { grn: verifiedSmallOnly } = await grnService.createGrn(
        facilityId,
        {
          grnNumber: 'GRN-VERIFIED-S-ONLY',
          date: new Date('2025-04-01'),
          customerId,
          commodityId: 'cmd-wheat-plan',
          chamber: 'CH-02',
          bags: 2,
          bagType: 'S/B',
          smallBags: 2,
          bigBags: 0,
          rentType: 'Seasonal',
          smallBagPrice: 135,
          bigBagPrice: 225,
        },
        TEST_USER,
      );
      expect(verifiedSmallOnly.isCompositionVerified).toBe(true);
      await expect(
        deliveryService.createDelivery(
          facilityId,
          { grnId: verifiedSmallOnly.id, smallBags: 1, bigBags: 1, date: new Date('2025-06-01') },
          TEST_USER,
        ),
      ).rejects.toThrow('exceeds the available balance');
    } finally {
      if (originalEnv !== undefined) {
        process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
      } else {
        delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
      }
    }
  });
});
