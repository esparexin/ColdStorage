import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { resolveGrnFacilityTabSummaries } from '../modules/grn/grn-tab-query.helper.js';
import { resolveMovementObligation } from '../modules/internal-movement/handlers/resolve-movement-obligation.js';
import { internalMovementService } from '../modules/internal-movement/internal-movement.service.js';
import { assertRentAllowedForOutward } from '../modules/common/rent-gate.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

describe('PR B1: Exclude del-trf- from delivered bag counts and avoid Hamali double-count', { timeout: 35000 }, () => {
  const facilityId = 'fac-pr-b1';
  const userId = 'usr-pr-b1';
  let customerA = 'cust-prb1-a';
  let customerB = 'cust-prb1-b';
  const commodityId = 'cmd-prb1-potato';

  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
  });

  afterAll(async () => {
    if (originalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetStockCollections();
    await seedOrganizationSettings();
    await seedControllerRates(commodityId);
    await seedFacility({ id: facilityId, code: 'PRB', name: 'PR B1 Facility' });
    customerA = await seedCustomer({ id: 'cust-prb1-a', facilityId, name: 'Farmer B1' });
    customerB = await seedCustomer({ id: 'cust-prb1-b', facilityId, name: 'Trader B1' });
    await CommodityModel.create({
      id: commodityId,
      name: 'Potato B1',
      normalizedName: 'potato b1',
      seasonDuration: 'Seasonal',
      isHamaliApplicable: true,
      hamaliRate: 4,
      isActive: true,
    });
  });

  it('does not double-count Hamali or mark transferred stock as delivered on Seasonal GRN', async () => {
    const grnId = await seedGrn({
      facilityId,
      customerId: customerA,
      customerName: 'Farmer B1',
      commodityId,
      commodityName: 'Potato B1',
      chamber: 'CH-01',
      bags: 100,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 5000,
      smallBags: 100,
      bigBags: 0,
      smallBagPrice: 50,
      bigBagPrice: 80,
      date: new Date('2026-03-01'),
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 4, hamaliAmount: 400 } }).exec();

    await internalMovementService.transferOwnership(
      facilityId,
      {
        grnId,
        newCustomerId: customerB,
        movementDate: new Date('2026-06-15'),
        confirmedSmallBags: 100,
        confirmedBigBags: 0,
        paymentDecision: 'AGREED_PENDING',
        remarks: 'PR B1 seasonal transfer',
      },
      userId,
    );

    const trfChallan = await DeliveryChallanModel.findOne({ grnId, id: /^del-trf-/ }).lean();
    expect(trfChallan?.rentCharge).toBe(5000);

    const summary = await rentService.getRentSummary(facilityId, grnId);
    expect(summary.totalDue).toBe(5000);
    expect(summary.remainingBalance).toBe(5000);

    const grnDoc = await GrnModel.findOne({ id: grnId }).lean().exec();
    if (!grnDoc) throw new Error('Expected GRN doc');
    const gateBefore = await assertRentAllowedForOutward(facilityId, grnDoc);
    expect(gateBefore.rentAmount).toBe(5000);
    expect(gateBefore.remainingBalance).toBe(5000);

    const obligationWithRemaining = await resolveMovementObligation(facilityId, {
      id: grnId,
      rentAmount: grnDoc.rentAmount,
      rentType: 'Seasonal',
      hamaliShare: 400,
      remainingBags: 100,
      totalBags: 100,
    });
    expect(obligationWithRemaining).toBe(5000);

    const tabs = await resolveGrnFacilityTabSummaries(facilityId, 'ACTIVE');
    expect(tabs.deliveredMap.get(grnId) ?? 0).toBe(0);
    expect(tabs.counts.active).toBe(1);
    expect(tabs.counts.partial).toBe(0);

    await rentService.recordPayment(
      facilityId,
      {
        grnId,
        amountPaid: 5000,
        paymentMode: 'Cash',
        paymentDate: new Date('2026-06-20'),
      },
      userId,
    );

    const settled = await rentService.getRentSummary(facilityId, grnId);
    expect(settled.totalPaid).toBe(5000);
    expect(settled.remainingBalance).toBe(0);
    expect(settled.paymentStatus).toBe('Settled');
  });

  it('preserves Monthly zero-rent transfer challan liability for post-transfer collection', async () => {
    const grnId = await seedGrn({
      facilityId,
      customerId: customerA,
      customerName: 'Farmer B1',
      commodityId,
      commodityName: 'Potato B1',
      chamber: 'CH-02',
      bags: 100,
      bagType: 'S',
      rentType: 'Monthly',
      rentAmount: 0,
      smallBags: 100,
      bigBags: 0,
      smallBagPrice: 30,
      bigBagPrice: 50,
      date: new Date('2026-03-01'),
    });

    await internalMovementService.transferOwnership(
      facilityId,
      {
        grnId,
        newCustomerId: customerB,
        movementDate: new Date('2026-03-20'),
        confirmedSmallBags: 100,
        confirmedBigBags: 0,
        paymentDecision: 'AGREED_PENDING',
        remarks: 'PR B1 monthly transfer',
      },
      userId,
    );

    const trfChallan = await DeliveryChallanModel.findOne({ grnId, id: /^del-trf-/ }).lean();
    expect(trfChallan?.rentCharge).toBe(2600);

    const summary = await rentService.getRentSummary(facilityId, grnId);
    expect(summary.totalDue).toBe(2600);
    expect(summary.remainingBalance).toBe(2600);

    const monthlyObligation = await resolveMovementObligation(facilityId, {
      id: grnId,
      rentAmount: 0,
      rentType: 'Monthly',
      hamaliShare: 400,
      remainingBags: 100,
      totalBags: 100,
    });
    expect(monthlyObligation).toBe(2600);

    await rentService.recordPayment(
      facilityId,
      {
        grnId,
        amountPaid: 2600,
        paymentMode: 'UPI',
        paymentDate: new Date('2026-03-25'),
      },
      userId,
    );

    const settled = await rentService.getRentSummary(facilityId, grnId);
    expect(settled.remainingBalance).toBe(0);
    expect(settled.paymentStatus).toBe('Settled');

    const grnDoc = await GrnModel.findOne({ id: grnId }).lean().exec();
    if (!grnDoc) throw new Error('Expected Monthly GRN doc');
    const gateAfter = await assertRentAllowedForOutward(facilityId, grnDoc);
    expect(gateAfter.rentAmount).toBe(2600);
    expect(gateAfter.remainingBalance).toBe(0);
  });
});
