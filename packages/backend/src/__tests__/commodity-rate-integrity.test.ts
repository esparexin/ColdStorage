import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { AuditLogModel } from '../database/models/audit-log.model.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { commodityRateService } from '../modules/commodities/commodity-rate.service.js';
import { commodityService } from '../modules/commodities/commodity.service.js';

describe('Scope 1 Commodity Rate Integrity', () => {
  beforeAll(async () => {
    await connectToDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  beforeEach(async () => {
    await Promise.all([
      mongoose.connection.collection('auditlogs').deleteMany({}),
      CommodityModel.deleteMany({}),
      CommodityRateModel.deleteMany({}),
    ]);
    await CommodityModel.create({
      id: 'cmd-int-1',
      name: 'Mirchi Integrity',
      normalizedName: 'mirchi integrity',
      isActive: true,
    });
  });

  it('treats unchanged saves as genuine no-op on both dated and legacy null effectiveFrom rows', async () => {
    await CommodityRateModel.create({
      id: 'crt-legacy',
      commodityId: 'cmd-int-1',
      rentType: 'Seasonal',
      smallRate: 130,
      bigRate: 210,
      hamaliSnapshot: null,
      effectiveFrom: null,
      isActive: true,
      rateHistory: [],
    });
    const before = await CommodityRateModel.findOne({ id: 'crt-legacy' }).lean();
    const unchanged = await commodityRateService.upsertRate(
      { commodityId: 'cmd-int-1', rentType: 'Seasonal', smallRate: 130, bigRate: 210 },
      { userId: 'usr-1', username: 'op', userRole: 'ADMIN' },
    );
    const after = await CommodityRateModel.findOne({ id: 'crt-legacy' }).lean();

    expect(unchanged.effectiveFrom).toBeUndefined();
    expect(after?.effectiveFrom).toBeNull();
    expect(after?.hamaliSnapshot).toBeNull();
    expect(after?.rateHistory).toEqual([]);
    expect(after?.updatedAt.getTime()).toBe(before?.updatedAt.getTime());
    expect(await AuditLogModel.countDocuments({ resource: 'commodity-rate' })).toBe(0);

    // Dated no-op also preserves timestamp and emits zero audit logs
    const created = await commodityRateService.upsertRate({
      commodityId: 'cmd-int-1',
      rentType: 'Monthly',
      smallRate: 40,
      bigRate: 60,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });
    const datedResaved = await commodityRateService.upsertRate({
      commodityId: 'cmd-int-1',
      rentType: 'Monthly',
      smallRate: 40,
      bigRate: 60,
    });
    expect(datedResaved.updatedAt?.getTime()).toBe(created.updatedAt?.getTime());
    expect(datedResaved.effectiveFrom?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('never backfills createdAt into rateHistory when updating an unversioned legacy row', async () => {
    await CommodityRateModel.create({
      id: 'crt-legacy-change',
      commodityId: 'cmd-int-1',
      rentType: 'Monthly',
      smallRate: 40,
      bigRate: 60,
      hamaliSnapshot: null,
      effectiveFrom: null,
      isActive: true,
      rateHistory: [],
    });
    const updated = await commodityRateService.upsertRate({
      commodityId: 'cmd-int-1',
      rentType: 'Monthly',
      smallRate: 45,
      bigRate: 65,
      effectiveFrom: new Date('2026-06-01T00:00:00Z'),
    });
    expect(updated.rateHistory ?? []).toEqual([]);
    expect(updated.effectiveFrom?.toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });

  it('inserts earlier historical rate intervals chronologically without renumbering versions and rejects duplicates', async () => {
    await commodityRateService.upsertRate({
      commodityId: 'cmd-int-1',
      rentType: 'Seasonal',
      smallRate: 135,
      bigRate: 225,
      effectiveFrom: new Date('2026-03-01T00:00:00Z'),
    });
    const afterBackfill = await commodityRateService.upsertRate({
      commodityId: 'cmd-int-1',
      rentType: 'Seasonal',
      smallRate: 120,
      bigRate: 200,
      effectiveFrom: new Date('2024-03-01T00:00:00Z'),
    });
    expect(afterBackfill.smallRate).toBe(135);
    expect(afterBackfill.effectiveFrom?.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(afterBackfill.rateHistory).toHaveLength(1);
    expect(afterBackfill.rateHistory?.[0]).toMatchObject({ smallRate: 120, bigRate: 200 });

    await expect(
      commodityRateService.upsertRate({
        commodityId: 'cmd-int-1',
        rentType: 'Seasonal',
        smallRate: 125,
        bigRate: 205,
        effectiveFrom: new Date('2024-03-01T00:00:00Z'),
      }),
    ).rejects.toThrow('Duplicate commodity rate version');
  });

  it('rejects stale concurrent batch updates, rolls back failed batches atomically, and logs mutations', async () => {
    await CommodityModel.updateOne(
      { id: 'cmd-int-1' },
      { $set: { isHamaliApplicable: true, hamaliRate: 20 } },
    );
    const initial = await commodityRateService.upsertRateBatch(
      'cmd-int-1',
      [
        { commodityId: 'cmd-int-1', rentType: 'Seasonal', smallRate: 120, bigRate: 200, effectiveFrom: new Date('2026-01-01T00:00:00Z') },
        { commodityId: 'cmd-int-1', rentType: 'Monthly', smallRate: 30, bigRate: 50, effectiveFrom: new Date('2026-01-01T00:00:00Z') },
      ],
      { userId: 'usr-admin', username: 'admin', userRole: 'ADMIN' },
    );
    expect(await AuditLogModel.countDocuments({ resource: 'commodity-rate' })).toBe(1);

    // Mid-batch duplicate failure on Row 2 (colliding with Monthly rateHistory boundary) rolls back Row 1 atomically
    await commodityRateService.upsertRate({
      commodityId: 'cmd-int-1',
      rentType: 'Monthly',
      smallRate: 32,
      bigRate: 52,
      effectiveFrom: new Date('2026-01-15T00:00:00Z'),
    });
    await expect(
      commodityRateService.upsertRateBatch('cmd-int-1', [
        { commodityId: 'cmd-int-1', rentType: 'Seasonal', smallRate: 140, bigRate: 220, effectiveFrom: new Date('2026-02-01T00:00:00Z') },
        { commodityId: 'cmd-int-1', rentType: 'Monthly', smallRate: 35, bigRate: 55, effectiveFrom: new Date('2026-01-01T00:00:00Z') },
      ]),
    ).rejects.toThrow('Duplicate commodity rate version');
    expect((await commodityRateService.getRate('cmd-int-1', 'Seasonal'))?.smallRate).toBe(120);

    // Stale concurrency detection
    const staleTs = new Date(initial[0].updatedAt!.getTime() - 5000);
    await expect(
      commodityRateService.upsertRateBatch(
        'cmd-int-1',
        [
          { commodityId: 'cmd-int-1', rentType: 'Seasonal', smallRate: 140, bigRate: 220 },
          { commodityId: 'cmd-int-1', rentType: 'Monthly', smallRate: 35, bigRate: 55 },
        ],
        undefined,
        staleTs,
      ),
    ).rejects.toThrow('modified concurrently');

    // Transactional atomicity on updateCommodity + recordCommodityHamaliRevision (even when legacy doc has null hamaliSnapshot)
    await CommodityRateModel.updateOne(
      { commodityId: 'cmd-int-1', rentType: 'Monthly' },
      { $set: { hamaliSnapshot: null, effectiveFrom: null, rateHistory: [] } },
    );
    await commodityService.updateCommodity(
      'cmd-int-1',
      { hamaliRate: 25, effectiveFrom: new Date('2026-02-01T00:00:00Z') },
      { userId: 'usr-admin', username: 'admin', userRole: 'ADMIN' },
    );
    const sDoc = await CommodityRateModel.findOne({ commodityId: 'cmd-int-1', rentType: 'Seasonal' }).lean();
    const mDoc = await CommodityRateModel.findOne({ commodityId: 'cmd-int-1', rentType: 'Monthly' }).lean();
    expect(sDoc?.hamaliSnapshot).toBe(25);
    expect(sDoc?.rateHistory).toHaveLength(1);
    expect(mDoc?.hamaliSnapshot).toBe(25);
    expect(mDoc?.rateHistory).toEqual([]);
    expect(await AuditLogModel.countDocuments({ resource: 'commodity' })).toBe(1);
  });

  it('enforces HTTP expectedUpdatedAt and blocks omitted concurrency stamps on existing rates', async () => {
    const app = createApp();
    const { token } = await createAuthSeeder(config.jwtSecret)({
      userId: 'usr-int-admin', username: 'int.admin', role: 'ADMIN', facilityIds: [],
    });
    const first = await request(app).put('/api/commodities/cmd-int-1/rates/batch').set('Authorization', `Bearer ${token}`).send({
      rates: [
        { rentType: 'Seasonal', smallRate: 120, bigRate: 200 },
        { rentType: 'Monthly', smallRate: 30, bigRate: 50 },
      ],
    });
    expect(first.status).toBe(200);
    const maxMs = Math.max(...(first.body.rates as Array<{ updatedAt: string }>).map((r) => Date.parse(r.updatedAt)));
    const ts = new Date(maxMs).toISOString();

    const omitted = await request(app).put('/api/commodities/cmd-int-1/rates/batch').set('Authorization', `Bearer ${token}`).send({
      rates: [
        { rentType: 'Seasonal', smallRate: 125, bigRate: 205 },
        { rentType: 'Monthly', smallRate: 32, bigRate: 52 },
      ],
    });
    expect(omitted.status).toBe(400);
    expect(omitted.body.error).toContain('modified concurrently');

    const stale = await request(app).put('/api/commodities/cmd-int-1/rates/batch').set('Authorization', `Bearer ${token}`).send({
      expectedUpdatedAt: new Date(Date.parse(ts) - 5000).toISOString(),
      rates: [
        { rentType: 'Seasonal', smallRate: 125, bigRate: 205 },
        { rentType: 'Monthly', smallRate: 32, bigRate: 52 },
      ],
    });
    expect(stale.status).toBe(400);
    expect(stale.body.error).toContain('modified concurrently');

    const valid = await request(app).put('/api/commodities/cmd-int-1/rates/batch').set('Authorization', `Bearer ${token}`).send({
      expectedUpdatedAt: ts,
      rates: [
        { rentType: 'Seasonal', smallRate: 125, bigRate: 205 },
        { rentType: 'Monthly', smallRate: 32, bigRate: 52 },
      ],
    });
    expect(valid.status).toBe(200);
    expect(valid.body.rates[0].smallRate).toBe(125);
  });
});
