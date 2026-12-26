import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { getGrnMovementHistory } from '../modules/common/grn-movement-history.js';
import { grnService } from '../modules/grn/grn.service.js';
import { readLedgerBalance } from '../modules/inventory/ledger-balance.js';
import { rentExtensionService } from '../modules/rent/rent-extension.service.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

describe('4-bucket InventoryTransaction & financial safety (EX-14)', () => {
  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let facilityId: string;
  let customerId: string;
  const userId = 'user-ex14-test';

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
    await resetStockCollections();
    await CommodityModel.findOneAndUpdate(
      { id: 'cmd-ex14' },
      { $set: { name: 'Mirchi EX14', normalizedName: 'mirchi ex14', isActive: true } },
      { upsert: true, new: true },
    ).exec();
    await CommodityRateModel.deleteMany({ commodityId: 'cmd-ex14' }).exec();
    await CommodityRateModel.create([
      { id: 'crt-ex14-s', commodityId: 'cmd-ex14', rentType: 'Seasonal', effectiveFrom: new Date('2024-01-01'), smallRate: 125, bigRate: 205, isActive: true },
      { id: 'crt-ex14-m', commodityId: 'cmd-ex14', rentType: 'Monthly', effectiveFrom: new Date('2024-01-01'), smallRate: 20, bigRate: 30, isActive: true },
    ]);
    facilityId = await seedFacility({ name: 'EX14 Facility' });
    customerId = await seedCustomer({ facilityId, name: 'EX14 Customer' });
  });

  afterAll(async () => {
    if (originalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  it('tracks 75 unclassified -> 2S+3B -> 15S+15B in unclassifiedQuantity leaving 40 unclassified', async () => {
    const { grn } = await grnService.createGrn(
      facilityId,
      { grnNumber: '3731', date: new Date('2025-03-20'), customerId, commodityId: 'cmd-ex14', chamber: 'A5-24', bags: 75, rentType: 'Seasonal' } as never,
      userId,
    );

    const inTx = await InventoryTransactionModel.findOne({ grnId: grn.id, transactionType: 'INWARD_PUTAWAY' }).lean();
    expect(inTx).toMatchObject({ smallQuantity: 0, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: 75 });

    await deliveryService.createDelivery(facilityId, { grnId: grn.id, date: new Date('2025-04-05'), smallBags: 2, bigBags: 3 }, userId);
    await deliveryService.createDelivery(facilityId, { grnId: grn.id, date: new Date('2025-04-10'), smallBags: 15, bigBags: 15 }, userId);

    const bal = await readLedgerBalance(facilityId, grn.id);
    expect(bal).toEqual({ smallBags: 0, bigBags: 0, hybridBags: 0, unclassifiedBags: 40, total: 40 });

    const history = await getGrnMovementHistory(facilityId, grn.id);
    expect(history).toMatchObject({ totalInwardBags: 75, netDeliveredBags: 35, currentClosingBags: 40 });
    expect(history!.currentClosingSmallBags).toBeUndefined();
    expect(history!.currentClosingBigBags).toBeUndefined();
    expect(history!.entries[1]).toMatchObject({ smallBags: 2, bigBags: 3, deliveredBags: 5, closingBags: 70 });
    expect(history!.entries[2]).toMatchObject({ smallBags: 15, bigBags: 15, deliveredBags: 30, closingBags: 40 });

    const fetched = await grnService.getGrnById(grn.id);
    expect(fetched!.activeNetRent ?? null).toBeNull();

    // Even if completedRentThrough is set, differential unverified rates yield null projection (never ₹0/assumed)
    await GrnModel.updateOne({ id: grn.id }, { $set: { completedRentThrough: new Date('2025-04-01'), activeNetRent: 999 } }).exec();
    const withCompleted = await grnService.getGrnById(grn.id);
    expect(withCompleted!.activeNetRent).toBeNull();

    await expect(
      rentExtensionService.finalizeExtension(facilityId, { grnId: grn.id, seasonYear: 2025, period: 'JANUARY' }, userId),
    ).rejects.toThrow(/unverified/i);
  });
});
