import { seedControllerRates } from './helpers/lifecycle-testkit.js';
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
    await seedControllerRates(commodityId, { small: 45, big: 45 }, { small: 45, big: 45 });
  });

  it('bills only the unbilled portion of prior periods and retains the stored obligation', async () => {
    // GRN from previous season (2025-05-15 in Season 2025)
    const prevYearDate = new Date('2025-05-15T10:00:00.000Z');
    const grnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Potato', chamber: 'CH-01', bags: 100, bagType: 'S/B',
      smallBags: 60, bigBags: 40, smallBagPrice: 45, bigBagPrice: 45,
      rentType: 'Seasonal', rentAmount: 4500, grnNumber: 'GRN-25-26-0045',
      date: prevYearDate, inwardReceiptNumber: 'RCPT-25-26-0045',
    });

    const repackRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 },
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
    expect(repackRes.body.hamaliCharge).toBe(0);
    expect(await RentExtensionModel.countDocuments({ grnId })).toBe(0);
    const bill = await DeliveryChallanModel.findOne({ grnId }).lean();
    expect(bill).toMatchObject({ billScope: 'PRIOR_STOCK', rentCharge: 7800, billedHamaliAmount: 0 });
    expect(await rentService.getRentSummary(facilityId, grnId)).toMatchObject({ totalDue: 12700, totalPaid: 0, remainingBalance: 12700 });
    const movement = await InternalMovementModel.findOne({ targetGrnId: grnId, movementType: 'REPACK' }).lean();
    expect(movement?.financialSnapshot).toMatchObject({ totalPaid: 0, remainingBalance: 12700, paymentStatus: 'Not Settled' });
  });

  it('bills completed net storage without a Cash Memo on a zero-base GRN', async () => {
    const prevYearDate = new Date('2025-05-15T10:00:00.000Z');
    const grnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Potato', chamber: 'CH-01', bags: 100, bagType: 'S/B',
      smallBags: 60, bigBags: 40, smallBagPrice: 45, bigBagPrice: 45,
      rentType: 'Seasonal', rentAmount: 0, grnNumber: 'GRN-25-26-0046',
      date: prevYearDate, inwardReceiptNumber: 'RCPT-25-26-0046',
    });

    const sortRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 }, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Final repack' });

    expect(sortRes.status).toBe(200);
    expect(sortRes.body.hamaliCharge).toBe(0);
    expect(sortRes.body.repackDeliveryId).toMatch(/^del-rpk-old-/);
    expect(sortRes.body.receiptNumber).toBeUndefined();

    const rentSummary = await rentService.getRentSummary(facilityId, grnId);
    expect(rentSummary.totalDue).toBe(12300);
    expect(rentSummary.totalPaid).toBe(0);
    expect(rentSummary.remainingBalance).toBe(12300);
    expect(rentSummary.paymentStatus).toBe('Not Settled');
  });
});
