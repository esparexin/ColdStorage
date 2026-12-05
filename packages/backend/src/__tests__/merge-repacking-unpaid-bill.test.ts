import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-merge-repack-unpaid';

describe('Merge Repacking Unpaid Receivable Bill on Target GRN', () => {
  let adminToken: string;
  let customerTargetId: string;
  let customerSourceId: string;
  let commodityId: string;

  useHistoricalTestingDates();

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-repack-unpaid-admin', username: 'repack.unpaid.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await seedOrganizationSettings();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'MRPU', name: 'Merge Repack Unpaid Facility' });
    customerTargetId = await seedCustomer({ id: 'cust-mrpu-tgt', facilityId, name: 'Target Farmer' });
    customerSourceId = await seedCustomer({ id: 'cust-mrpu-src', facilityId, name: 'Source Farmer' });
    const commodity = await CommodityModel.create({
      id: 'cmd-mrpu-mirchi', name: 'Mirchi', normalizedName: 'mirchi',
      isHamaliApplicable: true, hamaliRate: 25, isActive: true,
    });
    commodityId = commodity.id;
    await seedControllerRates(commodityId, { small: 125, big: 205 }, { small: 30, big: 40 });
  });

  it('creates an unpaid Repacking bill on zero-rent Target GRN without marking Source or Target as paid', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId: customerTargetId, customerName: 'Target Farmer', commodityId, commodityName: 'Mirchi',
      chamber: 'B4-10,11', bags: 71, bagType: 'S/B', smallBags: 71, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 0, grnNumber: '3826', date: new Date('2026-05-08'),
    });
    await GrnModel.updateOne({ id: targetGrnId }, { $set: { hamaliRate: 25, hamaliAmount: 1775 } });

    const sourceGrnId = await seedGrn({
      facilityId, customerId: customerSourceId, customerName: 'Source Farmer', commodityId, commodityName: 'Mirchi',
      chamber: '2', bags: 2, bagType: 'S/B', smallBags: 2, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 0, grnNumber: '5014', date: new Date('2024-01-30'),
    });

    const mergeRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [sourceGrnId], movementDate: new Date('2026-12-01'),
        isRepackSelected: true, repackedSmallBags: 2, repackedBigBags: 18,
        destinationChamber: 'A-01,09', remarks: 'Repacking during merge without collecting payment',
      });

    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.payment).toBeUndefined();
    expect(await RentPaymentModel.countDocuments({ facilityId }).exec()).toBe(0);
    expect(mergeRes.body.movement.financialSnapshot.totalPaid).toBe(0);
    // Target GRN: Old-Bags unbilled Hamali (71*25=1775) + New Repacked Net Rent (2*100 + 18*180=3440) + Repacking Bill (20*25=500) = 5715
    expect(mergeRes.body.movement.financialSnapshot.remainingBalance).toBe(5715);
    expect(mergeRes.body.movement.financialSnapshot.paymentStatus).toBe('Not Settled');

    const targetDoc = await GrnModel.findOne({ id: targetGrnId }).lean().exec();
    expect(targetDoc?.hamaliAmount).toBe(0);
    expect(targetDoc?.rentAmount).toBe(3440);

    const oldBagsChallan = await DeliveryChallanModel.findOne({ facilityId, grnId: targetGrnId, id: /^del-rpk-old-/ }).lean().exec();
    expect(oldBagsChallan).toBeDefined();
    expect(oldBagsChallan?.rentCharge).toBe(1775);

    const repackChallan = await DeliveryChallanModel.findOne({ facilityId, grnId: targetGrnId, id: /^del-rpk-(?!old-)/ }).lean().exec();
    expect(repackChallan).toBeDefined();
    expect(repackChallan?.rentCharge).toBe(500);
    expect(repackChallan?.remarks).toContain('Repacking');

    const sourceSummary = await rentService.getRentSummary(facilityId, sourceGrnId);
    expect(sourceSummary.totalPaid).toBe(0);
    expect(sourceSummary.remainingBalance).toBe(810);
    expect(sourceSummary.paymentStatus).toBe('Not Settled');

    const targetSummary = await rentService.getRentSummary(facilityId, targetGrnId);
    expect(targetSummary.totalDue).toBe(5715);
    expect(targetSummary.totalPaid).toBe(0);
    expect(targetSummary.remainingBalance).toBe(5715);
    expect(targetSummary.paymentStatus).toBe('Not Settled');
    expect(targetSummary.rentState).toBe('PENDING');
    expect(targetSummary.deliveryBills).toHaveLength(2);
    expect(targetSummary.deliveryBills?.some((b) => b.deliveryId === repackChallan!.id)).toBe(true);
    expect(targetSummary.deliveryBills?.some((b) => b.deliveryId === oldBagsChallan!.id)).toBe(true);

    const collectRes = await request(app)
      .post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: targetGrnId, deliveryId: repackChallan!.id,
        amountPaid: 500, paymentMode: 'Cash', paymentDate: new Date('2026-12-01'),
        notes: 'Repacking',
      });
    expect(collectRes.status).toBe(201);
    expect(collectRes.body.summary.remainingBalance).toBe(5215);
    expect(collectRes.body.summary.paymentStatus).toBe('Not Settled');
    expect(collectRes.body.summary.rentState).toBe('PENDING');

    const receiptHtml = await rentService.renderReceipt(facilityId, collectRes.body.payment.receiptNumber, 'usr-repack-unpaid-admin');
    expect(receiptHtml).toContain('CASH MEMO / REPACKING RECEIPT');
    expect(receiptHtml).toContain('Repacking');
    expect(receiptHtml).toContain('₹500.00');
  });
});
