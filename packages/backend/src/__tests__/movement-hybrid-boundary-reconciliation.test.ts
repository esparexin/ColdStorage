import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-hyb-boundary-reconcile';

describe('Real API: completedRentThrough boundary, deduplication, and legacy historical Hybrid preservation', () => {
  useHistoricalTestingDates();

  let token: string;
  let customerA: string;
  let customerB: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token } = await seedAuth({
      userId: 'usr-hyb-boundary', username: 'hyb.boundary', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('rentextensions').deleteMany({});
    await seedFacility({ id: facilityId, code: 'HBR', name: 'Boundary Facility' });
    customerA = await seedCustomer({ id: 'cust-hbr-a', facilityId, name: 'Farmer Rao' });
    customerB = await seedCustomer({ id: 'cust-hbr-b', facilityId, name: 'Trader Devi' });
    const cmd = await CommodityModel.create({
      id: 'cmd-hbr-mirchi', name: 'Mirchi HBR', normalizedName: 'mirchi hbr',
      isActive: true, isHamaliApplicable: true, hamaliRate: 25,
    });
    commodityId = cmd.id;
    await CommodityRateModel.create([
      { id: 'cr-hbr-s', commodityId, rentType: 'Seasonal', smallRate: 135, bigRate: 225, isActive: true, effectiveFrom: new Date('2023-01-01'), hamaliSnapshot: 25 },
      { id: 'cr-hbr-m', commodityId, rentType: 'Monthly', smallRate: 40, bigRate: 60, isActive: true, effectiveFrom: new Date('2023-01-01'), hamaliSnapshot: 25 },
    ]);
  });

  it('does not advance completedRentThrough on same-period transfer when zero periods settled and avoids duplicate billing', async () => {
    const grnId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Rao', commodityId, commodityName: 'Mirchi HBR',
      chamber: 'CH-1', bags: 20, smallBags: 20, bigBags: 0, bagType: 'S/B', rentType: 'Seasonal',
      rentAmount: 0, smallBagPrice: 135, bigBagPrice: 225, grnNumber: 'HBR-001', date: new Date('2026-04-01'),
    });

    const trf1 = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        grnId, newCustomerId: customerB, movementDate: new Date('2026-06-15'),
        confirmedSmallBags: 20, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Same season transfer',
      }).expect(200);

    expect(trf1.body.grn.completedRentThrough).toBeUndefined();
    expect(await DeliveryChallanModel.countDocuments({ facilityId, grnId })).toBe(0);

    const movDoc = await InternalMovementModel.findOne({ facilityId, grnId }).lean();
    expect(movDoc?.sourceBagCategory).toBe('S/B');
    expect(movDoc?.sourceBagPrice).toBeUndefined();
    expect(movDoc?.sourceSeasonalBagPrice).toBeUndefined();
    expect(movDoc?.sourceMonthlyBagPrice).toBeUndefined();

    // Repack without payment/completed season still leaves completedRentThrough unset, while settling completed season next year advances it once.
    const nextYearTrf = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        grnId, newCustomerId: customerA, movementDate: new Date('2026-08-10'),
        confirmedSmallBags: 20, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Second same-season transfer',
      }).expect(200);
    expect(nextYearTrf.body.grn.completedRentThrough).toBeUndefined();
    expect(await DeliveryChallanModel.countDocuments({ facilityId, grnId })).toBe(0);

    const summary = await request(app)
      .get(`/api/facilities/${facilityId}/rent/grn/${grnId}`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(summary.body).toMatchObject({ totalDue: 0, totalPaid: 0, remainingBalance: 0 });
  });

  it('settles unpaid historical Hybrid storage once across transfer + merge, deduplicates obligation, and preserves existing bills/payments', async () => {
    const legacyGrnId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Rao', commodityId, commodityName: 'Mirchi HBR',
      chamber: 'CH-1', bags: 100, smallBags: 100, bigBags: 0, bagType: 'Hybrid', bagPrice: 110,
      rentType: 'Seasonal', rentAmount: 0, grnNumber: 'HBR-4000', date: new Date('2024-03-01'),
    });
    await GrnModel.updateOne({ id: legacyGrnId }, {
      $set: { hamaliRate: 25, hybridRenewals: [{ start: '2025-03-01', rate: 110, hamaliRate: 25, confirmedBy: 'legacy-op', confirmedAt: new Date('2025-03-01') }] },
    });

    const trfRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        grnId: legacyGrnId, newCustomerId: customerB, movementDate: new Date('2026-10-23'),
        sourceBagCategory: 'Hybrid', sourceQuantity: 100, sourceBagPrice: 999,
        paymentDecision: 'AGREED_PENDING', remarks: 'Historical Hybrid transfer without repack',
      }).expect(200);

    expect(trfRes.body.grn.bagPrice).toBe(110);
    expect(new Date(trfRes.body.grn.completedRentThrough).toISOString().slice(0, 10)).toBe('2026-10-23');

    const trfBills = await DeliveryChallanModel.find({ facilityId, grnId: legacyGrnId }).lean();
    expect(trfBills).toHaveLength(1);
    expect(trfBills[0]).toMatchObject({ rentCharge: 51000, billedHamaliAmount: 0, billScope: 'PRIOR_STOCK' });

    const payRes = await request(app)
      .post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        grnId: legacyGrnId, deliveryId: trfBills[0].id, amountPaid: 3000,
        paymentMode: 'Cash', paymentDate: new Date('2026-10-25'),
      }).expect(201);

    const savedPayment = await RentPaymentModel.findOne({ id: payRes.body.payment.id }).lean();

    const targetGrnId = await seedGrn({
      facilityId, customerId: customerB, customerName: 'Trader Devi', commodityId, commodityName: 'Mirchi HBR',
      chamber: 'CH-2', bags: 50, smallBags: 50, bigBags: 0, bagType: 'Hybrid', bagPrice: 120,
      rentType: 'Seasonal', rentAmount: 0, grnNumber: 'HBR-4001', date: new Date('2026-04-01'),
    });
    await GrnModel.updateOne({ id: targetGrnId }, { $set: { hamaliRate: 25 } });

    const mergeRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        targetGrnId, sourceGrnIds: [legacyGrnId], movementDate: new Date('2026-11-15'),
        remarks: 'Merge settled historical Hybrid into target without repack',
        sourceBagCategory: 'Hybrid', sourceQuantity: 100,
        targetBagType: 'Hybrid', targetQuantity: 50, targetBagPrice: 999,
      }).expect(200);

    expect(mergeRes.body.targetGrn.bagPrice).toBe(120);
    expect(mergeRes.body.targetGrn.completedRentThrough).toBeUndefined();
    expect(await DeliveryChallanModel.find({ facilityId, grnId: legacyGrnId }).lean()).toHaveLength(1);
    expect(await DeliveryChallanModel.countDocuments({ facilityId, grnId: targetGrnId })).toBe(0);
    expect(await RentPaymentModel.findOne({ id: savedPayment!.id }).lean()).toEqual(savedPayment);

    const srcSummary = await request(app)
      .get(`/api/facilities/${facilityId}/rent/grn/${legacyGrnId}`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(srcSummary.body).toMatchObject({ totalDue: 51000, totalPaid: 3000, remainingBalance: 48000 });
  });
});
