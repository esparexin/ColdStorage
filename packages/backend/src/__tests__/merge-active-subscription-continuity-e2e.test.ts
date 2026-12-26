import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { grnService } from '../modules/grn/grn.service.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-merge-continuity-e2e';
const USER_ID = 'usr-merge-e2e-admin';

describe('Merge into Existing GRN - Active Subscription Continuity E2E', () => {
  useHistoricalTestingDates();
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: USER_ID,
      username: 'continuity.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await seedFacility({ id: facilityId, code: 'MCE', name: 'Merge Continuity Facility' });
    customerId = await seedCustomer({ id: 'cust-kalyan', facilityId, name: 'Kalyan' });

    const commodity = await CommodityModel.create({
      id: 'cmd-mirchi',
      name: 'Mirchi',
      normalizedName: 'mirchi',
      isActive: true,
      isHamaliApplicable: true,
      hamaliRate: 25,
    });
    commodityId = commodity.id;

    await CommodityRateModel.create([
      { id: 'crt-mirchi-s', commodityId, rentType: 'Seasonal', effectiveFrom: new Date('2024-01-01'), smallRate: 125, bigRate: 205, isActive: true },
      { id: 'crt-mirchi-m', commodityId, rentType: 'Monthly', effectiveFrom: new Date('2024-01-01'), smallRate: 15, bigRate: 25, isActive: true },
    ]);
  });

  it('preserves active Season 2026 subscription, charges 0 storage rent at merge, and covers repacked bags into outward delivery', async () => {
    // 1. Target GRN #0004: Inward Season 2026, 8 bags, ₹1,000 active storage rent, ₹200 Hamali
    const targetGrnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Kalyan',
      commodityId,
      commodityName: 'Mirchi',
      chamber: 'A-01,09',
      bags: 8,
      bagType: 'S+B',
      smallBags: 4,
      bigBags: 4,
      rentType: 'Seasonal',
      rentAmount: 1000,
      date: new Date('2026-03-15T00:00:00Z'),
      grnNumber: 'GRN-0004',
    });

    // 2. Source GRNs: 30 bags total (GRN #0002, GRN #0003, GRN #0001)
    const sourceGrn1 = await seedGrn({
      facilityId, customerId, customerName: 'Kalyan', commodityId, commodityName: 'Mirchi',
      chamber: 'A-01,09', bags: 8, bagType: 'S+B', smallBags: 8, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 800, date: new Date('2024-03-10T00:00:00Z'), grnNumber: 'GRN-0002',
    });
    const sourceGrn2 = await seedGrn({
      facilityId, customerId, customerName: 'Kalyan', commodityId, commodityName: 'Mirchi',
      chamber: 'A-01,09', bags: 10, bagType: 'S+B', smallBags: 2, bigBags: 8,
      rentType: 'Seasonal', rentAmount: 1200, date: new Date('2024-03-10T00:00:00Z'), grnNumber: 'GRN-0003',
    });
    const sourceGrn3 = await seedGrn({
      facilityId, customerId, customerName: 'Kalyan', commodityId, commodityName: 'Mirchi',
      chamber: 'A-01,09', bags: 12, bagType: 'S+B', smallBags: 10, bigBags: 2,
      rentType: 'Seasonal', rentAmount: 1500, date: new Date('2024-03-10T00:00:00Z'), grnNumber: 'GRN-0001',
    });

    // Verify initial rent summary for Target GRN #0004 before merge
    const targetSummaryBefore = await rentService.getRentSummary(facilityId, targetGrnId);
    expect(targetSummaryBefore.rentAmount).toBe(1000);
    expect(targetSummaryBefore.remainingBags).toBe(8);

    // 3. Execute Merge into Target GRN #0004 with 30 repacked bags on 2026-10-31
    const moveDate = new Date('2026-10-31T00:00:00Z');
    const mergeRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId,
        sourceGrnIds: [sourceGrn1, sourceGrn2, sourceGrn3],
        destinationChamber: 'A-01,09',
        movementDate: moveDate,
        isRepackSelected: true,
        repackedSmallBags: 20,
        repackedBigBags: 10,
        remarks: 'Stock consolidation / Re-bagging lot',
      });

    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.success).toBe(true);

    // Active storage is recorded separately from the original obligation.
    const updatedTarget = await GrnModel.findOne({ id: targetGrnId, facilityId }).lean().exec();
    expect(updatedTarget).not.toBeNull();
    expect(updatedTarget?.status).toBe('OPEN');
    expect(updatedTarget).toMatchObject({ rentAmount: 1000, activeNetRent: 3800 });
    expect(updatedTarget?.date.toISOString()).toBe(new Date('2026-03-15T00:00:00Z').toISOString()); // Original inward date preserved
    expect(updatedTarget?.mergedAt).not.toBeNull(); // Audit timestamp recorded
    expect(updatedTarget?.bags).toBe(30); // 30 confirmed repacked bags (target old stock closed to 0 per zero-inward rule)
    expect(updatedTarget?.smallBags).toBe(20);
    expect(updatedTarget?.bigBags).toBe(10);

    expect(mergeRes.body.movement.hamaliCharge).toBe(0);
    expect(mergeRes.body.movement.hamaliBags).toBe(30);
    expect(mergeRes.body.movement.hamaliRate).toBe(25);

    // Verification 4: All source GRNs are closed
    const sources = await GrnModel.find({ id: { $in: [sourceGrn1, sourceGrn2, sourceGrn3] } }).lean().exec();
    expect(sources.every((s) => s.status === 'CLOSED')).toBe(true);
    expect(sources.every((s) => s.mergedIntoGrnId === targetGrnId)).toBe(true);

    const targetSummaryAfter = await rentService.getRentSummary(facilityId, targetGrnId);
    expect(targetSummaryAfter.rentAmount).toBe(1000);
    expect(targetSummaryAfter.remainingBags).toBe(30);
    expect(targetSummaryAfter.deliveryBills ?? []).toHaveLength(0);

    // 5. Subsequent Outward Delivery: Deliver 10 repacked bags (6 small, 4 big) on 2026-11-01
    const { delivery } = await deliveryService.createDelivery(
      facilityId,
      {
        grnId: targetGrnId,
        smallBags: 6,
        bigBags: 4,
        bagCategory: 'Small & Big',
        date: new Date('2026-11-01T00:00:00Z'),
        remarks: 'Partial delivery of consolidated stock',
      },
      USER_ID,
    );

    expect(delivery).not.toBeNull();
    expect(delivery.smallBags + delivery.bigBags).toBe(10);

    // Verification 5 & 6: Outward delivery calculates rent under Season 2026 terms, closing bags = 20, no duplicate bills
    const postDeliverySummary = await rentService.getRentSummary(facilityId, targetGrnId);
    expect(postDeliverySummary.remainingBags).toBe(20);
    expect(postDeliverySummary.deliveredBags).toBe(10);
    expect(delivery).toMatchObject({ rentCharge: 1570, billedHamaliAmount: 250 });
    expect(postDeliverySummary.rentAmount).toBe(1000);
    expect(postDeliverySummary.totalDue).toBe(1570);
    expect((await GrnModel.findOne({ id: targetGrnId }))?.activeNetRent).toBe(2480);
  });

  afterEach(() => { vi.useRealTimers(); });

  it('preserves the paid completed bill through transfer, merge, final dispatch and closure', async () => {
    const date = new Date('2026-06-15T08:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], now: date });
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 4 } });
    await seedControllerRates(commodityId, { small: 50, big: 80 }, { small: 10, big: 15 });
    const lot = {
      facilityId, commodityId, commodityName: 'Mirchi', chamber: 'CH-01', bagType: 'S/B' as const,
      rentType: 'Seasonal' as const, rentAmount: 0, smallBagPrice: 50, bigBagPrice: 80,
    };
    const grnId = await seedGrn({ ...lot, customerId, customerName: 'Kalyan', bags: 100,
      smallBags: 60, bigBags: 40, date: new Date('2025-04-10'), grnNumber: '0201' });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 4, hamaliAmount: 0, activeHamaliRate: 4 } });
    const post = (path: string) => request(app).post(`/api/facilities/${facilityId}/${path}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const confirmation = { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 };
    await post('internal-movements/sort').send(confirmation).expect(404);
    expect(await GrnModel.findOne({ id: grnId }).lean()).toMatchObject({ bags: 100, smallBags: 60, bigBags: 40 });
    expect(await RentPaymentModel.countDocuments({ grnId })).toBe(0);
    expect(await DeliveryChallanModel.countDocuments({ grnId })).toBe(0);
    const repack = await post('internal-movements/repack').send({
      grnId, confirmation, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 35,
      remarks: 'Sort and repack once',
    }).expect(200);
    expect(repack.body.grn).toMatchObject({ bags: 95, activeNetRent: null, rentAmount: 0 });
    expect((await grnService.getGrnById(grnId))?.activeNetRent).toBe(5420);
    const bill = await DeliveryChallanModel.findOne({ grnId }).lean();
    // 60 × 46 + 40 × 76 for the season, then two months at 60 × 6 + 40 × 11.
    expect(bill).toMatchObject({ billScope: 'PRIOR_STOCK', rentCharge: 7400, billedHamaliAmount: 0 });
    await post('rent/collect').send({ grnId, deliveryId: bill!.id, amountPaid: 7400, paymentMode: 'Cash', paymentDate: date }).expect(201);
    const payment = await RentPaymentModel.findOne({ grnId }).lean();
    expect(payment).toMatchObject({ deliveryId: bill!.id, amountPaid: 7400 });
    const newCustomerId = await seedCustomer({ facilityId, name: 'Buyer' });
    const transfer = await post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId, confirmedSmallBags: 60, confirmedBigBags: 35,
      movementDate: date, paymentDecision: 'AGREED_PENDING', remarks: 'Transfer active lot',
    }).expect(200);
    expect(transfer.body.grn).toMatchObject({ activeNetRent: 5420, rentAmount: 0, customerId: newCustomerId });
    const targetGrnId = await seedGrn({ ...lot, customerId: newCustomerId, customerName: 'Buyer', bags: 5,
      smallBags: 5, bigBags: 0, date: new Date('2026-04-10'), grnNumber: '0202' });
    const merged = await post('internal-movements/merge').send({
      targetGrnId, sourceGrnIds: [grnId], movementDate: date, destinationChamber: 'CH-01', remarks: 'Combine active lots',
    }).expect(200);
    expect(merged.body.targetGrn).toMatchObject({ activeNetRent: 5650, bags: 100, rentAmount: 0 });
    expect(await DeliveryChallanModel.countDocuments({ facilityId })).toBe(1);
    const out = await post('deliveries').send({
      grnId: targetGrnId, date, smallBags: 65, bigBags: 35, gpNumber: 'GP-TEST',
      vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu', paymentAmount: 6050, paymentMode: 'Cash',
    }).expect(201);
    expect(out.body.delivery).toMatchObject({ rentCharge: 6050, billedHamaliAmount: 400, billedNetRentAmount: 5650 });
    expect(await GrnModel.countDocuments({ facilityId, status: 'CLOSED', activeNetRent: 0 })).toBe(2);
    expect(await DeliveryChallanModel.findOne({ id: bill!.id }).lean()).toEqual(bill);
    expect(await RentPaymentModel.findOne({ id: payment!.id }).lean()).toEqual(payment);
  });
});
