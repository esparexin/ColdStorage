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

describe('Hybrid completed rent on internal movements', () => {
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
  async function inward(rentType: string, start: string, numbers = ['0410'], cmdId = commodityId) {
    const date = new Date(start + 'T07:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], now: date });
    await seedCommodityWithRates({
      id: cmdId, name: `Potato-${cmdId}`, seasonDuration: rentType === 'Seasonal' ? 'Seasonal' : 'Seasonal_3M',
      hamaliApplicable: true, hamaliRate: 5, monthly: { small: 21, big: 31 }, seasonal: { small: 75, big: 80 },
    });
    const ids: string[] = [];
    for (const grnNumber of numbers) {
      const { body, status } = await post('grns').send({
        commodityId: cmdId, customerId, chamber: 'CH-01', bagType: 'S/B', rentType, bags: 12,
        date, grnNumber, smallBags: 12, bigBags: 0,
      });
      expect(status, body.error).toBe(201);
      const rpk = await post('internal-movements/repack').send({
        grnId: body.grn.id, movementDate: date,
        confirmation: { grnId: body.grn.id, confirmedBagType: 'S/B', confirmedBags: 12, confirmedSmallBags: 12, confirmedBigBags: 0 },
        resultingBagType: 'Hybrid', repackedQuantity: 12, repackBagPrice: 25, remarks: 'Confirm Hybrid via repack',
      });
      expect(rpk.status, rpk.body.error).toBe(200);
      ids.push(body.grn.id);
    }
    vi.setSystemTime(today);
    return ids;
  }

  async function snapshot() {
    return {
      stock: await GrnModel.find({ facilityId }).sort({ id: 1 }).lean(),
      ledger: await InventoryTransactionModel.countDocuments({ facilityId }),
      movements: await InternalMovementModel.countDocuments({ facilityId }),
      bills: await DeliveryChallanModel.find({ facilityId }).lean(),
      payments: await RentPaymentModel.find({ facilityId }).lean(),
    };
  }

  it.each([
    ['Monthly', '2026-10-10'],
    ['Seasonal_3M', '2026-08-10'],
    ['Seasonal', '2026-01-10'],
  ])('%s settles unpaid Hybrid prior storage once without GRN-details confirmation and preserves running rate on Transfer Without Repacking', async (type, start) => {
    const [grnId] = await inward(type, start);
    const newCustomerId = await seedCustomer({ id: 'buyer', facilityId, name: 'Buyer' });
    const repack = (bags: number, rate: number) => post('internal-movements/repack').send({
      grnId, confirmation: { grnId, confirmedBagType: 'Hybrid', confirmedBags: bags },
      resultingBagType: 'Hybrid', remarks: 'Physical repack', repackedQuantity: bags - 1, repackBagPrice: rate,
    });
    const transfer = (sourceQuantity: number) => post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId, movementDate: today, sourceBagCategory: 'Hybrid', sourceQuantity,
      sourceBagPrice: 999, paymentDecision: 'AGREED_PENDING', remarks: 'Transfer without repack',
    });

    const r1 = await repack(12, 105);
    expect(r1.status, r1.body.error).toBe(200);
    expect(await grnService.getGrnById(grnId)).toMatchObject({ closingBags: 11, activeNetRent: 1100, bagPrice: 105 });

    const r2 = await repack(11, 105);
    expect(r2.status, r2.body.error).toBe(200);
    expect(await grnService.getGrnById(grnId)).toMatchObject({ closingBags: 10, activeNetRent: 1000, bagPrice: 105 });

    const t = await transfer(10);
    expect(t.status, t.body.error).toBe(200);
    expect(t.body.grn).toMatchObject({ activeNetRent: 1000, bagPrice: 105 });
    expect(await GrnModel.findOne({ id: grnId }).lean()).toMatchObject({ bagPrice: 105, completedRentThrough: today });
    expect(await DeliveryChallanModel.find({ grnId }).lean()).toMatchObject([
      { rentCharge: 240, billedHamaliAmount: 0, billScope: 'PRIOR_STOCK' },
    ]);
  });

  it('resolves unpaid completed Hybrid dues during Ownership Transfer and preserves rates during Merge Without Repacking', async () => {
    const [targetGrnId, source] = await inward('Monthly', '2026-10-10', ['0410', '0411']);
    const transfereeId = await seedCustomer({ id: 'buyer-unpaid', facilityId, name: 'Buyer Unpaid' });
    const [unpaidTransferId] = await inward('Seasonal', '2024-03-01', ['0412'], `${commodityId}-unpaid`);
    await GrnModel.updateOne({ id: unpaidTransferId }, { $set: { bagPrice: 110, smallBagPrice: 110, bigBagPrice: 110, completedRentThrough: undefined } });

    const transferUnpaid = await post('internal-movements/transfer-ownership').send({
      grnId: unpaidTransferId, newCustomerId: transfereeId, movementDate: today, sourceBagCategory: 'Hybrid',
      sourceQuantity: 12, sourceBagPrice: 999, paymentDecision: 'AGREED_PENDING', remarks: 'Unpaid Hybrid transfer',
    });
    expect(transferUnpaid.status, transferUnpaid.body.error).toBe(200);
    expect(transferUnpaid.body.grn.bagPrice).toBe(110);
    expect(await DeliveryChallanModel.find({ grnId: unpaidTransferId }).lean()).toMatchObject([
      { rentCharge: 1260, billedHamaliAmount: 0, billScope: 'PRIOR_STOCK' },
    ]);

    const merge = () => post('internal-movements/merge').send({
      targetGrnId, sourceGrnIds: [source], movementDate: today, destinationChamber: 'CH-01',
      remarks: 'Hybrid merge without repack', targetBagPrice: 888, targetBagType: 'Hybrid', targetQuantity: 12,
      sourceBagCategory: 'Hybrid', sourceQuantity: 12, sourceMonthlyBagPrice: 888,
      idempotencyKey: 'hybrid-merge-unique-key',
    });
    const before = await snapshot();
    const fail = vi.spyOn(InternalMovementModel, 'create').mockRejectedValueOnce(new Error('Late merge failure'));
    try {
      const failed = await merge();
      expect(fail).toHaveBeenCalledOnce();
      expect(failed.status).toBeGreaterThanOrEqual(400);
    } finally {
      fail.mockRestore();
    }
    expect(await snapshot()).toEqual(before);
    for (let i = 0; i < 2; i++) {
      const result = await merge();
      expect(result.status, result.body.error).toBe(200);
      expect(result.body.targetGrn).toMatchObject({ bags: 24, activeNetRent: 480, bagPrice: 25 });
    }
    const mergeBills = await DeliveryChallanModel.find({ facilityId, grnId: { $in: [source, targetGrnId] } }).lean();
    expect(mergeBills).toHaveLength(2);
    expect(mergeBills).toContainEqual(expect.objectContaining({ grnId: source, rentCharge: 240, billedHamaliAmount: 0 }));
    expect(mergeBills).toContainEqual(expect.objectContaining({ grnId: targetGrnId, rentCharge: 240, billedHamaliAmount: 0 }));
  });
});
