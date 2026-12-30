import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { resetAllFinancialCollections, seedCommodityWithRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Settlement Rate Snapshot Persistence (S/B & Unadjusted Hybrid)', () => {
  useHistoricalTestingDates();
  const app = createApp();
  const facilityId = 'fac-settle-snap';
  const commodityId = 'cmd-settle-snap';
  let token: string;
  let customerA: string;
  let customerB: string;
  const post = (p: string) => request(app).post(`/api/facilities/${facilityId}/${p}`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token } = await createAuthSeeder(config.jwtSecret)({
      userId: 'snap-admin', username: 'snap.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });
  afterAll(disconnectTestDatabase);
  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'SNP', name: 'Snapshot Cold Storage' });
    customerA = await seedCustomer({ facilityId, name: 'Seller A' });
    customerB = await seedCustomer({ facilityId, name: 'Buyer B' });
    await seedCommodityWithRates({
      id: commodityId, name: 'Mirchi Snap', hamaliApplicable: true, hamaliRate: 25,
      seasonal: { small: 110, big: 185 }, monthly: { small: 40, big: 60 },
    });
  });

  it('persists S/B net periodRatesByKey and billedSmall/Big rates on del-rpk-old- and del-mrg-', async () => {
    const srcId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi Snap',
      chamber: 'CH-1', grnNumber: 'SNP-1', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'S/B', bags: 10, smallBags: 4, bigBags: 6, smallBagPrice: 120, bigBagPrice: 200,
    });
    const tgtId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi Snap',
      chamber: 'CH-2', grnNumber: 'SNP-2', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'S/B', bags: 5, smallBags: 5, bigBags: 0, smallBagPrice: 120, bigBagPrice: 200,
    });
    await GrnModel.updateMany({ id: { $in: [srcId, tgtId] } }, { $set: { hamaliRate: 25, isCompositionVerified: true } });

    await post('internal-movements/repack').send({
      grnId: srcId, movementDate: '2026-06-01',
      confirmation: { grnId: srcId, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 4, confirmedBigBags: 6 },
      resultingBagType: 'S/B', repackedSmallBags: 4, repackedBigBags: 6, remarks: 'SB repack snapshot',
    }).expect(200);

    const oldBill = await DeliveryChallanModel.findOne({ facilityId, grnId: srcId, id: /^del-rpk-old-/ }).lean();
    expect(oldBill).toMatchObject({ billedSmallRate: 120, billedBigRate: 200, billedHamaliAmount: 0 });
    expect(oldBill?.periodRatesByKey).toEqual({
      SEASON_2025: { small: 95, big: 175 }, JANUARY_2026: { small: 15, big: 35 }, FEBRUARY_2026: { small: 15, big: 35 },
    });

    await post('internal-movements/merge').send({
      targetGrnId: tgtId, sourceGrnIds: [srcId], movementDate: '2026-06-15', remarks: 'SB merge target snapshot',
      sourceConfirmations: { [srcId]: { bagType: 'S/B', quantity: 10, smallBags: 4, bigBags: 6 } },
      targetBagType: 'S/B', targetSmallBags: 5, targetBigBags: 0,
    }).expect(200);

    const mrgTargetBill = await DeliveryChallanModel.findOne({ facilityId, grnId: tgtId, id: /^del-mrg-/ }).lean();
    expect(mrgTargetBill?.periodRatesByKey).toEqual({
      SEASON_2025: { small: 95, big: 175 }, JANUARY_2026: { small: 15, big: 35 }, FEBRUARY_2026: { small: 15, big: 35 },
    });
    expect(mrgTargetBill?.billedSmallRate).toBe(120);
  });

  it('persists unadjusted Hybrid periodRatesByKey and rates on del-mrg- and del-trf- without null fields', async () => {
    const srcId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi Snap',
      chamber: 'CH-1', grnNumber: 'SNP-3', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 110, bags: 5, smallBags: 5, bigBags: 0,
    });
    const tgtId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi Snap',
      chamber: 'CH-2', grnNumber: 'SNP-4', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 110, bags: 5, smallBags: 5, bigBags: 0,
    });
    await GrnModel.updateMany({ id: { $in: [srcId, tgtId] } }, { $set: { hamaliRate: 25 } });

    await post('internal-movements/merge').send({
      targetGrnId: tgtId, sourceGrnIds: [srcId], movementDate: '2026-06-15', remarks: 'Unadjusted Hybrid merge',
      sourceBagType: 'Hybrid', sourceQuantity: 5, targetBagType: 'Hybrid', targetQuantity: 5,
    }).expect(200);

    const rawSrc = await mongoose.connection.collection('deliverychallans').findOne({ facilityId, grnId: srcId });
    expect(rawSrc?.periodRatesByKey).toEqual({
      SEASON_2025: { small: 85, big: 85 }, JANUARY_2026: { small: 85, big: 85 }, FEBRUARY_2026: { small: 85, big: 85 },
    });
    expect(rawSrc?.bagPrice).toBe(110);
    expect('yearlyHybridRates' in rawSrc!).toBe(false);

    await post('internal-movements/transfer-ownership').send({
      grnId: tgtId, newCustomerId: customerB, movementDate: '2026-06-20',
      sourceBagCategory: 'Hybrid', sourceQuantity: 10, paymentDecision: 'AGREED_PENDING', remarks: 'Zero new due after target merge',
    }).expect(200);
    const bills = await DeliveryChallanModel.find({ facilityId, grnId: tgtId }).lean();
    expect(bills).toHaveLength(1);
    expect(bills[0].periodRatesByKey).toBeTruthy();
  });
});
