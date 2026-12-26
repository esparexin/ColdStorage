import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedChallan } from './helpers/master-data-fixtures.js';
import { connectRentSuite, disconnectRentSuite, resetRentCollections, seedRentScenario } from './helpers/rent-fixtures.js';

describe('Outward bill collection scope', () => {
  beforeAll(connectRentSuite);
  afterAll(disconnectRentSuite);

  it('settles a single bill or all pending Outward bills and preserves the allocation boundary', async () => {
    const app = createApp();
    const facilityId = 'fac-rent-scope-339';
    const userId = 'usr-rent-scope-339';
    await resetRentCollections({ facilityIds: [facilityId], userIds: [userId] });
    const scenario = await seedRentScenario({ facilityId, rentAmount: 0 });
    const { token } = await createAuthSeeder(config.jwtSecret)({
      userId, username: 'rent_scope_339', role: 'ADMIN', facilityIds: [facilityId],
    });
    const bills = [
      { id: 'del-339-first', challanNumber: 'CHL-339-0001', rentCharge: 305, date: new Date('2026-07-01'), gpNumber: 'GP-339-0001', billScope: 'OUTWARD' },
      { id: 'del-339-second', challanNumber: 'CHL-339-0002', rentCharge: 565, date: new Date('2026-07-03'), gpNumber: 'GP-339-0002', billScope: 'OUTWARD' },
      { id: 'del-339-third', challanNumber: 'CHL-339-0003', rentCharge: 125, date: new Date('2026-07-04'), gpNumber: 'GP-339-0003', billScope: 'OUTWARD' },
      { id: 'del-srt-339', challanNumber: 'CHL-339-0004', rentCharge: 700, date: new Date('2026-07-02'), gpNumber: null, billScope: 'MOVEMENT_SETTLEMENT' },
    ];
    for (const bill of bills) {
      await seedChallan({ ...scenario, id: bill.id, challanNumber: bill.challanNumber, smallBags: 5 });
      await DeliveryChallanModel.updateOne({ id: bill.id }, { $set: bill });
    }

    const collect = (payload: Record<string, unknown>) => request(app)
      .post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${token}`)
      .send({ grnId: scenario.grnId, paymentMode: 'Cash', paymentDate: new Date('2026-07-06'), ...payload });

    const [first, second, third, internal] = bills;
    expect((await collect({ deliveryId: first.id, amountPaid: 100 })).status).toBe(400);
    const single = { deliveryId: first.id, amountPaid: first.rentCharge, idempotencyKey: 'single-339' };
    const singleAttempts = await Promise.all([collect(single), collect(single)]);
    expect(singleAttempts.map((response) => response.status)).toEqual([201, 201]);
    expect(singleAttempts[0].body.payment.receiptNumber).toBe(singleAttempts[1].body.payment.receiptNumber);
    expect(singleAttempts[0].body.summary.remainingBags).toBeGreaterThan(0);

    const consolidated = { isConsolidated: true, amountPaid: second.rentCharge + third.rentCharge, idempotencyKey: 'consolidated-339' };
    expect((await collect({ ...consolidated, amountPaid: second.rentCharge })).status).toBe(400);
    expect((await collect(consolidated)).status).toBe(400);
    expect(await RentPaymentModel.countDocuments({ grnId: scenario.grnId })).toBe(1);

    await DeliveryChallanModel.updateOne({ id: internal.id }, { $set: { date: new Date('2026-07-05') } });
    const paid = await collect(consolidated);
    expect(paid.status).toBe(201);
    expect(paid.body.payment.amountPaid).toBe(690);
    expect((await collect(consolidated)).body.payment.receiptNumber).toBe(paid.body.payment.receiptNumber);
    expect((await collect({ ...consolidated, isConsolidated: false })).status).toBe(409);
    expect(await RentPaymentModel.countDocuments({ grnId: scenario.grnId })).toBe(2);
    expect(paid.body.summary.deliveryBills).toEqual(expect.arrayContaining([
      expect.objectContaining({ deliveryId: second.id, rentRemainingBalance: 0 }),
      expect.objectContaining({ deliveryId: third.id, rentRemainingBalance: 0 }),
      expect.objectContaining({ deliveryId: internal.id, rentRemainingBalance: 700 }),
    ]));

    const receipt = await request(app)
      .get(`/api/facilities/${facilityId}/rent/receipts/${paid.body.payment.receiptNumber}/print`)
      .set('Authorization', `Bearer ${token}`);
    expect(receipt.status).toBe(200);
    expect(receipt.text).toContain(second.challanNumber);
    expect(receipt.text).toContain(third.challanNumber);
    expect(receipt.text).not.toContain(first.challanNumber);
    expect(receipt.text).not.toContain(internal.challanNumber);
  });
});
