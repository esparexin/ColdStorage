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

describe('Year-Wise Hybrid Rate Adjustment & Optional Challan Snapshots (Phase 3)', () => {
  useHistoricalTestingDates();
  const app = createApp();
  const facilityId = 'fac-hyb-yr-p3';
  const commodityId = 'cmd-hyb-yr-p3';
  let token: string;
  let customerA: string;
  let customerB: string;
  const post = (p: string) => request(app).post(`/api/facilities/${facilityId}/${p}`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token } = await createAuthSeeder(config.jwtSecret)({
      userId: 'hyb-yr-admin', username: 'hyb.yr.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });
  afterAll(disconnectTestDatabase);
  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'HYR', name: 'Year Rate Cold Storage' });
    customerA = await seedCustomer({ facilityId, name: 'Kisan A' });
    customerB = await seedCustomer({ facilityId, name: 'Trader B' });
    await seedCommodityWithRates({
      id: commodityId, name: 'Mirchi YR', hamaliApplicable: true, hamaliRate: 25,
      seasonal: { small: 110, big: 185 }, monthly: { small: 20, big: 35 },
    });
  });

  it('validates yearlyHybridRates, carries forward rates, omits unset optional fields, and preserves GRN', async () => {
    const grnId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-1', grnNumber: 'YR-100', date: new Date('2024-03-01'), rentType: 'Seasonal', bagType: 'S/B', bags: 10,
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 25, isCompositionVerified: false } });
    const base = {
      grnId, date: '2026-12-30', bagType: 'Hybrid', bagCategory: 'Hybrid', quantity: 2,
      seasonalBagPrice: 120, monthlyBagPrice: 80, vehicleNumber: 'AP09CD1234', driverName: 'Raju',
    };

    await post('deliveries').send({ ...base, gpNumber: 'GP-YR-1', yearlyHybridRates: { '2028': { seasonalRate: 130 } } }).expect(400);
    await post('deliveries').send({ ...base, gpNumber: 'GP-YR-2', yearlyHybridRates: { '2025': { seasonalRate: 20 } } }).expect(400);

    const res = await post('deliveries').send({
      ...base, gpNumber: 'GP-YR-3',
      yearlyHybridRates: { '2025': { seasonalRate: 140 }, '2026': { monthlyRate: 90 } },
    }).expect(201);
    expect(res.body.delivery).toMatchObject({
      rentCharge: 1180, billedNetRentAmount: 1130, billedHamaliAmount: 50,
      yearlyHybridRates: { '2025': { seasonalRate: 140 }, '2026': { monthlyRate: 90 } },
    });
    expect(res.body.delivery.periodRatesByKey).toMatchObject({
      SEASON_2024: { small: 120, big: 120 }, JANUARY_2025: { small: 55, big: 55 }, FEBRUARY_2025: { small: 55, big: 55 },
      SEASON_2025: { small: 115, big: 115 }, JANUARY_2026: { small: 65, big: 65 }, FEBRUARY_2026: { small: 65, big: 65 },
      SEASON_2026: { small: 115, big: 115 },
    });

    const plain = await post('deliveries').send({ ...base, gpNumber: 'GP-YR-4' }).expect(201);
    const rawPlain = await mongoose.connection.collection('deliverychallans').findOne({ id: plain.body.delivery.id });
    expect(rawPlain).toBeTruthy();
    expect('yearlyHybridRates' in rawPlain!).toBe(false);
    expect(rawPlain!.periodRatesByKey).toBeTruthy();

    const sbPlain = await post('deliveries').send({ grnId, date: '2026-12-30', bagType: 'S/B', smallBags: 1, bigBags: 0, gpNumber: 'GP-YR-4B', vehicleNumber: 'AP09CD1234', driverName: 'Raju' }).expect(201);
    const rawSb = await mongoose.connection.collection('deliverychallans').findOne({ id: sbPlain.body.delivery.id });
    expect('yearlyHybridRates' in rawSb!).toBe(false);
    expect('periodRatesByKey' in rawSb!).toBe(false);

    const grn = await GrnModel.findOne({ id: grnId }).lean();
    expect(grn?.bagType).toBe('S/B');
    expect(grn?.bagPrice).toBeNull();
  });

  it('locks repacked Hybrid agreed base period while allowing later unlocked year adjustments', async () => {
    const grnId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-1', grnNumber: 'YR-101', date: new Date('2024-03-01'), rentType: 'Seasonal', bagType: 'S/B', bags: 10,
      smallBags: 10, bigBags: 0,
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 25, isCompositionVerified: true } });

    await post('internal-movements/repack').send({
      grnId, movementDate: '2025-03-05',
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0 },
      resultingBagType: 'Hybrid', repackedQuantity: 10, repackSeasonalBagPrice: 120, repackMonthlyBagPrice: 80, remarks: 'Repack to Hybrid',
    }).expect(200);

    await post('deliveries').send({
      grnId, date: '2026-12-30', bagType: 'Hybrid', quantity: 1, gpNumber: 'GP-YR-5',
      vehicleNumber: 'AP09CD1234', driverName: 'Raju', yearlyHybridRates: { '2025': { seasonalRate: 150 } },
    }).expect(400);

    const ok = await post('deliveries').send({
      grnId, date: '2026-12-30', bagType: 'Hybrid', quantity: 1, gpNumber: 'GP-YR-6',
      vehicleNumber: 'AP09CD1234', driverName: 'Raju', yearlyHybridRates: { '2026': { monthlyRate: 95, seasonalRate: 150 } },
    }).expect(201);
    expect(ok.body.delivery.periodRatesByKey).toMatchObject({
      SEASON_2025: { small: 120, big: 120 }, JANUARY_2026: { small: 70, big: 70 }, FEBRUARY_2026: { small: 70, big: 70 },
      SEASON_2026: { small: 125, big: 125 },
    });
    expect(ok.body.delivery.rentCharge).toBe(385);
    expect(await GrnModel.findOne({ id: grnId }).lean()).toMatchObject({ smallBagPrice: 120, bigBagPrice: 80 });
  });

  it('applies yearlyHybridRates on Transfer Ownership with 0 Hamali, persists snapshot, and keeps GRN base rate', async () => {
    const grnId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-1', grnNumber: 'YR-102', date: new Date('2024-03-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 110, bags: 10, smallBags: 10, bigBags: 0,
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 25 } });

    const trf = await post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId: customerB, movementDate: '2026-12-30', sourceBagCategory: 'Hybrid', sourceQuantity: 10,
      paymentDecision: 'AGREED_PENDING', remarks: 'Transfer with yearly override',
      yearlyHybridRates: { '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } },
    }).expect(200);
    expect(trf.body.grn.bagPrice).toBe(110);

    const bills = await DeliveryChallanModel.find({ facilityId, grnId }).lean();
    expect(bills).toHaveLength(1);
    expect(bills[0]).toMatchObject({
      rentCharge: 4500, billedNetRentAmount: 4500, billedHamaliAmount: 0, billScope: 'PRIOR_STOCK',
      yearlyHybridRates: { '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } },
    });
    expect(bills[0].periodRatesByKey).toMatchObject({
      SEASON_2024: { small: 85, big: 85 }, JANUARY_2025: { small: 85, big: 85 }, FEBRUARY_2025: { small: 85, big: 85 },
      SEASON_2025: { small: 105, big: 105 }, JANUARY_2026: { small: 45, big: 45 }, FEBRUARY_2026: { small: 45, big: 45 },
    });
  });

  it('persists yearlyHybridRates on Merge and Sorting Step 2 with 0 Hamali and zero bill when unsettled periods are empty', async () => {
    const targetId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-1', grnNumber: 'YR-103', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 100, bags: 5, smallBags: 5, bigBags: 0,
    });
    const srcId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-2', grnNumber: 'YR-104', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 100, bags: 5, smallBags: 5, bigBags: 0,
    });
    const freshId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-3', grnNumber: 'YR-105', date: new Date('2026-04-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 100, bags: 4, smallBags: 4, bigBags: 0,
    });
    await GrnModel.updateMany({ id: { $in: [targetId, srcId, freshId] } }, { $set: { hamaliRate: 25 } });

    const mergeRes = await post('internal-movements/merge').send({
      targetGrnId: targetId, sourceGrnIds: [srcId], movementDate: '2026-12-30',
      remarks: 'Merge with yearly overrides', sourceBagCategory: 'Hybrid', sourceQuantity: 5,
      targetBagType: 'Hybrid', targetQuantity: 5,
      yearlyHybridRates: { '2026': { monthlyRate: 75 } },
      targetYearlyHybridRates: { '2026': { monthlyRate: 80 } },
    }).expect(200);
    expect(mergeRes.body.targetGrn.bagPrice).toBe(100);
    const mergeBills = await DeliveryChallanModel.find({ facilityId, grnId: { $in: [targetId, srcId] } }).lean();
    expect(mergeBills).toHaveLength(2);
    expect(mergeBills).toContainEqual(expect.objectContaining({
      grnId: srcId, rentCharge: 875, billedHamaliAmount: 0, yearlyHybridRates: { '2026': { monthlyRate: 75 } },
    }));
    expect(mergeBills).toContainEqual(expect.objectContaining({
      grnId: targetId, rentCharge: 925, billedHamaliAmount: 0, yearlyHybridRates: { '2026': { monthlyRate: 80 } },
    }));

    const sortId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-4', grnNumber: 'YR-106', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 100, bags: 4, smallBags: 4, bigBags: 0,
    });
    await GrnModel.updateOne({ id: sortId }, { $set: { hamaliRate: 25 } });
    await post('internal-movements/repack').send({
      grnId: sortId, movementDate: '2026-12-30', resultingBagType: 'Hybrid', repackedQuantity: 4, repackBagPrice: 100, remarks: 'Sort step 2 yearly rates',
      confirmation: { grnId: sortId, confirmedBagType: 'Hybrid', confirmedBags: 4, yearlyHybridRates: { '2026': { monthlyRate: 85 } } },
    }).expect(200);
    expect(await DeliveryChallanModel.find({ facilityId, grnId: sortId }).lean()).toMatchObject([
      { rentCharge: 780, billedHamaliAmount: 0, billScope: 'PRIOR_STOCK', yearlyHybridRates: { '2026': { monthlyRate: 85 } } },
    ]);

    const trfZero = await post('internal-movements/transfer-ownership').send({
      grnId: freshId, newCustomerId: customerB, movementDate: '2026-12-30',
      sourceBagCategory: 'Hybrid', sourceQuantity: 4, paymentDecision: 'AGREED_PENDING', remarks: 'Same season zero bill',
    }).expect(200);
    expect(trfZero.body.movement).toBeTruthy();
    expect(await DeliveryChallanModel.countDocuments({ facilityId, grnId: freshId })).toBe(0);
  });

  it('rejects crafted API requests overriding locked active repacked Hybrid period across transfer, merge, and repack (F-02)', async () => {
    const grnId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-1', grnNumber: 'YR-107', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'S/B', bags: 6, smallBags: 6, bigBags: 0,
    });
    const peerId = await seedGrn({
      facilityId, customerId: customerA, commodityId, commodityName: 'Mirchi YR',
      chamber: 'CH-2', grnNumber: 'YR-108', date: new Date('2025-03-01'), rentType: 'Seasonal',
      bagType: 'Hybrid', bagPrice: 120, bags: 4, smallBags: 4, bigBags: 0,
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 25, isCompositionVerified: true } });
    await GrnModel.updateOne({ id: peerId }, { $set: { hamaliRate: 25 } });

    await post('internal-movements/repack').send({
      grnId, movementDate: '2025-03-05',
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 6, confirmedSmallBags: 6, confirmedBigBags: 0 },
      resultingBagType: 'Hybrid', repackedQuantity: 6, repackSeasonalBagPrice: 120, repackMonthlyBagPrice: 80, remarks: 'Lock 2025 rate',
    }).expect(200);

    const forged = { '2025': { seasonalRate: 999 } };
    await post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId: customerB, movementDate: '2026-12-30', sourceBagCategory: 'Hybrid',
      sourceQuantity: 6, paymentDecision: 'AGREED_PENDING', remarks: 'Forged lock override', yearlyHybridRates: forged,
    }).expect(400);
    await post('internal-movements/merge').send({
      targetGrnId: peerId, sourceGrnIds: [grnId], movementDate: '2026-12-30',
      remarks: 'Forged source lock override', sourceBagCategory: 'Hybrid', sourceQuantity: 6,
      targetBagType: 'Hybrid', targetQuantity: 4, yearlyHybridRates: forged,
    }).expect(400);
    await post('internal-movements/merge').send({
      targetGrnId: grnId, sourceGrnIds: [peerId], movementDate: '2026-12-30',
      remarks: 'Forged target lock override', sourceBagCategory: 'Hybrid', sourceQuantity: 4,
      targetBagType: 'Hybrid', targetQuantity: 6, targetYearlyHybridRates: forged,
    }).expect(400);
    await post('internal-movements/repack').send({
      grnId, movementDate: '2026-12-30', resultingBagType: 'Hybrid', repackedQuantity: 6,
      repackSeasonalBagPrice: 120, repackMonthlyBagPrice: 80, remarks: 'Forged repack lock override',
      confirmation: { grnId, confirmedBagType: 'Hybrid', confirmedBags: 6, yearlyHybridRates: forged },
    }).expect(400);

    await post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId: customerB, movementDate: '2026-12-30', sourceBagCategory: 'Hybrid',
      sourceQuantity: 6, paymentDecision: 'AGREED_PENDING', remarks: 'Valid 2026 override', yearlyHybridRates: { '2026': { monthlyRate: 90 } },
    }).expect(200);
  });
});
