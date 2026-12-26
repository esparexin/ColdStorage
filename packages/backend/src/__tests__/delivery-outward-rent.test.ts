import { CommodityModel } from '../database/models/commodity.model.js';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetAllFinancialCollections, seedCommodityWithRates } from './helpers/lifecycle-testkit.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { computeExpectedDeliveryRent } from '../modules/delivery/handlers/delivery-rent.helper.js';
import { grnService } from '../modules/grn/grn.service.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
} from './helpers/stock-reset.js';

const USER_ID = 'usr-outward-rent-tester';

describe('Outward Rent Calculation & Boundary Flow (delivery-outward-rent.test.ts)', () => {
  let facilityId: string;
  let customerId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetAllFinancialCollections();
    facilityId = await seedFacility({ name: 'Outward Rent Facility' });
    customerId = await seedCustomer({ facilityId, name: 'Agro Farms Ltd' });
    await seedCommodityWithRates({ id: 'cmd-wheat', name: 'Wheat', seasonal: { small: 10, big: 15 }, monthly: { small: 10, big: 15 } });
    await seedCommodityWithRates({ id: 'cmd-wheat-premium', name: 'Wheat Premium', seasonal: { small: 12, big: 18 }, monthly: { small: 12, big: 18 } });
  });

  async function makeGrn(grnNumber: string, overrides: Record<string, unknown> = {}) {
    const { grn } = await grnService.createGrn(facilityId, {
      grnNumber, date: new Date(), customerId, commodityId: 'cmd-wheat',
      chamber: 'CH-01', bags: 100, bagType: 'S', rentType: 'Seasonal', smallBagPrice: 10,
      ...overrides,
    }, USER_ID);
    return grn;
  }

  it('Seasonal Outward: charges withdrawn bags at the seasonal total rate', async () => {
    // 1. Inward records storage and rent type only — rentAmount is 0
    const grn = await makeGrn('1001');
    expect(grn.rentType).toBe('Seasonal');

    // 2. Outward delivery of 40 small bags
    const del = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, smallBags: 40, bigBags: 0, bagCategory: 'Small' },
      USER_ID,
    );

    // 40 bags × ₹10/bag season total = ₹400
    expect(del.delivery.rentCharge).toBe(400);
    const challanDoc = await DeliveryChallanModel.findOne({ id: del.delivery.id }).exec();
    expect(challanDoc?.rentCharge).toBe(400);
  });

  it('Seasonal Outward: charges withdrawn big bags at the seasonal total rate', async () => {
    const grn = await makeGrn('1002', { bagType: 'B', bigBagPrice: 15, smallBagPrice: undefined });

    const del = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, smallBags: 0, bigBags: 30, bagCategory: 'Big' },
      USER_ID,
    );

    // 30 bags × ₹15/bag season total = ₹450
    expect(del.delivery.rentCharge).toBe(450);
  });

  it('Seasonal Outward: charges split withdrawals preserving the S+B split', async () => {
    const grn = await makeGrn('1003', { bagType: 'S+B', smallBags: 50, bigBags: 50, bigBagPrice: 15 });

    const del = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, smallBags: 20, bigBags: 30, bagCategory: 'Small & Big' },
      USER_ID,
    );

    // 20 × ₹10 + 30 × ₹15 = 200 + 450 = ₹650 season total
    expect(del.delivery.rentCharge).toBe(650);
  });

  it('Monthly Outward: calculates rent using canonical rates and rentMonths', async () => {
    const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    try {
      const deliveryDate = new Date();
      const inwardDate = new Date(deliveryDate.getFullYear(), deliveryDate.getMonth() - 2, deliveryDate.getDate() - 5);
      await CommodityModel.updateOne({ id: 'cmd-wheat' }, { $set: { seasonDuration: 'Seasonal_3M' } });
      const grn = await makeGrn('1004', { date: inwardDate, bags: 80, rentType: 'Monthly', rentMonths: 3 });
      expect(grn.rentType).toBe('Monthly');

      const del = await deliveryService.createDelivery(
        facilityId,
        { grnId: grn.id, date: deliveryDate, smallBags: 25, bigBags: 0, bagCategory: 'Small' },
        USER_ID,
      );

      // 25 bags × ₹10/bag × 3 dynamic elapsed cycles = ₹750
      expect(del.delivery.rentCharge).toBe(750);
    } finally {
      if (originalEnv !== undefined) {
        process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
      } else {
        delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
      }
    }
  });

  it('preserves partial delivery and full delivery balance lifecycle', async () => {
    const grn = await makeGrn('1005');

    // First partial delivery
    const d1 = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, smallBags: 40, bigBags: 0 },
      USER_ID,
    );
    expect(d1.summary.remainingDeliveryBalance).toBe(60);
    expect(d1.summary.grnStatus).toBe('OPEN');
    expect(d1.delivery.rentCharge).toBe(400);

    // Second delivery of remaining bags
    const d2 = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, smallBags: 60, bigBags: 0 },
      USER_ID,
    );
    expect(d2.summary.remainingDeliveryBalance).toBe(0);
    expect(d2.delivery.rentCharge).toBe(600);
  });

  it('accepts explicitly provided rentCharge when it matches recomputed rent', async () => {
    const grn = await makeGrn('1006', { bags: 50 });

    // 20 bags × ₹10/bag season total = ₹200 (matches server recomputation)
    const del = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, smallBags: 20, bigBags: 0, rentCharge: 200 },
      USER_ID,
    );

    expect(del.delivery.rentCharge).toBe(200);
  });

  it('Seasonal Outward: charges withdrawals at the agreed GRN rate', async () => {
    const grn = await makeGrn('1007', { commodityId: 'cmd-wheat-premium', smallBagPrice: 12, bigBagPrice: 18 });

    const del = await deliveryService.createDelivery(
      facilityId,
      { grnId: grn.id, smallBags: 40, bigBags: 0, bagCategory: 'Small' },
      USER_ID,
    );

    // 40 bags × ₹12/bag season total = ₹480
    expect(del.delivery.rentCharge).toBe(480);
  });

  it('Seasonal Outward: multi-year audit scenario (10 Small + 8 Big) calculates exactly ₹10,220', async () => {
    const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    try {
      await seedCommodityWithRates({
        id: 'cmd-mirchi',
        name: 'Mirchi',
        seasonal: { small: 110, big: 185 },
        monthly: { small: 30, big: 40 },
      });

      const inwardDate = new Date('2024-04-12');
      const deliveryDate = new Date('2026-10-31');

      const grn = await makeGrn('1008', {
        commodityId: 'cmd-mirchi',
        date: inwardDate,
        bags: 18,
        bagType: 'S+B',
        smallBags: 10,
        bigBags: 8,
        smallBagPrice: 110,
        bigBagPrice: 185,
      });

      const del = await deliveryService.createDelivery(
        facilityId,
        {
          grnId: grn.id,
          date: deliveryDate,
          smallBags: 10,
          bigBags: 8,
          bagCategory: 'Small & Big',
        },
        USER_ID,
      );

      // 3 seasons @ (10*110 + 8*185 = 2,580) = 7,740
      // 4 extension months @ (10*30 + 8*40 = 620) = 2,480
      // Total = 10,220
      expect(del.delivery.rentCharge).toBe(10220);
    } finally {
      process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    }
  });

  it('applies Option A net storage deduction without skipping when rates <= hamali rate', async () => {
    const session = await mongoose.startSession();
    try {
      const { expectedRentCharge } = await computeExpectedDeliveryRent({
        grn: {
          id: 'grn-nominal',
          date: new Date('2025-03-15'),
          rentType: 'Seasonal',
          commodityId: 'cmd-wheat',
          smallBagPrice: 10,
          bigBagPrice: 15,
          hamaliRate: 25,
        },
        withdrawal: { smallBags: 8, bigBags: 4 },
        deliveryDate: new Date('2025-06-15'),
        session,
      });

      // First season is charged at full agreed rate (8 * 10 + 4 * 15 = 140), hamali is inclusive
      expect(expectedRentCharge).toBe(140);
    } finally {
      await session.endSession();
    }
  });
});
