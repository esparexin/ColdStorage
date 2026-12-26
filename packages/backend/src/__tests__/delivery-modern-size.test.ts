import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { confirmHybridRate } from '../modules/grn/handlers/confirm-hybrid-rate.handler.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { grnService } from '../modules/grn/grn.service.js';
import { internalMovementService } from '../modules/internal-movement/internal-movement.service.js';
import { readLedgerBalance } from '../modules/inventory/ledger-balance.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const USER_ID = 'usr-hybrid-tester';

describe('Hybrid Bag Outward Delivery Flow', () => {
  let facilityId: string;
  let customerId: string;

  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
  });

  afterAll(async () => {
    if (originalEnv !== undefined) {
      process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    } else {
      delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    }
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await CommodityRateModel.create([{ id: 'crt-cmd-potato-s', commodityId: 'cmd-potato', rentType: 'Seasonal', effectiveFrom: new Date('2024-01-01'), smallRate: 10, bigRate: 15, isActive: true }, { id: 'crt-cmd-potato-m', commodityId: 'cmd-potato', rentType: 'Monthly', effectiveFrom: new Date('2024-01-01'), smallRate: 10, bigRate: 15, isActive: true }]);
    facilityId = await seedFacility({ name: 'Hybrid Facility' });
    customerId = await seedCustomer({ facilityId, name: 'Kisan Traders' });
    await CommodityModel.create({
      id: 'cmd-potato',
      name: 'Potato',
      normalizedName: 'potato',
      isActive: true,
      defaultBagType: 'S+B',
    });
  });

  it('charges Hybrid outward delivery by quantity × manual bagPrice', async () => {
    const { grn } = await grnService.createGrn(
      facilityId,
      {
        grnNumber: 'HYB-101',
        date: new Date(),
        customerId,
        commodityId: 'cmd-potato',
        chamber: 'CH-01',
        bags: 100,
        bagType: 'S+B',
        smallBags: 50,
        bigBags: 50,
        rentType: 'Seasonal',
        smallBagPrice: 10,
        bigBagPrice: 15,
        rentAmount: 0,
      },
      USER_ID,
    );

    const result = await deliveryService.createDelivery(
      facilityId,
      {
        grnId: grn.id,
        quantity: 40,
        bagCategory: 'Hybrid',
        bagPrice: 65,
      },
      USER_ID,
    );

    // 40 bags × ₹65.00 manual rate = ₹2,600.00
    expect(result.delivery.rentCharge).toBe(2600);
    expect(result.delivery.bagCategory).toBe('Hybrid');
    expect(result.delivery.bagPrice).toBe(65);
    expect(result.delivery.totalBags).toBe(40);

    const challanDoc = await DeliveryChallanModel.findOne({ id: result.delivery.id }).lean();
    expect(challanDoc?.bagCategory).toBe('Hybrid');
    expect(challanDoc?.bagPrice).toBe(65);

    expect(result.summary.remainingDeliveryBalance).toBe(60);
    const balance = await readLedgerBalance(facilityId, grn.id);
    expect(balance.total).toBe(60);
  });

  it('flexibly withdraws Hybrid bags across mixed Small & Big pool without type errors', async () => {
    const { grn } = await grnService.createGrn(
      facilityId,
      {
        grnNumber: 'HYB-102',
        date: new Date(),
        customerId,
        commodityId: 'cmd-potato',
        chamber: 'CH-01',
        bags: 100,
        bagType: 'S+B',
        smallBags: 30,
        bigBags: 70,
        rentType: 'Seasonal',
        smallBagPrice: 10,
        bigBagPrice: 15,
        rentAmount: 0,
      },
      USER_ID,
    );

    // Deliver 50 bags (exceeds 30 small bags, so draws 30 small and 20 big)
    const result = await deliveryService.createDelivery(
      facilityId,
      {
        grnId: grn.id,
        quantity: 50,
        bagCategory: 'Hybrid',
        bagPrice: 50,
      },
      USER_ID,
    );

    expect(result.delivery.rentCharge).toBe(2500);
    expect(result.delivery.totalBags).toBe(50);

    expect(result.summary.remainingDeliveryBalance).toBe(50);
    const balance = await readLedgerBalance(facilityId, grn.id);
    expect(balance.smallBags).toBe(0);
    expect(balance.bigBags).toBe(50);
    expect(balance.total).toBe(50);
  });

  it('delivers canonical Hybrid bags with single total count without artificial S/B split', async () => {
    const { grn } = await grnService.createGrn(
      facilityId,
      {
        grnNumber: 'HYB-104',
        date: new Date(),
        customerId,
        commodityId: 'cmd-potato',
        chamber: 'CH-01',
        bags: 100,
        bagType: 'S+B',
        smallBags: 40,
        bigBags: 60,
        rentType: 'Seasonal',
        smallBagPrice: 10,
        bigBagPrice: 15,
        rentAmount: 0,
      },
      USER_ID,
    );

    const result = await deliveryService.createDelivery(
      facilityId,
      {
        grnId: grn.id,
        quantity: 50,
        bagCategory: 'Hybrid',
        bagPrice: 50,
      },
      USER_ID,
    );

    expect(result.delivery.rentCharge).toBe(2500);
    expect(result.delivery.bagCategory).toBe('Hybrid');
    expect(result.delivery.totalBags).toBe(50);

    const challanDoc = await DeliveryChallanModel.findOne({ id: result.delivery.id }).lean();
    expect(challanDoc?.bagCategory).toBe('Hybrid');
    expect((challanDoc?.smallBags ?? 0) + (challanDoc?.bigBags ?? 0)).toBe(50);

    const balance = await readLedgerBalance(facilityId, grn.id);
    expect(balance.total).toBe(50);
  });

  it('correctly calculates and persists Hybrid outward delivery with separate seasonal and monthly rates', async () => {
    // Multi-year seasonal storage (2024-07-10 to 2026-10-15)
    // 3 seasons (2024, 2025, 2026) + 4 monthly extensions (Jan 2025, Feb 2025, Jan 2026, Feb 2026)
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-07-10T08:00:00Z') });
    let grn: Awaited<ReturnType<typeof grnService.createGrn>>['grn'];
    try {
      ({ grn } = await grnService.createGrn(
        facilityId,
        {
          grnNumber: 'HYB-103', date: new Date('2024-07-10'), customerId, commodityId: 'cmd-potato',
          chamber: 'CH-01', bags: 100, bagType: 'S/B', smallBags: 100, bigBags: 0, rentType: 'Seasonal', rentAmount: 0,
        },
        USER_ID,
      ));
      await internalMovementService.repackGrn(facilityId, {
        grnId: grn.id,
        confirmation: { grnId: grn.id, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 100, confirmedBigBags: 0 },
        resultingBagType: 'Hybrid', repackedQuantity: 100, repackBagPrice: 100, isCustomerAgreed: false, remarks: 'Confirm Hybrid after inward',
      }, USER_ID);
    } finally {
      vi.useRealTimers();
    }
    await CommodityRateModel.updateMany({ commodityId: 'cmd-potato' }, { $set: { hamaliSnapshot: 0 } });
    for (const start of ['2025-01-01', '2025-02-01', '2025-03-01', '2026-01-01', '2026-02-01', '2026-03-01']) {
      await confirmHybridRate(facilityId, grn.id, { start, rate: start.endsWith('03-01') ? 100 : 10 }, USER_ID);
    }

    const result = await deliveryService.createDelivery(
      facilityId,
      {
        grnId: grn.id,
        date: new Date('2026-10-10'),
        quantity: 20,
        bagCategory: 'Hybrid',
        seasonalBagPrice: 100,
        monthlyBagPrice: 10,
      },
      USER_ID,
    );

    // 20 bags:
    // 3 seasons × (20 bags × ₹100) = ₹6,000
    // 4 extensions × (20 bags × ₹10) = ₹800
    // Total = ₹6,800
    expect(result.delivery.rentCharge).toBe(6800);
    expect(result.delivery.bagCategory).toBe('Hybrid');
    expect(result.delivery.seasonalBagPrice).toBe(100);
    expect(result.delivery.monthlyBagPrice).toBe(10);
    expect(result.delivery.totalBags).toBe(20);

    const challanDoc = await DeliveryChallanModel.findOne({ id: result.delivery.id }).lean();
    expect(challanDoc?.bagCategory).toBe('Hybrid');
    expect(challanDoc?.seasonalBagPrice).toBe(100);
    expect(challanDoc?.monthlyBagPrice).toBe(10);
  });
});

