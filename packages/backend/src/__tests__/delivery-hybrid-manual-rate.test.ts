import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { GrnModel } from '../database/models/grn.model.js';
import { readLedgerBalance } from '../modules/inventory/ledger-balance.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { resetAllFinancialCollections, seedCommodityWithRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Manual Hybrid Outward Rate API & Persistence Regression', () => {
  useHistoricalTestingDates();
  const app = createApp();
  const facilityId = 'fac-hyb-manual';
  const commodityId = 'cmd-hyb-manual';
  let adminToken: string;
  let customerId: string;
  const post = (path: string) =>
    request(app).post(`/api/facilities/${facilityId}/${path}`).set('Authorization', `Bearer ${adminToken}`);

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await createAuthSeeder(config.jwtSecret)({
      userId: 'hyb-admin',
      username: 'hyb.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'HYB', name: 'Hybrid Manual Storage' });
    customerId = await seedCustomer({ facilityId, name: 'Balaji' });
    await seedCommodityWithRates({
      id: commodityId,
      name: 'Mirchi',
      hamaliApplicable: true,
      hamaliRate: 25,
      seasonal: { small: 110, big: 185 },
      monthly: { small: 20, big: 35 },
    });
  });

  it('rejects incomplete/invalid manual Hybrid rates, preserves GRN without repacking, and settles partial/final outward', async () => {
    const grnId = await seedGrn({
      facilityId,
      customerId,
      commodityId,
      commodityName: 'Mirchi',
      chamber: '2',
      grnNumber: '4000',
      date: new Date('2024-01-01'),
      rentType: 'Seasonal',
      bagType: 'S/B',
      bags: 10,
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 25, isCompositionVerified: false } });
    const base = {
      grnId,
      date: '2026-12-29',
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      quantity: 4,
      gpNumber: 'GP-0008',
      vehicleNumber: 'UP32AA1111',
      driverName: 'Ramesh Singh',
    };

    await post('deliveries').send({ ...base, monthlyBagPrice: 30 }).expect(400);
    await post('deliveries').send({ ...base, seasonalBagPrice: 100 }).expect(400);
    await post('deliveries').send({ ...base, seasonalBagPrice: 100, monthlyBagPrice: 20 }).expect(400);

    const partial = await post('deliveries').send({ ...base, seasonalBagPrice: 100, monthlyBagPrice: 30 }).expect(201);
    expect(partial.body.delivery).toMatchObject({
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      seasonalBagPrice: 100,
      monthlyBagPrice: 30,
      rentCharge: 1120,
      billedNetRentAmount: 1020,
      billedHamaliAmount: 100,
    });

    const afterPartialGrn = await GrnModel.findOne({ id: grnId }).lean();
    expect(afterPartialGrn?.bagType).toBe('S/B');
    expect(afterPartialGrn?.bagPrice ?? null).toBeNull();
    expect((await readLedgerBalance(facilityId, grnId)).total).toBe(6);

    const finalRes = await post('deliveries')
      .send({ ...base, quantity: 6, gpNumber: 'GP-0009', seasonalBagPrice: 120, monthlyBagPrice: 35 })
      .expect(201);
    expect(finalRes.body.delivery).toMatchObject({
      rentCharge: 2220,
      billedNetRentAmount: 2070,
      billedHamaliAmount: 150,
    });
    expect((await readLedgerBalance(facilityId, grnId)).total).toBe(0);
    expect(finalRes.body.summary.remainingDeliveryBalance).toBe(0);
  });

  it('keeps Loan Hold outward restriction enforced', async () => {
    const grnId = await seedGrn({
      facilityId,
      customerId,
      commodityId,
      commodityName: 'Mirchi',
      chamber: '2',
      grnNumber: '4001',
      date: new Date('2026-04-01'),
      rentType: 'Seasonal',
      bagType: 'S/B',
      bags: 10,
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 25, loanStatus: 'TAKEN' } });
    await post('deliveries')
      .send({
        grnId,
        date: '2026-12-29',
        bagType: 'Hybrid',
        bagCategory: 'Hybrid',
        quantity: 2,
        seasonalBagPrice: 100,
        gpNumber: 'GP-0010',
        vehicleNumber: 'UP32AA1111',
        driverName: 'Ramesh Singh',
      })
      .expect(400);
  });
});
