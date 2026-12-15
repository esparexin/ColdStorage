import { commodityService } from '../modules/commodities/commodity.service.js';
import { grnService } from '../modules/grn/grn.service.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { resetAllFinancialCollections, seedCommodityWithRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Hybrid price ownership across physical movements', () => {
  useHistoricalTestingDates();
  const app = createApp();
  const facilityId = 'fac-calendar';
  const commodityId = 'cmd-calendar';
  let adminToken: string;
  let customerId: string;
  const post = (path: string) => request(app).post(`/api/facilities/${facilityId}/${path}`)
    .set('Authorization', `Bearer ${adminToken}`);

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await createAuthSeeder(config.jwtSecret)({
      userId: 'calendar-admin', username: 'calendar.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });
  afterAll(disconnectTestDatabase);
  afterEach(() => { vi.useRealTimers(); });
  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'CAL', name: 'Calendar Storage' });
    customerId = await seedCustomer({ facilityId, name: 'Seller' });
  });

  const today = new Date('2026-12-14T07:00:00Z');
  async function inward(bags = 100, number = '0410') {
    const response = await post('grns').send({
      commodityId, customerId, chamber: 'CH-01', rentType: 'Monthly', bags, date: today, grnNumber: number,
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.grn.id as string;
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: today });
    await seedCommodityWithRates({
      id: commodityId, name: 'Potato', seasonDuration: 'Seasonal_3M',
      hamaliApplicable: true, hamaliRate: 5, monthly: { small: 21, big: 31 }, seasonal: { small: 75, big: 80 },
    });
  });

  async function snapshot() {
    return {
      stock: await GrnModel.find({ facilityId }).sort({ id: 1 }).lean(),
      ledger: await InventoryTransactionModel.countDocuments({ facilityId }),
      movements: await InternalMovementModel.countDocuments({ facilityId }),
      bills: await DeliveryChallanModel.find({ facilityId }).lean(),
      payments: await RentPaymentModel.find({ facilityId }).lean(),
    };
  }

  const repack = (grnId: string, repackedQuantity: number, repackBagPrice?: number) =>
    post('internal-movements/repack').send({
      grnId, resultingBagType: 'Hybrid', remarks: 'Physical repack', repackedQuantity, repackBagPrice,
    });

  const transfer = (grnId: string, newCustomerId: string, sourceQuantity: number, physical: boolean) =>
    post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId, movementDate: today, sourceBagCategory: 'Hybrid', sourceQuantity,
      paymentDecision: 'AGREED_PENDING', remarks: 'Transfer', isRepackSelected: physical,
      ...(physical ? { destinationChamber: 'CH-01', resultingBagType: 'Hybrid', repackedQuantity: 90, repackBagPrice: 40 } : { sourceBagPrice: 999 }),
    });

  const merge = (targetGrnId: string, source: string, physical: boolean) => post('internal-movements/merge').send({
    targetGrnId, sourceGrnIds: [source], movementDate: today, destinationChamber: 'CH-01',
    remarks: 'Hybrid merge', targetBagType: 'Hybrid', targetQuantity: 50, sourceBagCategory: 'Hybrid', sourceQuantity: 50,
    isRepackSelected: physical, idempotencyKey: 'hybrid-merge-unique-key',
    ...(physical ? { repackedBagCount: 90, repackBagPrice: 40 } : { targetBagPrice: 999, sourceBagPrice: 999 }),
  });

  it.each(['sorting', 'transfer', 'merge'])('%s binds the final price to exactly 90 resulting bags', async kind => {
    const grnId = await inward(kind === 'merge' ? 50 : 100);
    const buyer = await seedCustomer({ id: 'buyer', facilityId, name: 'Buyer' });
    const result = kind === 'sorting' ? await repack(grnId, 90, 40)
      : kind === 'transfer' ? await transfer(grnId, buyer, 100, true) : await merge(grnId, await inward(50, '0411'), true);
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    const lot = await GrnModel.findOne({ id: grnId }).lean().orFail();
    expect(lot).toMatchObject({ bagPrice: 40, bags: 90, bagType: 'Hybrid', smallBagPrice: null, bigBagPrice: null });
    expect(lot.activeMovementId).toBe(result.body.movement.id);
    if (kind === 'transfer') expect(lot.customerId).toBe(buyer);
    expect(await DeliveryChallanModel.countDocuments({ facilityId, rentCharge: { $gt: 0 } })).toBe(0);
    for (const [quantity, amount, remaining] of [[20, 800, 70], [30, 1200, 40], [40, 1600, 0]]) {
      if (quantity === 30) await commodityService.updateCommodity(commodityId, { hamaliRate: 8, effectiveFrom: today });
      const out = await post('deliveries').send({ grnId, date: today, quantity, bagCategory: 'Hybrid',
        vehicleNumber: 'AP 26 TA 1234', gpNumber: 'GP-' + quantity, driverName: 'Ramu' });
      expect(out.status, JSON.stringify(out.body)).toBe(201);
      expect(out.body.delivery).toMatchObject({ bagPrice: 40, rentCharge: amount, billedHamaliAmount: (quantity === 20 ? 5 : 8) * quantity });
      expect((await grnService.getGrnById(grnId))?.closingBags).toBe(remaining);
    }
  });

  it('rolls back invalid repacks, reprices new stock and retains its price on ownership-only transfer', async () => {
    const id = await inward();
    const buyer = await seedCustomer({ id: 'buyer', facilityId, name: 'Buyer' });
    const before = await snapshot();
    expect((await repack(id, 90)).status).toBeGreaterThanOrEqual(400);
    expect(await snapshot()).toEqual(before);
    expect((await repack(id, 90, 40)).status).toBe(200);
    expect((await repack(id, 85, 45)).status).toBe(200);
    const stock = await GrnModel.findOne({ id }).lean().orFail();
    expect(stock.bagPrice).toBe(45);
    const result = await transfer(id, buyer, 85, false);
    expect(result.status, result.body.error).toBe(200);
    expect(await GrnModel.findOne({ id }).lean()).toMatchObject({ bagPrice: 45, activeMovementId: stock.activeMovementId });
  });

  it('rolls back a late merge failure and leaves unpriced stock unpriced on retry', async () => {
    const id = await inward(50);
    const source = await inward(50, '0411');
    const before = await snapshot();
    const fail = vi.spyOn(InternalMovementModel, 'create').mockRejectedValueOnce(new Error('Late merge failure'));
    try {
      expect((await merge(id, source, false)).status).toBeGreaterThanOrEqual(400);
      expect(fail).toHaveBeenCalledOnce();
    } finally { fail.mockRestore(); }
    expect(await snapshot()).toEqual(before);
    for (let i = 0; i < 2; i++) {
      const result = await merge(id, source, false);
      expect(result.status, result.body.error).toBe(200);
      expect(result.body.targetGrn).toMatchObject({ bags: 100 });
    }
    expect((await GrnModel.findOne({ id }).lean().orFail()).bagPrice).toBeNull();
    expect(await DeliveryChallanModel.countDocuments({ facilityId, rentCharge: { $gt: 0 } })).toBe(0);
  });
});
