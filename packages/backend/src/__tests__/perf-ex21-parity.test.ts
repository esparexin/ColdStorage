import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-ex21-parity';
const commId = 'cmd-ex21-parity';

describe('EX-21 Parity & Server Pagination Regression Suite', () => {
  let token = '';
  let activeGrnId = '';
  let closedGrnId = '';
  let unbilledGrnId = '';

  async function cleanup() {
    await Promise.all([
      FacilityModel.collection.deleteMany({ id: facilityId }),
      CustomerModel.collection.deleteMany({ facilityIds: facilityId }),
      CommodityModel.collection.deleteMany({ id: commId }),
      CommodityRateModel.collection.deleteMany({ commodityId: commId }),
      GrnModel.collection.deleteMany({ facilityId }),
      DeliveryChallanModel.collection.deleteMany({ facilityId }),
      RentPaymentModel.collection.deleteMany({ facilityId }),
      InventoryTransactionModel.collection.deleteMany({ facilityId }),
    ]);
  }

  beforeAll(async () => {
    await connectToDatabase();
    await cleanup();
    await Promise.all([
      FacilityModel.create({ id: facilityId, code: 'EX21P', name: 'EX21 Parity Facility', isActive: true }),
      CustomerModel.create({ id: 'cust-ex21-p1', name: 'Alpha Parity', facilityIds: [facilityId], isActive: true }),
      CustomerModel.create({ id: 'cust-ex21-p2', name: 'Beta Parity', facilityIds: [facilityId], isActive: true }),
      CommodityModel.create({ id: commId, name: 'Parity Potato', normalizedName: 'parity potato', isActive: true, isHamaliApplicable: true, hamaliRate: 5 }),
      CommodityRateModel.create({ id: 'crt-ex21-p', commodityId: commId, rentType: 'Seasonal', smallRate: 25, bigRate: 35, isActive: true }),
    ]);
    ({ token } = await seedAuth({ userId: 'usr-ex21-p', username: 'ex21.parity', role: 'SUPER_ADMIN', facilityIds: [facilityId] }));

    const dStr = new Date().toISOString().slice(0, 10);
    const [gActive, gClosed, gUnbilled] = await Promise.all([
      request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
        grnNumber: '9201', date: dStr, customerId: 'cust-ex21-p1', commodityId: commId,
        chamber: 'CH-1', bags: 40, bagType: 'S', smallBagWeight: 50, rentType: 'Seasonal',
      }),
      request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
        grnNumber: '9202', date: dStr, customerId: 'cust-ex21-p2', commodityId: commId,
        chamber: 'CH-2', bags: 20, bagType: 'S', smallBagWeight: 50, rentType: 'Seasonal',
      }),
      request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
        grnNumber: '9203', date: dStr, customerId: 'cust-ex21-p1', commodityId: commId,
        chamber: 'CH-3', bags: 30, bagType: 'S', smallBagWeight: 50, rentType: 'Seasonal',
      }),
    ]);
    expect(gActive.status).toBe(201);
    expect(gClosed.status).toBe(201);
    expect(gUnbilled.status).toBe(201);
    activeGrnId = gActive.body.grn.id as string;
    closedGrnId = gClosed.body.grn.id as string;
    unbilledGrnId = gUnbilled.body.grn.id as string;

    const del1 = await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId: activeGrnId, date: dStr, smallBags: 10, bigBags: 0, gpNumber: 'GP-9201',
    });
    const del2 = await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId: closedGrnId, date: dStr, smallBags: 20, bigBags: 0, gpNumber: 'GP-9202',
    });
    expect(del1.status).toBe(201);
    expect(del2.status).toBe(201);

    const pay2 = await request(app).post(`/api/facilities/${facilityId}/rent/collect`).set('Authorization', `Bearer ${token}`).send({
      grnId: closedGrnId, amountPaid: 500, paymentMode: 'Cash',
    });
    expect(pay2.status).toBe(201);
  });

  afterAll(async () => {
    await cleanup();
    await disconnectDatabase();
  });

  it('preserves exact delivery tab & rentStatus filtering parity with reduced DB queries', async () => {
    const [allRes, activeRes, closedRes, dueRes, settledRes] = await Promise.all([
      request(app).get(`/api/facilities/${facilityId}/deliveries?billScope=OUTWARD&tab=ALL`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/deliveries?billScope=OUTWARD&tab=ACTIVE`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/deliveries?billScope=OUTWARD&tab=CLOSED`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/deliveries?billScope=OUTWARD&tab=DUE`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/deliveries?billScope=OUTWARD&rentStatus=SETTLED`).set('Authorization', `Bearer ${token}`),
    ]);
    for (const r of [allRes, activeRes, closedRes, dueRes, settledRes]) expect(r.status).toBe(200);
    expect(allRes.body.total).toBe(2);
    expect(activeRes.body.items.map((d: { grnId: string }) => d.grnId)).toEqual([activeGrnId]);
    expect(closedRes.body.items.map((d: { grnId: string }) => d.grnId)).toEqual([closedGrnId]);
    expect(dueRes.body.items.map((d: { grnId: string }) => d.grnId)).toEqual([activeGrnId]);
    expect(settledRes.body.items.map((d: { grnId: string }) => d.grnId)).toEqual([closedGrnId]);

    const activeQueries = Number((/desc="(\d+)q"/.exec(activeRes.headers['server-timing'] || ''))?.[1] ?? 99);
    expect(activeQueries).toBeLessThanOrEqual(8);
  });

  it('preserves exact rent summary metrics, billedOnly filtering, and paginated server slice parity', async () => {
    const [fullRes, billedRes, pagedRes] = await Promise.all([
      request(app).get(`/api/facilities/${facilityId}/rent/summaries`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/rent/summaries?billedOnly=true`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/rent/summaries?billedOnly=true&page=1&limit=1`).set('Authorization', `Bearer ${token}`),
    ]);
    expect(fullRes.status).toBe(200);
    expect(billedRes.status).toBe(200);
    expect(pagedRes.status).toBe(200);

    expect(fullRes.body.summaries.map((s: { grnId: string }) => s.grnId)).toContain(unbilledGrnId);
    expect(billedRes.body.summaries).toHaveLength(2);
    expect(billedRes.body.summaries.map((s: { grnId: string }) => s.grnId)).not.toContain(unbilledGrnId);

    expect(pagedRes.body.total).toBe(2);
    expect(pagedRes.body.totalPages).toBe(2);
    expect(pagedRes.body.summaries).toHaveLength(1);
    expect(pagedRes.body.metrics).toEqual({ totalBilled: 750, totalCollected: 500, totalOutstanding: 250 });

    const delSum = await deliveryService.getDeliverySummary(facilityId, activeGrnId);
    expect(delSum.remainingDeliveryBalance).toBe(30);
    expect(delSum.netDeliveredBags).toBe(10);
    expect(delSum.availableSmallBags).toBe(30);
  });
});
