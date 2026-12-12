import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-merge-multi-memo';

describe('Merge Phase 2: Individual Cash Memos, del-mrg- Exclusion & Target Hamali Snapshot', () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  useHistoricalTestingDates();

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-multi-memo-admin', username: 'multi.memo.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await seedOrganizationSettings();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'MMM', name: 'Multi Memo Facility' });
    customerId = await seedCustomer({ id: 'cust-mmm-1', facilityId, name: 'Rao Farms' });
    const commodity = await CommodityModel.create({
      id: 'cmd-mmm-mirchi', name: 'Mirchi', normalizedName: 'mirchi',
      isHamaliApplicable: true, hamaliRate: 25, isActive: true,
    });
    commodityId = commodity.id;
    await seedControllerRates(commodityId, { small: 125, big: 205 }, { small: 30, big: 40 });
  });

  it('links payments only to settled source rent during repacking', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 1250, grnNumber: 'GRN-26-27-0401', date: new Date('2026-04-05'),
    });
    const src1Id = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-02', bags: 4, bagType: 'S/B', smallBags: 4, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 500, grnNumber: 'GRN-26-27-0402', date: new Date('2026-04-05'),
    });
    const src2Id = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-03', bags: 6, bagType: 'S/B', smallBags: 6, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 750, grnNumber: 'GRN-26-27-0403', date: new Date('2026-06-01'),
    });

    // Only the two source rents are payable.
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [src1Id, src2Id], movementDate: new Date('2026-06-15'),
        isRepackSelected: true, repackedSmallBags: 5, repackedBigBags: 5, destinationChamber: 'CH-01',
        sourcePaymentAmount: 1250, sourcePaymentMode: 'Cash', remarks: 'Multi-source merge',
      });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.payments).toHaveLength(2);
    const [src1Memo, src2Memo] = res.body.payments;
    expect(res.body.movement.hamaliCharge).toBe(0);

    expect(src1Memo.deliveryId).toMatch(/^del-mrg-/);
    expect(src1Memo.challanNumber).toBeTruthy();
    expect(src1Memo.amountPaid).toBe(500);
    expect(src2Memo.deliveryId).toMatch(/^del-mrg-/);
    expect(src2Memo.challanNumber).toBeTruthy();
    expect(src2Memo.amountPaid).toBe(750);
    expect(new Set([src1Memo.receiptNumber, src2Memo.receiptNumber]).size).toBe(2);

    // Target balance is storage rent alone.
    expect(res.body.movement.financialSnapshot.remainingBalance).toBe(res.body.targetGrn.rentAmount);

    const src1Html = await rentService.renderReceipt(facilityId, src1Memo.receiptNumber, 'usr-multi-memo-admin');
    expect(src1Html).toContain(src1Memo.challanNumber);
    expect(src1Html).toContain('GRN-26-27-0402');
  });

  async function seedMonthlyBill() {
    const targetGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Monthly', rentAmount: 300, grnNumber: 'GRN-26-27-0404', date: new Date('2026-06-01'),
    });
    await GrnModel.updateOne({ id: targetGrnId }, { $set: { hamaliRate: 25, hamaliAmount: 250 } });

    const monthlySrcId = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-02', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Monthly', rentAmount: 300, grnNumber: 'GRN-26-27-0405', date: new Date('2026-06-01'),
    });

    const mergeRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [monthlySrcId], movementDate: new Date('2026-06-15'),
        remarks: 'Deferred payment on monthly source lot',
      });
    expect(mergeRes.status, JSON.stringify(mergeRes.body)).toBe(200);

    const mrgBill = await DeliveryChallanModel.findOne({ facilityId, grnId: monthlySrcId, id: /^del-mrg-/ }).lean().exec();
    expect(mrgBill?.rentCharge).toBe(300);

    const prePaySummary = await rentService.getRentSummary(facilityId, monthlySrcId);
    expect(prePaySummary.totalDue).toBe(300);
    expect(prePaySummary.remainingBalance).toBe(300);

    return { monthlySrcId, mrgBill };
  }

  it('replays concurrent and lost-response retries without another payment or receipt', async () => {
    const { monthlySrcId: grnId, mrgBill } = await seedMonthlyBill();
    const collect = (key: string, changes = {}) => request(app)
      .post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', key)
      .send({ grnId, deliveryId: mrgBill!.id, amountPaid: 100, paymentMode: 'Cash', ...changes });
    const pair = await Promise.all([collect('first'), collect('first')]);
    expect(pair.map(r => r.status)).toEqual([201, 201]);
    const original = pair[0].body.payment;
    expect(original.receiptNumber).toBeTruthy();
    expect(pair[1].body.payment).toEqual(original);
    expect(pair[1].body.summary.remainingBalance).toBe(200);
    await collect('first', { amountPaid: 99 }).expect(409);
    await collect('first', { deliveryId: null }).expect(409);
    await collect('first', { paymentDate: '2026-06-15' }).expect(409);
    await collect('first', { idempotencyKey: 'other' }).expect(400);
    const next = await collect('second').expect(201);
    expect(next.body.payment.receiptNumber).not.toBe(original.receiptNumber);
    expect(next.body.summary.remainingBalance).toBe(100);
    await collect('final').expect(201);
    const retry = await request(app).post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, deliveryId: mrgBill!.id, amountPaid: 100, paymentMode: 'Cash', idempotencyKey: 'first' })
      .expect(201);
    expect(retry.body.payment).toEqual(original);
    expect(retry.body.summary.totalPaid).toBe(300);
    expect(retry.body.summary.payments).toHaveLength(3);
  });

  it('excludes del-mrg- from Monthly outwardRentCharges when collecting Source settlement bill later', async () => {
    const { monthlySrcId, mrgBill } = await seedMonthlyBill();
    const collectRes = await request(app)
      .post(`/api/facilities/${facilityId}/rent/collect`)
      .set('Authorization', `Bearer ${adminToken}`)
    .send({ grnId: monthlySrcId, deliveryId: mrgBill!.id, amountPaid: 300, paymentMode: 'Cash', notes: 'Settle del-mrg-' });
    expect(collectRes.status).toBe(201);
    const postPaySummary = await rentService.getRentSummary(facilityId, monthlySrcId);
    expect(postPaySummary.remainingBalance).toBe(0);
    expect(postPaySummary.paymentStatus).toBe('Settled');
  });

  it('replays actual recorded payments on duplicate idempotencyKey without creating duplicate movements or challans', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 1250, grnNumber: 'GRN-26-27-0406', date: new Date('2026-04-05'),
    });
    const srcId = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-02', bags: 4, bagType: 'S/B', smallBags: 4, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 500, grnNumber: 'GRN-26-27-0407', date: new Date('2026-04-05'),
    });
    const body = {
      targetGrnId, sourceGrnIds: [srcId], movementDate: new Date('2026-06-15'),
      isRepackSelected: true, repackedSmallBags: 7, repackedBigBags: 7, destinationChamber: 'CH-01',
    sourcePaymentAmount: 500, sourcePaymentMode: 'Cash', remarks: 'Idempotent merge replay',
      idempotencyKey: 'idem-merge-replay-001',
    };
    const first = await request(app).post(`/api/facilities/${facilityId}/internal-movements/merge`).set('Authorization', `Bearer ${adminToken}`).send(body);
    expect(first.status).toBe(200);
    expect(first.body.payments).toHaveLength(1);

    const replay = await request(app).post(`/api/facilities/${facilityId}/internal-movements/merge`).set('Authorization', `Bearer ${adminToken}`).send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.movement.id).toBe(first.body.movement.id);
    expect(replay.body.payments).toHaveLength(1);
    expect(replay.body.payments.map((p: { receiptNumber: string }) => p.receiptNumber).sort()).toEqual(
      first.body.payments.map((p: { receiptNumber: string }) => p.receiptNumber).sort(),
    );
  });

  it('merges into partially-delivered verified Target lot using remaining balance without composition mismatch', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-01', bags: 20, bagType: 'S/B', smallBags: 12, bigBags: 8,
      rentType: 'Seasonal', rentAmount: 2500, grnNumber: 'GRN-26-27-0408', date: new Date('2026-04-05'),
    });
    await GrnModel.updateOne({ id: targetGrnId }, { $set: { isCompositionVerified: true } });
    await deliveryService.createDelivery(facilityId, { grnId: targetGrnId, smallBags: 6, bigBags: 4, date: new Date('2026-05-01') }, 'usr-multi-memo-admin');

    const srcId = await seedGrn({
      facilityId, customerId, customerName: 'Rao Farms', commodityId, commodityName: 'Mirchi',
      chamber: 'CH-02', bags: 5, bagType: 'S/B', smallBags: 3, bigBags: 2,
      rentType: 'Seasonal', rentAmount: 650, grnNumber: 'GRN-26-27-0409', date: new Date('2026-04-05'),
    });

    const mergeRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [srcId], movementDate: new Date('2026-06-15'),
        isRepackSelected: false, destinationChamber: 'CH-01', remarks: 'Merge into partially delivered verified target',
      });
    expect(mergeRes.status, JSON.stringify(mergeRes.body)).toBe(200);
    expect(mergeRes.body.targetGrn.closingBags).toBe(15);
    expect(mergeRes.body.targetGrn.smallBags).toBe(9);
    expect(mergeRes.body.targetGrn.bigBags).toBe(6);
  });
});
