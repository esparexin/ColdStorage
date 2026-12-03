import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { RentExtensionModel } from '../database/models/rent-extension.model.js';
import { readLedgerBalance } from '../modules/inventory/ledger-balance.js';
import { resolveGrnFacilityTabSummaries } from '../modules/grn/grn-tab-query.helper.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-merge-target-completed';

describe('Merge + Repack Completed-Period Target Settlement & Hybrid Continuation', () => {
  useHistoricalTestingDates();

  let adminToken: string;
  let customerKalyan: string;
  let customerBalaji: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-merge-repack-admin',
      username: 'merge.repack.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('rentextensions').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await mongoose.connection.collection('deliverychallans').deleteMany({});
    await seedFacility({ id: facilityId, code: 'MTR', name: 'Merge Target Repack Facility' });
    customerKalyan = await seedCustomer({ id: 'cust-kalyan-mr', facilityId, name: 'Kalyan' });
    customerBalaji = await seedCustomer({ id: 'cust-balaji-mr', facilityId, name: 'Balaji' });

    const cmd = await CommodityModel.create({
      id: 'cmd-chilli-mr',
      name: 'Chilli',
      normalizedName: 'chilli',
      isActive: true,
      isHamaliApplicable: true,
      hamaliRate: 10,
    });
    commodityId = cmd.id;
    // Seasonal: Small=100, Big=150; Monthly: Small=30, Big=40; Hamali=10
    await seedControllerRates(commodityId, { small: 100, big: 150 }, { small: 30, big: 40 });
  });

  it('settles Jan-Feb 2026 on Jan 2026 Target, includes hamali in source del-mrg, charges 135 Hybrid repack hamali, and skips double-billing at outward', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId: customerBalaji, customerName: 'Balaji', commodityId, commodityName: 'Chilli',
      chamber: 'CH-01', bags: 50, smallBags: 20, bigBags: 30, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 6500,
      grnNumber: 'GRN-0011', date: new Date('2026-01-01'), smallBagPrice: 100, bigBagPrice: 150,
    });
    const sourceGrnId = await seedGrn({
      facilityId, customerId: customerKalyan, customerName: 'Kalyan', commodityId, commodityName: 'Chilli',
      chamber: 'CH-02', bags: 100, smallBags: 50, bigBags: 50, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 0,
      grnNumber: 'GRN-0010', date: new Date('2024-01-01'), smallBagPrice: 100, bigBagPrice: 150,
    });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId,
        sourceGrnIds: [sourceGrnId],
        movementDate: new Date('2026-12-03'),
        remarks: 'Consolidate Kalyan into Balaji & repack to 135 Hybrid',
        destinationChamber: 'CH-01',
        isRepackSelected: true,
        sourceBagCategory: 'Hybrid',
        repackedBagCount: 135,
        repackSeasonalBagPrice: 120,
        repackMonthlyBagPrice: 35,
        sourceConfirmations: {
          [sourceGrnId]: {
            category: 'S/B',
            smallBags: 50,
            bigBags: 50,
          },
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    // 1. Repack outcome on Target (Balaji): 135 Hybrid @ ₹120/bag, variance 0
    expect(res.body.targetGrn.bagType).toBe('Hybrid');
    expect(res.body.targetGrn.bags).toBe(135);
    expect(res.body.targetGrn.bagPrice).toBe(120);
    expect(res.body.targetGrn.rentAmount).toBe(135 * 120);
    expect(res.body.movement.repackVariance).toBe(0);
    expect(res.body.movement.hamaliBags).toBe(135);
    expect(res.body.movement.hamaliCharge).toBe(1350);

    // 2. Target GRN completed pre-merge periods finalized: Jan 2026 + Feb 2026 on 50 bags (20S+30B = 20*30 + 30*40 = 1800/mo)
    const targetExtensions = await RentExtensionModel.find({ facilityId, grnId: targetGrnId })
      .sort({ period: 1 })
      .lean()
      .exec();
    expect(targetExtensions).toHaveLength(2);
    expect(targetExtensions.map((e) => `${e.period}_${e.seasonYear}`).sort()).toEqual([
      'FEBRUARY_2025',
      'JANUARY_2025',
    ]);
    for (const ext of targetExtensions) {
      expect(ext.snapshotBags).toBe(50);
      expect(ext.finalAmount).toBe(1800);
    }

    // 3. Source GRN del-mrg- bill includes Rent + Inward Hamali (100*10 = 1000)
    // Kalyan Jan-Feb 2024 (2*(50*30+50*40)=7000) + Season 2024 (12500) + Jan-Feb 2025 (7000) + Season 2025 (12500) + Jan-Feb 2026 (7000) = 46000 + 1000 hamali = 47000
    const mrgChallan = await DeliveryChallanModel.findOne({ facilityId, grnId: sourceGrnId, id: /^del-mrg-/ }).lean().exec();
    expect(mrgChallan).not.toBeNull();
    expect(mrgChallan?.rentCharge).toBe(47000);

    // 4. Target repacking bill del-rpk- charges 135 * 10 = 1350
    const rpkChallan = await DeliveryChallanModel.findOne({ facilityId, grnId: targetGrnId, id: /^del-rpk-/ }).lean().exec();
    expect(rpkChallan).not.toBeNull();
    expect(rpkChallan?.rentCharge).toBe(1350);

    // 5. Tab query filters out del-mrg- from outward delivery totals so nothing inflates totalDelivered
    const tabSummary = await resolveGrnFacilityTabSummaries(facilityId);
    expect(tabSummary.deliveredMap.get(sourceGrnId) ?? 0).toBe(0);

    // 6. Future outward delivery of 135 Hybrid bags on 2026-12-10 must NOT re-bill Jan/Feb 2026
    const delivRes = await request(app)
      .post(`/api/facilities/${facilityId}/deliveries`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: targetGrnId,
        bagCategory: 'Hybrid',
        quantity: 135,
        bagPrice: 120,
        seasonalBagPrice: 120,
        monthlyBagPrice: 35,
        deliveryDate: new Date('2026-12-10'),
        remarks: 'Full outward dispatch after repack',
      });
    expect(delivRes.status).toBe(201);
    const afterDelivBal = await readLedgerBalance(facilityId, targetGrnId);
    expect(afterDelivBal.total).toBe(0);
    // Outward delivery bills Season 2026 (135*120=16200) + locked original Target Hamali (50*10=500) = 16700; Jan-Feb 2026 (9450) excluded.
    expect(delivRes.body.delivery?.rentCharge).toBe(16700);
  });

  it('skips completed-period extensions when June 2026 lot merges in Dec 2026 (live Season 2026 only)', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId: customerBalaji, customerName: 'Balaji', commodityId, commodityName: 'Chilli',
      chamber: 'CH-01', bags: 50, smallBags: 20, bigBags: 30, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 6500,
      grnNumber: 'GRN-0611', date: new Date('2026-06-01'), smallBagPrice: 100, bigBagPrice: 150,
    });
    const sourceGrnId = await seedGrn({
      facilityId, customerId: customerKalyan, customerName: 'Kalyan', commodityId, commodityName: 'Chilli',
      chamber: 'CH-02', bags: 100, smallBags: 50, bigBags: 50, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 12500,
      grnNumber: 'GRN-0610', date: new Date('2026-06-01'), smallBagPrice: 100, bigBagPrice: 150,
    });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId,
        sourceGrnIds: [sourceGrnId],
        movementDate: new Date('2026-12-03'),
        remarks: 'Same-season June 2026 merge and repack into 135 Hybrid',
        destinationChamber: 'CH-01',
        isRepackSelected: true,
        sourceBagCategory: 'Hybrid',
        repackedBagCount: 135,
        repackSeasonalBagPrice: 120,
        repackMonthlyBagPrice: 35,
      });

    expect(res.status).toBe(200);
    const targetExtensions = await RentExtensionModel.find({ facilityId, grnId: targetGrnId }).lean().exec();
    expect(targetExtensions).toHaveLength(0);
    expect(res.body.targetGrn.bags).toBe(135);
    expect(res.body.targetGrn.rentAmount).toBe(135 * 120);
    expect(res.body.movement.hamaliCharge).toBe(1350);
  });
});
