import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { grnService } from '../modules/grn/grn.service.js';
import { inventoryService } from '../modules/inventory/inventory.service.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

describe('InventoryService GRN Chamber SSOT tests', () => {
  let facilityId: string;
  let customerId: string;
  let grnId: string;
  const userId = 'usr-inv-ssot-op';

  beforeAll(async () => {
    await connectToTestDatabase();
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await CommodityRateModel.create([{ id: 'crt-cmd-potatoes-s', commodityId: 'cmd-potatoes', rentType: 'Seasonal', smallRate: 10, bigRate: 15, isActive: true }, { id: 'crt-cmd-potatoes-m', commodityId: 'cmd-potatoes', rentType: 'Monthly', smallRate: 10, bigRate: 15, isActive: true }]);
    await CommodityRateModel.create([{ id: 'crt-cmd-onions-s', commodityId: 'cmd-onions', rentType: 'Seasonal', smallRate: 10, bigRate: 15, isActive: true }, { id: 'crt-cmd-onions-m', commodityId: 'cmd-onions', rentType: 'Monthly', smallRate: 10, bigRate: 15, isActive: true }]);
    await CommodityModel.create([
      { id: 'cmd-potatoes', name: 'Seed Potatoes', normalizedName: 'seed potatoes', isActive: true },
      { id: 'cmd-onions', name: 'Onions', normalizedName: 'onions', isActive: true },
    ]);
    facilityId = await seedFacility({ name: 'Inventory Test Facility' });
    customerId = await seedCustomer({ facilityId, name: 'Ramesh Agro Traders' });
    grnId = await seedGrn({
      facilityId,
      customerId,
      commodityId: 'cmd-potatoes',
      chamber: 'Chamber 1',
      bags: 100,
      commodityName: 'Seed Potatoes',
      grnNumber: 'GRN-25-26-0001',
    });
  });

  it('1. GRN creation: Chamber 1 = 100 bags, Unallocated = 0 without secondary put-away', async () => {
    const summary = await inventoryService.getGrnInventorySummary(facilityId, grnId);
    expect(summary).toEqual({
      grnId,
      facilityId,
      grnNumber: 'GRN-25-26-0001',
      chamber: 'Chamber 1',
      totalBags: 100,
      availableSmallBags: 100,
      availableBigBags: 0,
      availableHybridBags: 0,
      availableUnclassifiedBags: 0,
    });
    expect((await inventoryService.getAvailableBags(facilityId, grnId)).bags).toBe(100);

    const facSummary = await inventoryService.getFacilityInventorySummary(facilityId);
    expect(facSummary.totalStockBags).toBe(100);
    expect(facSummary.byChamber).toEqual([{ chamber: 'Chamber 1', totalBags: 100 }]);
  });

  it('2. Delivery: GRN = 100, Delivery = 30 -> Available = 70, Chamber 1 = 70', async () => {
    await deliveryService.createDelivery(facilityId, { grnId, smallBags: 30, bigBags: 0 }, userId);

    expect((await inventoryService.getAvailableBags(facilityId, grnId)).bags).toBe(70);

    const facSummary = await inventoryService.getFacilityInventorySummary(facilityId);
    expect(facSummary.totalStockBags).toBe(70);
    expect(facSummary.byChamber).toEqual([{ chamber: 'Chamber 1', totalBags: 70 }]);

    const grnSummary = await inventoryService.getGrnInventorySummary(facilityId, grnId);
    expect(grnSummary.availableSmallBags).toBe(70);
  });

  it('3. Multiple deliveries: GRN = 100, Delivery 1 = 30, Delivery 2 = 20 -> Available = 50', async () => {
    await deliveryService.createDelivery(facilityId, { grnId, smallBags: 30, bigBags: 0 }, userId);
    await deliveryService.createDelivery(facilityId, { grnId, smallBags: 20, bigBags: 0 }, userId);

    expect((await inventoryService.getAvailableBags(facilityId, grnId)).bags).toBe(50);

    const facSummary = await inventoryService.getFacilityInventorySummary(facilityId);
    expect(facSummary.totalStockBags).toBe(50);
    expect(facSummary.byChamber).toEqual([{ chamber: 'Chamber 1', totalBags: 50 }]);
  });


  it('5. Multiple chambers: stock remains strictly separated by GRN chamber', async () => {
    await seedGrn({
      facilityId,
      customerId,
      commodityId: 'cmd-onions',
      chamber: 'Chamber 2',
      bags: 50,
      commodityName: 'Onions',
      grnNumber: 'GRN-25-26-0002',
    });

    const facSummary = await inventoryService.getFacilityInventorySummary(facilityId);
    expect(facSummary.totalStockBags).toBe(150);
    expect(facSummary.byChamber).toEqual(
      expect.arrayContaining([
        { chamber: 'Chamber 1', totalBags: 100 },
        { chamber: 'Chamber 2', totalBags: 50 },
      ]),
    );
    expect(facSummary.byCommodity).toEqual(
      expect.arrayContaining([
        { commodityId: 'cmd-potatoes', commodityName: 'Seed Potatoes', totalBags: 100 },
        { commodityId: 'cmd-onions', commodityName: 'Onions', totalBags: 50 },
      ]),
    );
  });

  it('6. Ledger authority: available stock equals the signed ledger balance, not the receipt', async () => {
    // The receipt states what arrived; the ledger states what remains. With no outward movement
    // the two agree, and the agreement comes from the inward leg, not from reading the receipt.
    const inwardRows = await InventoryTransactionModel.countDocuments({
      grnId,
      transactionType: 'INWARD_PUTAWAY',
    });
    expect(inwardRows).toBe(1);

    const available = await inventoryService.getAvailableBags(facilityId, grnId);
    expect(available.bags).toBe(100);

    const summary = await inventoryService.getGrnInventorySummary(facilityId, grnId);
    expect(summary.totalBags).toBe(100);
    expect(summary.availableSmallBags).toBe(100);
  });

  it('7. Throws an error when getting summary for non-existent GRN', async () => {
    await expect(
      inventoryService.getGrnInventorySummary(facilityId, 'grn-missing'),
    ).rejects.toThrow(/not found in facility/);
  });

  it('8. Customer rollup aggregates receipts at read time without storing a balance', async () => {
    const secondGrnId = await seedGrn({
      facilityId,
      customerId,
      commodityId: 'cmd-onions',
      chamber: 'Chamber 2',
      bags: 200,
      bagType: 'S+B',
      smallBags: 100,
      bigBags: 100,
      commodityName: 'Onions',
      grnNumber: 'GRN-25-26-0002',
    });
    await deliveryService.createDelivery(
      facilityId,
      { grnId: secondGrnId, smallBags: 20, bigBags: 30 },
      userId,
    );

    const rollup = await inventoryService.getCustomerStockSummary(facilityId, customerId);
    expect(rollup).toEqual({
      customerId,
      customerName: 'Ramesh Agro Traders',
      facilityId,
      grnCount: 2,
      openGrns: 2,
      closedGrns: 0,
      totalReceivedBags: 300,
      receivedSmallBags: 200,
      receivedBigBags: 100,
      netDeliveredBags: 50,
      remainingBags: 250,
      remainingSmallBags: 180,
      remainingBigBags: 70,
    });
  });

  it('9. Customer rollup reports an unknown customer as not found', async () => {
    await expect(
      inventoryService.getCustomerStockSummary(facilityId, 'cust-missing'),
    ).rejects.toThrow(/not found in facility/);
  });

  it('10. Customer rollup counts Unclassified and Hybrid buckets using centralized ledger total', async () => {
    const cust2 = await seedCustomer({ facilityId, name: 'Unclassified & Hybrid Customer' });
    const { grn: unverifiedGrn } = await grnService.createGrn(facilityId, {
      grnNumber: '4000', date: new Date(), customerId: cust2, commodityId: 'cmd-potatoes',
      chamber: 'Chamber 3', bags: 10, rentType: 'Seasonal',
    } as never, userId);
    const { grn: hybridGrn } = await grnService.createGrn(facilityId, {
      grnNumber: '4001', date: new Date(), customerId: cust2, commodityId: 'cmd-onions',
      chamber: 'Chamber 4', bags: 25, bagType: 'Hybrid', rentType: 'Seasonal',
    } as never, userId);

    const beforeOut = await inventoryService.getCustomerStockSummary(facilityId, cust2);
    expect(beforeOut).toMatchObject({
      grnCount: 2,
      totalReceivedBags: 35,
      netDeliveredBags: 0,
      remainingBags: 35,
      remainingSmallBags: 0,
      remainingBigBags: 0,
    });

    await deliveryService.createDelivery(facilityId, { grnId: unverifiedGrn.id, smallBags: 3, bigBags: 1 }, userId);
    await deliveryService.createDelivery(facilityId, { grnId: hybridGrn.id, quantity: 5, bagType: 'Hybrid', bagCategory: 'Hybrid', bagPrice: 120 }, userId);

    const afterOut = await inventoryService.getCustomerStockSummary(facilityId, cust2);
    expect(afterOut).toMatchObject({
      totalReceivedBags: 35,
      netDeliveredBags: 9,
      remainingBags: 26,
      remainingSmallBags: 0,
      remainingBigBags: 0,
    });
  });
});
