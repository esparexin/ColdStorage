import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-merge-hyb-persist';

describe('Merge + Repack Hybrid Rate Persistence Across Outward', () => {
  useHistoricalTestingDates();

  let adminToken: string;
  let customerBalaji: string;
  let customerKalyan: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-merge-hyb-admin',
      username: 'merge.hyb.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await mongoose.connection.collection('deliverychallans').deleteMany({});
    await seedFacility({ id: facilityId, code: 'MHP', name: 'Hybrid Persist Facility' });
    customerBalaji = await seedCustomer({ id: 'cust-balaji-mhp', facilityId, name: 'Balaji' });
    customerKalyan = await seedCustomer({ id: 'cust-kalyan-mhp', facilityId, name: 'Kalyan' });
    const cmd = await CommodityModel.create({
      id: 'cmd-chilli-mhp', name: 'Chilli', normalizedName: 'chilli',
      isActive: true, isHamaliApplicable: true, hamaliRate: 10,
    });
    commodityId = cmd.id;
    await seedControllerRates(commodityId, { small: 100, big: 150 }, { small: 30, big: 40 });
  });

  it('requires a January confirmation after Merge+Repack despite a stored monthly price', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId: customerBalaji, customerName: 'Balaji', commodityId, commodityName: 'Chilli',
      chamber: 'CH-01', bags: 50, smallBags: 20, bigBags: 30, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 6500,
      grnNumber: 'GRN-MHP-T1', date: new Date('2025-06-01'), smallBagPrice: 100, bigBagPrice: 150,
    });
    const sourceGrnId = await seedGrn({
      facilityId, customerId: customerKalyan, customerName: 'Kalyan', commodityId, commodityName: 'Chilli',
      chamber: 'CH-02', bags: 100, smallBags: 50, bigBags: 50, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 12500,
      grnNumber: 'GRN-MHP-S1', date: new Date('2025-06-01'), smallBagPrice: 100, bigBagPrice: 150,
    });

    const mergeRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [sourceGrnId], movementDate: new Date('2025-12-03'),
        remarks: 'Persist Seasonal & Monthly Hybrid rates on Merge+Repack',
        destinationChamber: 'CH-01', isRepackSelected: true, sourceBagCategory: 'Hybrid',
        repackedBagCount: 135, repackSeasonalBagPrice: 120, repackMonthlyBagPrice: 35,
      });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.targetGrn.bagPrice).toBe(120);
    expect(mergeRes.body.targetGrn.smallBagPrice).toBe(120);
    expect(mergeRes.body.targetGrn.bigBagPrice).toBe(35);

    const persisted = await GrnModel.findOne({ id: targetGrnId }).lean().exec();
    expect(persisted?.smallBagPrice).toBe(120);
    expect(persisted?.bigBagPrice).toBe(35);

    await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId: targetGrnId, bagType: 'Hybrid', bagCategory: 'Hybrid', quantity: 135, date: new Date('2026-01-15') }).expect(400);
    await CommodityRateModel.updateMany({ commodityId }, { $set: { hamaliSnapshot: 10 } });
    await request(app).post(`/api/facilities/${facilityId}/grns/${targetGrnId}/hybrid-renewals`)
      .set('Authorization', `Bearer ${adminToken}`).send({ start: '2026-01-01', rate: 35 }).expect(200);
    const janDelivRes = await request(app)
      .post(`/api/facilities/${facilityId}/deliveries`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: targetGrnId, bagType: 'Hybrid', bagCategory: 'Hybrid', quantity: 135,
        date: new Date('2026-01-15'), remarks: 'Jan 2026 outward via persisted Hybrid rates',
      });
    expect(janDelivRes.status).toBe(201);
    expect(janDelivRes.body.delivery).toMatchObject({ rentCharge: 19575, billedNetRentAmount: 18225, billedHamaliAmount: 1350 });
  });
});
