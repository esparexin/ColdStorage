import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';
import { rentService } from '../modules/rent/rent.service.js';

const facilityId = 'fac-merge-independent';
const app = createApp();
const commodityId = 'cmd-merge-independent';
const api = `/api/facilities/${facilityId}`;

describe('Independent merge rent bills', () => {
  useHistoricalTestingDates();
  let auth: string;
  let customerId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    await seedOrganizationSettings();
    const { token } = await createAuthSeeder(config.jwtSecret)({
      userId: 'usr-independent', username: 'independent.admin', role: 'ADMIN', facilityIds: [facilityId],
    });
    auth = `Bearer ${token}`;
  });
  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await seedFacility({ id: facilityId, code: 'IND', name: 'Independent' });
    customerId = await seedCustomer({ id: 'cust-merge-ind', facilityId, name: 'Balaji' });
    await CommodityModel.create({
      id: commodityId, name: 'Chilli', normalizedName: 'chilli', isActive: true,
      isHamaliApplicable: false, hamaliRate: 0,
    });
    await seedControllerRates(commodityId, { small: 110, big: 200 }, { small: 15, big: 35 });
  });

  const lot = (grnNumber: string, date: string) => seedGrn({
    facilityId, customerId, customerName: 'Balaji', commodityId, commodityName: 'Chilli',
    chamber: 'CH-01', bags: 2, smallBags: 1, bigBags: 1, bagType: 'S/B', rentType: 'Seasonal',
    rentAmount: 0, grnNumber, date: new Date(date), smallBagPrice: 110, bigBagPrice: 200,
  });

  it.each([false, true])('separates completed rent, replay and collections with repack=%s', async (isRepackSelected) => {
    const targetGrnId = await lot('2006', '2026-01-03');
    const source = await lot('2007', '2025-02-07');
    const merge = () => request(app).post(`${api}/internal-movements/merge`).set('Authorization', auth).send({
      targetGrnId, sourceGrnIds: [source], movementDate: '2026-12-03', destinationChamber: 'CH-01',
      isRepackSelected, idempotencyKey: 'merge-independent-2006-2007', remarks: 'Merge into existing GRN',
      ...(isRepackSelected ? { repackedSmallBags: 2, repackedBigBags: 2, sourceBagCategory: 'S/B' } : {}),
    });
    const result = await merge();
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect((await merge()).status).toBe(200);
    const bills = await DeliveryChallanModel.find({ facilityId, status: 'ISSUED' }).lean();
    expect(bills).toHaveLength(2);
    const target = bills.find(b => b.grnId === targetGrnId)!;
    const other = bills.find(b => b.grnId === source)!;
    expect(target).toMatchObject({ rentCharge: 100, smallBags: 1, bigBags: 1, billedHamaliAmount: 0 });
    expect(other.rentCharge).toBe(460);
    expect(target.challanNumber).not.toBe(other.challanNumber);
    const collect = (amountPaid: number) => request(app).post(`${api}/rent/collect`).set('Authorization', auth)
      .send({ grnId: targetGrnId, deliveryId: target.id, amountPaid, paymentMode: 'Cash' });
    const balance = async (grnId: string) => (await rentService.getRentSummary(facilityId, grnId))
      .deliveryBills?.[0]?.rentRemainingBalance;
    const consolidated = (amountPaid: number) => request(app).post(`${api}/rent/collect`).set('Authorization', auth)
      .send({ grnId: targetGrnId, amountPaid, paymentMode: 'Cash' });
    expect((await consolidated(101)).status).toBe(400);
    expect((await collect(40)).status).toBe(201);
    expect(await balance(targetGrnId)).toBe(60);
    expect((await collect(61)).status).toBe(400);
    const final = await collect(60);
    expect(final.status).toBe(201);
    expect(final.body.payment).toMatchObject({ deliveryId: target.id, challanNumber: target.challanNumber });
    const receipt = await request(app).get(`${api}/rent/receipts/${final.body.payment.receiptNumber}/print`)
      .set('Authorization', auth);
    expect(receipt.status).toBe(200);
    expect(receipt.text).toContain(target.challanNumber);
    expect(await balance(targetGrnId)).toBe(0);
    expect((await consolidated(1)).status).toBe(400);
    expect(await balance(source)).toBe(460);
  });

  it('uses one bill per participant and never rebills the target on a later merge', async () => {
    const targetGrnId = await lot('2006', '2026-01-03');
    const submit = async (sourceGrnIds: string[]) => {
      const result = await request(app).post(`${api}/internal-movements/merge`).set('Authorization', auth).send({
        targetGrnId, sourceGrnIds, movementDate: '2026-12-03', destinationChamber: 'CH-01',
        isRepackSelected: false, remarks: 'Merge multiple lots',
      });
      expect(result.status, JSON.stringify(result.body)).toBe(200);
    };
    await submit([await lot('2007', '2025-02-07'), await lot('2008', '2025-02-07')]);
    expect(await DeliveryChallanModel.countDocuments({ facilityId })).toBe(3);
    await submit([await lot('2009', '2026-02-20')]);
    const summary = await rentService.getRentSummary(facilityId, targetGrnId);
    expect(summary.remainingBags).toBe(8);
    expect(summary.remainingBalance).toBe(100);
    expect(summary.deliveryBills?.map(b => b.rentCharge).sort((a, b) => a - b)).toEqual([0, 100]);
    expect(summary.deliveryBills?.find(b => !b.rentCharge)?.rentPaymentStatus).toBe('Settled');
  });
});
