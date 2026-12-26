import { grnService } from '../modules/grn/grn.service.js';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-sort-two-bill';

describe('Sorting & Repacking Live-Season Two-Bill Settlement', () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-sort-tb-admin', username: 'sort.tb.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await mongoose.connection.collection('deliverychallans').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await mongoose.connection.collection('commodityrates').deleteMany({});
    await seedFacility({ id: facilityId, code: 'STB', name: 'Sorting Two-Bill Facility' });
    customerId = await seedCustomer({ id: 'cust-stb-1', facilityId, name: 'Farmer Gopal' });
    const cmd = await CommodityModel.create({
      id: 'cmd-stb-chilli', name: 'Teja Chilli', normalizedName: 'teja chilli',
      isActive: true, isHamaliApplicable: true, hamaliRate: 4,
    });
    commodityId = cmd.id;
    await mongoose.connection.collection('commodityrates').insertOne({
      id: 'crt-stb-s', commodityId, effectiveFrom: new Date('2025-01-01'), rentType: 'Seasonal', smallRate: 135, bigRate: 225, isActive: true,
    });
  });

  it('keeps live-season net storage on the GRN without issuing a bill', async () => {
    const grnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Teja Chilli', chamber: 'CH-01', bags: 36, bagType: 'S/B',
      smallBags: 36, bigBags: 0, rentType: 'Seasonal', rentAmount: 0, grnNumber: 'GRN-26-27-0106',
    });

    const repackRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 36, confirmedSmallBags: 36, confirmedBigBags: 0 },
        grnId, resultingBagType: 'S/B', destinationChamber: 'CH-02',
        repackedSmallBags: 1, repackedBigBags: 1,
        remarks: 'Live season repack from 36 to 2 bags',
      });

    expect(repackRes.status).toBe(200);
    const oldChallan = await DeliveryChallanModel.findOne({ id: /^del-rpk-old-/, grnId }).lean().exec();
    expect(oldChallan).toBeNull();
    const rpkChallan = await DeliveryChallanModel.findOne({ id: /^del-rpk-(?!old-)/, grnId }).lean().exec();
    expect(rpkChallan).toBeNull();

    const updated = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(updated?.rentAmount).toBe(0);
    expect(updated?.activeNetRent).toBeNull();
    expect((await grnService.getGrnById(grnId))?.activeNetRent).toBe(352);
    expect(updated?.hamaliAmount).toBe(0);
    expect(updated?.smallBagPrice).toBe(135);
    expect(updated?.bigBagPrice).toBe(225);
  });
});
