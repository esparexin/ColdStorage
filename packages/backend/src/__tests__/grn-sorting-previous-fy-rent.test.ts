import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { RentExtensionModel } from '../database/models/rent-extension.model.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-sort-prev-fy';

describe('GRN Sorting & Repacking — Previous FY Rent Treatment', () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-prev-fy-admin',
      username: 'prev.fy.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('rentextensions').deleteMany({});
    await mongoose.connection.collection('deliverychallans').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'PFY', name: 'Previous FY Facility' });
    customerId = await seedCustomer({ id: 'cust-pfy-1', facilityId, name: 'Farmer Gopal' });
    const cmd = await CommodityModel.create({
      id: 'cmd-potato-pfy',
      name: 'Potato',
      normalizedName: 'potato',
      isActive: true,
      isHamaliApplicable: true,
      hamaliRate: 4,
    });
    commodityId = cmd.id;
  });

  it('calculates and settles eligible completed subscriptions while excluding active season upon sorting', async () => {
    // GRN from previous season (2025-05-15 in Season 2025)
    const prevYearDate = new Date('2025-05-15T10:00:00.000Z');
    const grnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Potato', chamber: 'CH-01', bags: 100, bagType: 'S/B',
      smallBags: 60, bigBags: 40, smallBagPrice: 45, bigBagPrice: 45,
      rentType: 'Seasonal', rentAmount: 4500, grnNumber: 'GRN-25-26-0045',
      date: prevYearDate, inwardReceiptNumber: 'RCPT-25-26-0045',
    });

    // 1. Sorting Step: confirm lot details and settle completed season dues
    const sortRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId,
        confirmedBagType: 'S/B',
        confirmedBags: 100,
        confirmedSmallBags: 60,
        confirmedBigBags: 40,
        totalBagsWeight: 5000,
        paymentMode: 'Cash',
      });

    expect(sortRes.status).toBe(200);
    expect(sortRes.body.success).toBe(true);
    expect(sortRes.body.isSortingComplete).toBe(true);
    // Season 2025 upfront net rent (4500) + Inward Hamali (400) + Jan 2026 net (4100) + Feb 2026 net (4100) = 13100
    // Active running subscription (Season 2026) is strictly excluded!
    expect(sortRes.body.billedAmount).toBe(13100);
    expect(sortRes.body.deliveryId).toMatch(/^del-srt-/);
    expect(sortRes.body.challanNumber).toBeDefined();
    expect(sortRes.body.receiptNumber).toBeDefined();

    // Verify RentExtensionModel rows persisted and del-srt- challan linked to payment
    const exts = await RentExtensionModel.find({ facilityId, grnId }).lean().exec();
    expect(exts.length).toBeGreaterThanOrEqual(2);
    const srtChallan = await DeliveryChallanModel.findOne({ id: sortRes.body.deliveryId }).lean().exec();
    expect(srtChallan?.rentCharge).toBe(13100);

    // Verify completed subscription rent obligation matches billedAmount 1:1 (13100 === 13100)
    const rentSummary = await rentService.getRentSummary(facilityId, grnId);
    expect(rentSummary.rentAmount).toBe(4500);
    expect(rentSummary.totalDue).toBe(13100);
    expect(rentSummary.totalPaid).toBe(13100);
    expect(rentSummary.remainingBalance).toBe(0);
    expect(rentSummary.paymentStatus).toBe('Settled');

    // 2. Repacking Step: repack into 100 bags with 1:1 preservation (60 small + 40 big)
    const repackRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId,
        resultingBagType: 'S/B',
        destinationChamber: 'CH-01',
        repackedSmallBags: 60,
        repackedBigBags: 40,
        referenceWeight: 5000,
        remarks: 'Repacked previous-season stock with 1:1 preservation',
      });

    expect(repackRes.status).toBe(200);
    expect(repackRes.body.success).toBe(true);
    expect(repackRes.body.repackVariance).toBe(0);
    // New Hamali charges calculated for current repacking activity: 100 repacked bags * 4 = 400
    expect(repackRes.body.hamaliCharge).toBe(400);

    // Verify movement financialSnapshot captures Step 1 settled (13100) + Step 2 unpaid del-rpk- (400) with zero duplicate Season 2026 or Hamali bill in del-rpk-old-
    const movement = await InternalMovementModel.findOne({ targetGrnId: grnId, movementType: 'REPACK' }).lean().exec();
    expect(movement?.financialSnapshot.remainingBalance).toBe(400);
    expect(movement?.financialSnapshot.totalPaid).toBe(13100);
    expect(movement?.financialSnapshot.paymentStatus).toBe('Not Settled');
    expect(movement?.financialSnapshot.hamaliAmount).toBe(400);
  });

  it('issues unsettled del-srt- bill without Cash Memo on At-Outward (rentAmount=0) previous FY lot using inclusive Season 1 SSOT', async () => {
    const prevYearDate = new Date('2025-05-15T10:00:00.000Z');
    const grnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Potato', chamber: 'CH-01', bags: 100, bagType: 'S/B',
      smallBags: 60, bigBags: 40, smallBagPrice: 45, bigBagPrice: 45,
      rentType: 'Seasonal', rentAmount: 0, grnNumber: 'GRN-25-26-0046',
      date: prevYearDate, inwardReceiptNumber: 'RCPT-25-26-0046',
    });

    const sortRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId,
        confirmedBagType: 'S/B',
        confirmedBags: 100,
        confirmedSmallBags: 60,
        confirmedBigBags: 40,
        paymentDecision: 'AGREED_PENDING',
      });

    expect(sortRes.status).toBe(200);
    // At-Outward inclusive SSOT: Season 2025 (4500 inclusive of 400 hamali) + Jan 2026 net (4100) + Feb 2026 net (4100) = 12700
    expect(sortRes.body.billedAmount).toBe(12700);
    expect(sortRes.body.deliveryId).toMatch(/^del-srt-/);
    expect(sortRes.body.receiptNumber).toBeUndefined();

    const rentSummary = await rentService.getRentSummary(facilityId, grnId);
    expect(rentSummary.totalDue).toBe(12700);
    expect(rentSummary.totalPaid).toBe(0);
    expect(rentSummary.remainingBalance).toBe(12700);
    expect(rentSummary.paymentStatus).toBe('Not Settled');
  });
});
