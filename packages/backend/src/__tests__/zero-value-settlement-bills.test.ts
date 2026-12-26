import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { SystemSettingsModel } from '../database/models/system-settings.model.js';
import { renderChallanTemplate } from '../modules/documents/templates/challan.template.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-zero-settle';

async function seedZeroRateGrn(opts: {
  customerId: string;
  commodityId: string;
  bags: number;
  bagType?: 'S' | 'B' | 'S/B';
  smallBags?: number;
  bigBags?: number;
}) {
  const grnId = await seedGrn({
    facilityId,
    customerId: opts.customerId,
    commodityId: opts.commodityId,
    commodityName: 'Chilli Zero',
    bagType: opts.bagType ?? 'S',
    bags: opts.bags,
    smallBags: opts.smallBags ?? opts.bags,
    bigBags: opts.bigBags ?? 0,
    rentType: 'Monthly',
    rentAmount: 0,
    bagPrice: 0,
    smallBagPrice: 0,
    bigBagPrice: 0,
    date: new Date(),
  });
  await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 0 } }).exec();
  return grnId;
}

describe('Zero-Value Settlement Bills (Q-02)', () => {
  let token: string;
  let customerA: string;
  let customerB: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token } = await seedAuth({
      userId: 'usr-zero-settle',
      username: 'zero.settle.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await SystemSettingsModel.deleteMany({});
    await SystemSettingsModel.create({
      _id: 'SYSTEM_SETTINGS',
      orgName: 'Sri Sai Cold Storage',
      address: 'Guntur Yard',
      contact: '9876543210',
    });
    await seedFacility({ id: facilityId, name: 'Zero Bill Unit', code: 'ZB01' });
    customerA = await seedCustomer({ facilityId, name: 'Party Alpha' });
    customerB = await seedCustomer({ facilityId, name: 'Party Beta' });
    commodityId = 'cmd-zero-bill';
    await CommodityModel.create({
      id: commodityId,
      name: 'Chilli Zero',
      normalizedName: 'chilli zero',
      facilityId,
      hamaliRate: 0,
      smallBagWeight: 45,
      bigBagWeight: 80,
      isActive: true,
    });
  });

  it('creates no bills, payments or gate passes for zero-value internal activities', async () => {
    const srcGrnId = await seedZeroRateGrn({ customerId: customerA, commodityId, bags: 20 });
    const tgtGrnId = await seedZeroRateGrn({ customerId: customerA, commodityId, bags: 30 });

    const mergeRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        targetGrnId: tgtGrnId,
        sourceGrnIds: [srcGrnId],
        remarks: 'Zero-value repack merge test',
        isRepackSelected: true,
        repackedSmallBags: 0,
        repackedBigBags: 40,
        repackedBagCount: 40,
        hamaliGenerationMode: 'DEFER',
      });
    expect(mergeRes.status).toBe(200);

    const mrgChallan = await DeliveryChallanModel.findOne({ id: { $regex: /^del-mrg-/ }, grnId: srcGrnId }).lean().exec();
    const oldBagsChallan = await DeliveryChallanModel.findOne({ id: { $regex: /^del-rpk-old-/ }, grnId: tgtGrnId }).lean().exec();
    expect(mrgChallan).toBeNull();
    expect(oldBagsChallan).toBeNull();
    expect(await RentPaymentModel.countDocuments({ grnId: { $in: [srcGrnId, tgtGrnId] } })).toBe(0);

    const tgtSummary = await rentService.getRentSummary(facilityId, tgtGrnId);
    expect(tgtSummary.deliveryBills ?? []).toHaveLength(0);
    const sortGrnId = await seedZeroRateGrn({ customerId: customerA, commodityId, bags: 25, bagType: 'S/B', smallBags: 25, bigBags: 0 });
    const sortRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${token}`)
      .send({ grnId: sortGrnId, confirmation: { grnId: sortGrnId, confirmedBagType: 'S/B', confirmedBags: 25,
        confirmedSmallBags: 25, confirmedBigBags: 0 }, resultingBagType: 'S/B', repackedSmallBags: 25, repackedBigBags: 0,
        remarks: 'Zero balance repack' });
    expect(sortRes.status).toBe(200);
    expect(sortRes.body.repackDeliveryId).toBeUndefined();
    expect(sortRes.body.hamaliCharge).toBe(0);
    expect(await RentPaymentModel.countDocuments({ grnId: sortGrnId })).toBe(0);

    expect(await DeliveryChallanModel.countDocuments({ grnId: sortGrnId })).toBe(0);

    const trfGrnId = await seedZeroRateGrn({ customerId: customerA, commodityId, bags: 15 });
    const trfRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${token}`)
      .send({ grnId: trfGrnId, newCustomerId: customerB, remarks: 'Zero transfer bill test', paymentDecision: 'SETTLE_NOW' });
    expect(trfRes.status).toBe(200);

    const trfChallan = await DeliveryChallanModel.findOne({ id: { $regex: /^del-trf-/ }, grnId: trfGrnId }).lean().exec();
    expect(trfChallan).toBeNull();
    expect(await RentPaymentModel.countDocuments({ grnId: trfGrnId })).toBe(0);
  });

  it('renders SETTLEMENT RENT BILL (CHALLAN) at ₹0 (Settled) without Gate Pass declaration', () => {
    const html = renderChallanTemplate({
      organization: { orgName: 'Sri Sai Cold Storage', address: 'Guntur', contact: '9876543210', gstin: null, logoAssetId: null, printFooter: 'Thank you', timezone: 'Asia/Kolkata' },
      facility: { facilityId, facilityName: 'Zero Bill Unit', facilityCode: 'ZB01', facilityAddress: 'Guntur Yard' },
      challanNumber: 'CHL-SET-001',
      gpNumber: null,
      date: new Date('2026-04-01'),
      grnNumber: 'GRN-001',
      customerName: 'Party Alpha',
      commodityName: 'Chilli Zero',
      chamber: 'CH-1',
      smallBags: 20,
      bigBags: 0,
      totalBags: 20,
      issuedBy: 'Admin',
      status: 'ISSUED',
      generatedAt: new Date('2026-04-01'),
      generatedBy: 'Admin',
      rentCharge: 0,
      isSettlementBill: true,
      settlementRemarks: 'Sorting Step 1 zero-due settlement',
    });
    expect(html).toContain('SETTLEMENT RENT BILL (CHALLAN)');
    expect(html).toContain('₹0 (Settled)');
    expect(html).toContain('No physical outward dispatch');
    expect(html).not.toContain('I hereby declare');
  });
});
