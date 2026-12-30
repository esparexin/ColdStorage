import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { enterGrnTabMutationBarrier, runGrnTabSingleFlight } from '../modules/grn/grn-tab-agg.helper.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { GroupModel } from '../database/models/group.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-grn-opt-01';
const facilityId2 = 'fac-grn-opt-02';

describe('GRN & Group Query Optimization', () => {
  let token: string;
  let adminFac1Token: string;
  let adminFac2Token: string;
  let readOnlyToken: string;
  let grnId: string;
  let groupId: string;

  beforeAll(async () => {
    await connectToDatabase();
    await Promise.all([
      FacilityModel.deleteMany({ id: { $in: [facilityId, facilityId2] } }),
      CustomerModel.deleteMany({ facilityIds: { $in: [facilityId, facilityId2] } }),
      CommodityModel.deleteMany({ id: 'cmd-grn-opt-01' }),
      CommodityRateModel.deleteMany({ commodityId: 'cmd-grn-opt-01' }),
      GrnModel.deleteMany({ facilityId: { $in: [facilityId, facilityId2] } }),
      GroupModel.deleteMany({ facilityId: { $in: [facilityId, facilityId2] } }),
      InventoryTransactionModel.deleteMany({ facilityId: { $in: [facilityId, facilityId2] } }),
    ]);
    await Promise.all([
      FacilityModel.create({ id: facilityId, code: 'GOPT1', name: 'Opt Facility', isActive: true }),
      FacilityModel.create({ id: facilityId2, code: 'GOPT2', name: 'Opt Facility 2', isActive: true }),
      CustomerModel.create({ id: 'cust-grn-opt-01', name: 'Opt Customer', facilityIds: [facilityId], isActive: true }),
      CustomerModel.create({ id: 'cust-grn-opt-02', name: 'Opt Customer 2', facilityIds: [facilityId2], isActive: true }),
      CommodityModel.create({ id: 'cmd-grn-opt-01', name: 'Opt Potato', normalizedName: 'opt potato', isActive: true }),
      CommodityRateModel.create({ id: 'crt-grn-opt-01', commodityId: 'cmd-grn-opt-01', rentType: 'Seasonal', smallRate: 20, bigRate: 30, isActive: true }),
    ]);
    [{ token }, { token: adminFac1Token }, { token: adminFac2Token }, { token: readOnlyToken }] = await Promise.all([
      seedAuth({ userId: 'usr-grn-opt-01', username: 'grn.opt.super', role: 'SUPER_ADMIN', facilityIds: [facilityId] }),
      seedAuth({ userId: 'usr-grn-opt-a1', username: 'grn.opt.admin1', role: 'ADMIN', facilityIds: [facilityId] }),
      seedAuth({ userId: 'usr-grn-opt-a2', username: 'grn.opt.admin2', role: 'ADMIN', facilityIds: [facilityId2] }),
      seedAuth({ userId: 'usr-grn-opt-ro', username: 'grn.opt.ro', role: 'READ_ONLY', facilityIds: [facilityId] }),
    ]);

    const created = await request(app)
      .post(`/api/facilities/${facilityId}/grns`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        grnNumber: '0911',
        date: new Date().toISOString().slice(0, 10),
        customerId: 'cust-grn-opt-01',
        commodityId: 'cmd-grn-opt-01',
        chamber: 'CH-1',
        bags: 50,
        bagType: 'S',
        smallBagWeight: 50,
        rentType: 'Seasonal',
        bagPrice: 20,
        rentAmount: 1000,
      });
    expect(created.status).toBe(201);
    grnId = created.body.grn.id as string;

    const createdFac2 = await request(app)
      .post(`/api/facilities/${facilityId2}/grns`)
      .set('Authorization', `Bearer ${adminFac2Token}`)
      .send({
        grnNumber: '0999',
        date: new Date().toISOString().slice(0, 10),
        customerId: 'cust-grn-opt-02',
        commodityId: 'cmd-grn-opt-01',
        chamber: 'CH-2',
        bags: 30,
        bagType: 'B',
        bigBagWeight: 50,
        rentType: 'Seasonal',
        bagPrice: 30,
        rentAmount: 900,
      });
    expect(createdFac2.status).toBe(201);

    const grp = await request(app)
      .post(`/api/facilities/${facilityId}/groups`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Opt Group' });
    expect(grp.status).toBe(201);
    groupId = grp.body.group.id as string;
    await request(app)
      .post(`/api/facilities/${facilityId}/groups/${groupId}/grns`)
      .set('Authorization', `Bearer ${token}`)
      .send({ grnIds: [grnId] })
      .expect(200);
  });

  afterAll(async () => {
    await Promise.all([
      FacilityModel.deleteMany({ id: { $in: [facilityId, facilityId2] } }),
      CustomerModel.deleteMany({ facilityIds: { $in: [facilityId, facilityId2] } }),
      CommodityModel.deleteMany({ id: 'cmd-grn-opt-01' }),
      CommodityRateModel.deleteMany({ commodityId: 'cmd-grn-opt-01' }),
      GrnModel.deleteMany({ facilityId: { $in: [facilityId, facilityId2] } }),
      GroupModel.deleteMany({ facilityId: { $in: [facilityId, facilityId2] } }),
      InventoryTransactionModel.deleteMany({ facilityId: { $in: [facilityId, facilityId2] } }),
    ]);
    await disconnectDatabase();
  });

  it('uses <= 4 MongoDB commands on includeCounts=false and exact grnNumber lookup', async () => {
    const res = await request(app)
      .get(`/api/facilities/${facilityId}/grns?grnNumber=0911&limit=1&includeCounts=false`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].id).toBe(grnId);
    expect(res.body.counts).toEqual({ all: 0, active: 0, partial: 0, pendingPayment: 0, closed: 0, merged: 0 });
    const match = /desc="(\d+)q"/.exec(res.headers['server-timing'] || '');
    expect(Number(match?.[1] ?? 99)).toBeLessThanOrEqual(4);
  });

  it('serves getGroupById in <= 5 MongoDB commands without calling facility-wide tab aggregations', async () => {
    const res = await request(app)
      .get(`/api/facilities/${facilityId}/groups/${groupId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.stockSummary.totalBags).toBe(50);
    expect(res.body.memberGrns).toHaveLength(1);
    expect(res.body.memberGrns[0].closingBags).toBe(50);
    const match = /desc="(\d+)q"/.exec(res.headers['server-timing'] || '');
    expect(Number(match?.[1] ?? 99)).toBeLessThanOrEqual(5);
  });

  it('serves tab=ALL and tab=ACTIVE with includeCounts=false in parity with default query while skipping count aggs', async () => {
    const [fullAll, fastAll, fullActive, fastActive] = await Promise.all([
      request(app).get(`/api/facilities/${facilityId}/grns?tab=ALL`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/grns?tab=ALL&includeCounts=false`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/grns?tab=ACTIVE`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/facilities/${facilityId}/grns?tab=ACTIVE&includeCounts=false`).set('Authorization', `Bearer ${token}`),
    ]);
    expect(fullAll.status).toBe(200);
    expect(fastAll.status).toBe(200);
    expect(fastAll.body.total).toBe(fullAll.body.total);
    expect(fastAll.body.items.map((g: { id: string }) => g.id)).toEqual(fullAll.body.items.map((g: { id: string }) => g.id));
    expect(fastAll.body.counts).toEqual({ all: 0, active: 0, partial: 0, pendingPayment: 0, closed: 0, merged: 0 });
    expect(Number((/desc="(\d+)q"/.exec(fastAll.headers['server-timing'] || ''))?.[1] ?? 99)).toBeLessThanOrEqual(4);

    expect(fullActive.status).toBe(200);
    expect(fastActive.status).toBe(200);
    expect(fastActive.body.total).toBe(fullActive.body.total);
    expect(fastActive.body.items.map((g: { id: string }) => g.id)).toEqual(fullActive.body.items.map((g: { id: string }) => g.id));
    expect(Number((/desc="(\d+)q"/.exec(fastActive.headers['server-timing'] || ''))?.[1] ?? 99)).toBeLessThanOrEqual(5);
  });

  it('coalesces concurrent identical tab reads and bypasses coalescing while a mutation barrier is active', async () => {
    let execCount = 0;
    const compute = async () => {
      const n = ++execCount;
      await new Promise((r) => setTimeout(r, 15));
      return n;
    };

    const [a, b] = await Promise.all([
      runGrnTabSingleFlight('fac-barrier:ALL:1', compute),
      runGrnTabSingleFlight('fac-barrier:ALL:1', compute),
    ]);
    expect(a).toBe(b);
    expect(execCount).toBe(1);

    // Next sequential call runs fresh (0ms TTL)
    expect(await runGrnTabSingleFlight('fac-barrier:ALL:1', compute)).toBe(2);

    // While a mutation barrier is open, concurrent calls do NOT coalesce
    const exitBarrier = enterGrnTabMutationBarrier();
    try {
      const [m1, m2] = await Promise.all([
        runGrnTabSingleFlight('fac-barrier:ALL:1', compute),
        runGrnTabSingleFlight('fac-barrier:ALL:1', compute),
      ]);
      expect(m1).not.toBe(m2);
      expect(execCount).toBe(4);
    } finally {
      exitBarrier();
    }
  });

  it('enforces RBAC, cross-facility isolation, and fresh reads after concurrent HTTP mutations', async () => {
    const [forbiddenFac, forbiddenRole, cFac1, cFac2] = await Promise.all([
      request(app).get(`/api/facilities/${facilityId2}/grns`).set('Authorization', `Bearer ${adminFac1Token}`),
      request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${readOnlyToken}`).send({}),
      request(app).get(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${adminFac1Token}`),
      request(app).get(`/api/facilities/${facilityId2}/grns`).set('Authorization', `Bearer ${adminFac2Token}`),
    ]);
    expect(forbiddenFac.status).toBe(403);
    expect(forbiddenRole.status).toBe(403);
    expect(cFac1.status).toBe(200);
    expect(cFac2.status).toBe(200);
    expect(cFac1.body.items.map((g: { grnNumber: string }) => g.grnNumber)).toEqual(['0911']);
    expect(cFac2.body.items.map((g: { grnNumber: string }) => g.grnNumber)).toEqual(['0999']);

    const [preOrDuring, created] = await Promise.all([
      request(app).get(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`),
      request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
        grnNumber: '0912', date: new Date().toISOString().slice(0, 10), customerId: 'cust-grn-opt-01',
        commodityId: 'cmd-grn-opt-01', chamber: 'CH-1', bags: 20, bagType: 'S', smallBagWeight: 50,
        rentType: 'Seasonal', bagPrice: 20, rentAmount: 400,
      }),
    ]);
    expect(preOrDuring.status).toBe(200);
    expect(created.status).toBe(201);

    const postMutation = await request(app).get(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`);
    expect(postMutation.status).toBe(200);
    expect(postMutation.body.total).toBe(2);
    expect(postMutation.body.counts.all).toBe(2);
    expect(postMutation.body.items.some((g: { grnNumber: string }) => g.grnNumber === '0912')).toBe(true);
  });
});
