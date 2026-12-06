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

    // 1. Repack outcome on Target (Balaji): 135 Hybrid @ ₹110 net (120 - 10 immediate hamali), variance 0
    expect(res.body.targetGrn.bagType).toBe('Hybrid');
    expect(res.body.targetGrn.bags).toBe(135);
    expect(res.body.targetGrn.bagPrice).toBe(120);
    expect([res.body.targetGrn.smallBagPrice, res.body.targetGrn.bigBagPrice]).toEqual([120, 35]);
    expect(res.body.targetGrn.rentAmount).toBe(135 * 110);
    expect(res.body.movement.repackVariance).toBe(0);
    expect(res.body.movement.hamaliBags).toBe(135);
    expect(res.body.movement.hamaliCharge).toBe(1350);

    // 2. Target GRN completed pre-merge periods finalized: Jan 2026 (first eligible inclusive = 1800) + Feb 2026 (net of ₹10 hamali = 1300)
    const targetExtensions = await RentExtensionModel.find({ facilityId, grnId: targetGrnId })
      .sort({ period: 1 })
      .lean()
      .exec();
    expect(targetExtensions).toHaveLength(2);
    expect(targetExtensions.map((e) => `${e.period}_${e.seasonYear}`).sort()).toEqual([
      'FEBRUARY_2025',
      'JANUARY_2025',
    ]);
    const janExt = targetExtensions.find((e) => e.period === 'JANUARY');
    const febExt = targetExtensions.find((e) => e.period === 'FEBRUARY');
    expect(janExt?.snapshotBags).toBe(50);
    expect(janExt?.finalAmount).toBe(1800);
    expect(febExt?.snapshotBags).toBe(50);
    expect(febExt?.finalAmount).toBe(1300);

    // 3. Source GRN del-mrg- bill uses First Eligible Subscription SSOT (first period inclusive + subsequent renewals net):
    // Jan 2024 (3500) + Feb 2024 Net (2500) + Season 2024 Net (11500) + Jan-Feb 2025 Net (5000) + Season 2025 Net (11500) + Jan-Feb 2026 Net (5000) = 39000 (38000 net + 1000 hamali)
    const mrgChallan = await DeliveryChallanModel.findOne({ facilityId, grnId: sourceGrnId, id: /^del-mrg-/ }).lean().exec();
    expect(mrgChallan).not.toBeNull();
    expect(mrgChallan?.rentCharge).toBe(39000);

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
    // Outward delivery bills Season 2026 net of Immediate del-rpk- Hamali (135 * 110 = 14850); Jan-Feb 2026 excluded.
    expect(delivRes.body.delivery?.rentCharge).toBe(14850);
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
    expect(res.body.targetGrn.bagPrice).toBe(120);
    expect([res.body.targetGrn.smallBagPrice, res.body.targetGrn.bigBagPrice]).toEqual([120, 35]);
    expect(res.body.targetGrn.rentAmount).toBe(135 * 110);
    expect(res.body.movement.hamaliCharge).toBe(1350);
  });

  it('preserves completed 2025 SEASON bill when 2025 Target repacks in 2026 using CommodityRate S/B fallback, and supports Monthly-to-Seasonal Target', async () => {
    const targetGrnId = await seedGrn({
      facilityId, customerId: customerBalaji, customerName: 'Balaji', commodityId, commodityName: 'Guntur Mirchi',
      chamber: 'CH-01', bags: 50, smallBags: 20, bigBags: 30, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 6500,
      grnNumber: 'GRN-25-0511', date: new Date('2025-05-01'),
    });
    const sourceGrnId = await seedGrn({
      facilityId, customerId: customerKalyan, customerName: 'Kalyan', commodityId, commodityName: 'Guntur Mirchi',
      chamber: 'CH-02', bags: 10, smallBags: 10, bigBags: 0, bagType: 'S/B', rentType: 'Seasonal', rentAmount: 1000,
      grnNumber: 'GRN-25-0512', date: new Date('2025-05-01'),
    });
    const res = await request(app).post(`/api/facilities/${facilityId}/internal-movements/merge`).set('Authorization', `Bearer ${adminToken}`).send({
      targetGrnId, sourceGrnIds: [sourceGrnId], movementDate: new Date('2026-12-03'),
      remarks: '2025 lot repacked in 2026 S/B with rate fallback',
      isRepackSelected: true, targetBagCategory: 'S/B', targetSmallBags: 20, targetBigBags: 30,
      repackedSmallBags: 30, repackedBigBags: 30, destinationChamber: 'CH-01',
    });
    expect(res.status).toBe(200);
    expect(res.body.targetGrn.rentAmount).toBe(30 * 90 + 30 * 140);
    expect(res.body.targetGrn.smallBagPrice).toBe(100);
    expect(res.body.targetGrn.bigBagPrice).toBe(150);
    const targetExts = await RentExtensionModel.find({ facilityId, grnId: targetGrnId }).lean().exec();
    const byKey = new Map(targetExts.map((e) => [`${e.period}_${e.seasonYear}`, e.finalAmount]));
    expect(byKey.get('SEASON_2025')).toBe(6500);
    expect(byKey.get('JANUARY_2025')).toBe(1300);
    expect(byKey.get('FEBRUARY_2025')).toBe(1300);

    // Monthly-to-Seasonal transitioned Target GRN (Jan 2026 Monthly merged in Dec 2026) finalizes Feb 2026
    const monthlyTargetId = await seedGrn({
      facilityId, customerId: customerBalaji, customerName: 'Balaji', commodityId, commodityName: 'Guntur Mirchi',
      chamber: 'CH-03', bags: 10, smallBags: 10, bigBags: 0, bagType: 'S/B', rentType: 'Monthly', rentAmount: 300,
      grnNumber: 'GRN-26-0115', date: new Date('2026-01-15'),
    });
    const monthlySourceId = await seedGrn({
      facilityId, customerId: customerKalyan, customerName: 'Kalyan', commodityId, commodityName: 'Guntur Mirchi',
      chamber: 'CH-04', bags: 5, smallBags: 5, bigBags: 0, bagType: 'S/B', rentType: 'Monthly', rentAmount: 150,
      grnNumber: 'GRN-26-0116', date: new Date('2026-01-15'),
    });
    const mRes = await request(app).post(`/api/facilities/${facilityId}/internal-movements/merge`).set('Authorization', `Bearer ${adminToken}`).send({
      targetGrnId: monthlyTargetId, sourceGrnIds: [monthlySourceId], movementDate: new Date('2026-12-03'),
      remarks: 'Transitioned Monthly target settles Feb 2026', destinationChamber: 'CH-03',
    });
    expect(mRes.status).toBe(200);
    const mExts = await RentExtensionModel.find({ facilityId, grnId: monthlyTargetId }).lean().exec();
    expect(mExts.some((e) => e.period === 'FEBRUARY' && e.seasonYear === 2025)).toBe(true);
  });
});
