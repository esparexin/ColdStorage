import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import * as rentReceiptTemplateModule from '../modules/documents/templates/rent-receipt.template.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-pr-b3';

describe('PR B3: Delivery reconciliation parity and partial Repacking receipts', { timeout: 35000 }, () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-prb3-admin',
      username: 'prb3.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(async () => {
    if (originalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetStockCollections();
    await seedOrganizationSettings();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'PRB3', name: 'PR B3 Facility' });
    customerId = await seedCustomer({ id: 'cust-prb3-1', facilityId, name: 'Farmer B3' });
    const commodity = await CommodityModel.create({
      id: 'cmd-prb3-chilli',
      name: 'Chilli B3',
      normalizedName: 'chilli b3',
      isHamaliApplicable: true,
      hamaliRate: 10,
      isActive: true,
    });
    commodityId = commodity.id;
    await seedControllerRates(commodityId, { small: 30, big: 50 }, { small: 10, big: 15 });
  });

  it('reconciles getDeliveryById with ISSUED-only challans and priorNonChallanObligation', async () => {
    const grnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B3',
      commodityId,
      commodityName: 'Chilli B3',
      chamber: 'CH-01',
      bags: 100,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 3000,
      date: new Date('2026-04-01'),
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 10, hamaliAmount: 1000 } }).exec();

    // Seed one REVERSED challan (must not absorb unallocated payment) and one ISSUED del-rpk- bill.
    await DeliveryChallanModel.create([
      {
        id: `del-rev-${randomUUID()}`,
        facilityId,
        grnId,
        grnNumber: 'GRN-B3-1',
        customerId,
        customerName: 'Farmer B3',
        commodityId,
        commodityName: 'Chilli B3',
        chamber: 'CH-01',
        challanNumber: 'CHL-B3-REV',
        date: new Date('2026-05-01'),
        bagType: 'S',
        smallBags: 10,
        bigBags: 0,
        rentCharge: 2000,
        status: 'REVERSED',
        issuedBy: 'usr-prb3-admin',
      },
      {
        id: `del-rpk-${randomUUID()}`,
        facilityId,
        grnId,
        grnNumber: 'GRN-B3-1',
        customerId,
        customerName: 'Farmer B3',
        commodityId,
        commodityName: 'Chilli B3',
        chamber: 'CH-01',
        challanNumber: 'CHL-B3-RPK',
        date: new Date('2026-05-10'),
        bagType: 'S',
        smallBags: 50,
        bigBags: 0,
        rentCharge: 500,
        status: 'ISSUED',
        issuedBy: 'usr-prb3-admin',
      },
    ]);

    const repackDoc = await DeliveryChallanModel.findOne({ facilityId, grnId, id: /^del-rpk-/ }).lean().exec();
    expect(repackDoc).toBeDefined();

    // General GRN payment for Season 1 obligation (4000) must NOT settle the separate del-rpk- (500).
    await rentService.recordPayment(
      facilityId,
      {
        grnId,
        amountPaid: 4000,
        paymentMode: 'Cash',
        paymentDate: new Date('2026-05-15'),
      },
      'usr-prb3-admin',
    );

    const byId = await deliveryService.getDeliveryById(facilityId, repackDoc!.id);
    const listForGrn = await deliveryService.listDeliveriesForGrn(facilityId, grnId);
    const matching = listForGrn.find((d) => d.id === repackDoc!.id);

    expect(byId?.rentTotalPaid).toBe(0);
    expect(byId?.rentRemainingBalance).toBe(500);
    expect(byId?.rentPaymentStatus).toBe('Not Settled');
    expect(byId?.rentRemainingBalance).toBe(matching?.rentRemainingBalance);
  });

  it('renders accurate previousPaidAmount on partial installment receipts for Repacking bills', async () => {
    const targetGrnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B3',
      commodityId,
      commodityName: 'Chilli B3',
      chamber: 'CH-02',
      bags: 50,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 0,
      date: new Date('2026-04-01'),
    });

    const repackBillId = `del-rpk-${randomUUID()}`;
    await DeliveryChallanModel.create({
      id: repackBillId,
      facilityId,
      grnId: targetGrnId,
      grnNumber: 'GRN-B3-RPK2',
      customerId,
      customerName: 'Farmer B3',
      commodityId,
      commodityName: 'Chilli B3',
      chamber: 'CH-02',
      challanNumber: 'CHL-B3-RPK2',
      date: new Date('2026-06-01'),
      bagType: 'S',
      smallBags: 50,
      bigBags: 0,
      rentCharge: 500,
      status: 'ISSUED',
      remarks: 'Repacking (50 bags @ ₹10/bag)',
      issuedBy: 'usr-prb3-admin',
    });

    const p1 = await request(app)
      .post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: targetGrnId,
        deliveryId: repackBillId,
        amountPaid: 200,
        paymentMode: 'Cash',
        paymentDate: new Date('2026-06-02'),
        notes: 'Repacking installment 1',
      });
    expect(p1.status).toBe(400);
    expect(await RentPaymentModel.countDocuments({ grnId: targetGrnId })).toBe(0);

    await RentPaymentModel.create({
      id: `rp-${randomUUID()}`, facilityId, grnId: targetGrnId,
      grnNumber: 'GRN-B3-RPK2', deliveryId: repackBillId, receiptNumber: 'RRCPT-26-27-0100',
      amountPaid: 200, paymentMode: 'Cash', paymentDate: new Date('2026-06-02'),
      createdBy: 'usr-prb3-admin',
    });

    const p2 = await request(app)
      .post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: targetGrnId,
        deliveryId: repackBillId,
        amountPaid: 300,
        paymentMode: 'Cash',
        paymentDate: new Date('2026-06-03'),
        notes: 'Repacking installment 2',
      });
    expect(p2.status).toBe(201);

    const spy = vi.spyOn(rentReceiptTemplateModule, 'renderRentReceiptTemplate');
    const html2 = await rentService.renderReceipt(facilityId, p2.body.payment.receiptNumber, 'usr-prb3-admin');
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({
      totalRentObligation: 500,
      previousPaidAmount: 200,
      amountPaid: 300,
      remainingBalance: 0,
      paymentStatus: 'Settled',
    }));
    spy.mockRestore();
    expect(html2).toContain('CASH MEMO / REPACKING RECEIPT');
    expect(html2).toContain('₹300.00');
    expect(html2).toContain('₹0.00');
  });
});
