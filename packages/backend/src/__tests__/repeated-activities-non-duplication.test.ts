import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createGrn } from '../modules/grn/handlers/create-grn.handler.js';
import { internalMovementService } from '../modules/internal-movement/internal-movement.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { resetAllFinancialCollections, seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('PR 4 (Q-05): Repeated activities non-duplication & del-rpk- exclusion', { timeout: 35000 }, () => {
  const facilityId = 'fac-q05-repeat';
  const userId = 'usr-q05';
  const commodityId = 'cmd-q05-mirchi';
  let customerA = '';
  let customerB = '';
  let customerC = '';
  const origDates = process.env.ALLOW_HISTORICAL_TESTING_DATES;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
  });

  afterAll(async () => {
    if (origDates !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = origDates;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedOrganizationSettings();
    await seedFacility({ id: facilityId, code: 'Q05', name: 'Q05 Non-Duplication Unit' });
    customerA = await seedCustomer({ id: 'cust-q05-a', facilityId, name: 'Party A' });
    customerB = await seedCustomer({ id: 'cust-q05-b', facilityId, name: 'Party B' });
    customerC = await seedCustomer({ id: 'cust-q05-c', facilityId, name: 'Party C' });
    await CommodityModel.create({
      id: commodityId,
      name: 'Mirchi Q05',
      normalizedName: 'mirchi q05',
      seasonDuration: 'Seasonal',
      isHamaliApplicable: true,
      hamaliRate: 4,
      isActive: true,
    });
    await seedControllerRates(commodityId, { small: 50, big: 80 }, { small: 10, big: 15 });
  });

  it('issues ₹0 Settled bills on repeated Transfer -> Transfer -> Sort -> Source Merge when nothing new is due', async () => {
    const srcId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Party A', commodityId, commodityName: 'Mirchi Q05',
      chamber: 'CH-01', bags: 100, bagType: 'S/B', smallBags: 100, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 5000, smallBagPrice: 50, bigBagPrice: 80, date: new Date('2026-04-10'),
    });
    await GrnModel.updateOne({ id: srcId }, { $set: { hamaliRate: 4, hamaliAmount: 400 } }).exec();

    const targetId = await seedGrn({
      facilityId, customerId: customerC, customerName: 'Party C', commodityId, commodityName: 'Mirchi Q05',
      chamber: 'CH-02', bags: 50, bagType: 'S/B', smallBags: 50, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 2500, smallBagPrice: 50, bigBagPrice: 80, date: new Date('2026-04-10'),
    });

    await internalMovementService.transferOwnership(facilityId, {
      grnId: srcId, newCustomerId: customerB, movementDate: new Date('2026-05-10'),
      confirmedSmallBags: 100, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Transfer 1',
    }, userId);

    await internalMovementService.transferOwnership(facilityId, {
      grnId: srcId, newCustomerId: customerC, movementDate: new Date('2026-06-10'),
      confirmedSmallBags: 100, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Transfer 2',
    }, userId);

    await internalMovementService.sortGrn(facilityId, {
      grnId: srcId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 100, confirmedBigBags: 0,
      paymentMode: 'Cash', paymentDecision: 'AGREED_PENDING',
    }, userId);

    await internalMovementService.mergeGrn(facilityId, {
      targetGrnId: targetId, sourceGrnIds: [srcId], movementDate: new Date('2026-06-20'),
      additionalRentAmount: 0, isRepackSelected: false, destinationChamber: 'CH-02', remarks: 'Merge into target',
    }, userId);

    const challans = await DeliveryChallanModel.find({ facilityId, grnId: srcId, status: 'ISSUED' }).sort({ createdAt: 1 }).lean().exec();
    const trfChallans = challans.filter((c) => c.id.startsWith('del-trf-'));
    const srtChallan = challans.find((c) => c.id.startsWith('del-srt-'));
    const mrgChallan = challans.find((c) => c.id.startsWith('del-mrg-'));

    expect(trfChallans).toHaveLength(2);
    expect(trfChallans[0].rentCharge).toBe(5400);
    expect(trfChallans[1]).toMatchObject({ rentCharge: 0, gpNumber: null });
    expect(srtChallan).toMatchObject({ rentCharge: 0, gpNumber: null });
    expect(mrgChallan).toMatchObject({ rentCharge: 0, gpNumber: null });
    expect(await RentPaymentModel.countDocuments({ grnId: srcId })).toBe(0);

    const summary = await rentService.getRentSummary(facilityId, srcId);
    expect(summary.totalDue).toBe(5400);
    expect(summary.remainingBalance).toBe(5400);
  });

  it('bills only incremental Monthly cycle delta after partial payment on prior del-trf- challan', async () => {
    const grnId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Party A', commodityId, commodityName: 'Mirchi Q05',
      chamber: 'CH-03', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Monthly', rentAmount: 0, smallBagPrice: 30, bigBagPrice: 40, date: new Date('2026-04-05'),
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 4, hamaliAmount: 40 } }).exec();

    // Cycle 1 by 2026-04-20 -> 10 * 30 inclusive = 300 (260 net + 40 hamali)
    await internalMovementService.transferOwnership(facilityId, {
      grnId, newCustomerId: customerB, movementDate: new Date('2026-04-20'),
      confirmedSmallBags: 10, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Month 1 transfer',
    }, userId);
    const firstBill = await DeliveryChallanModel.findOne({ facilityId, grnId, id: /^del-trf-/ }).lean().exec();
    expect(firstBill?.rentCharge).toBe(300);

    await rentService.recordPayment(facilityId, {
      grnId, deliveryId: firstBill!.id, amountPaid: 100, paymentMode: 'Cash', paymentDate: new Date('2026-04-25'),
    }, userId);

    // Cycle 2 by 2026-05-20 -> controller monthly 10 * (10 - 4 hamali) = 60 incremental net => total 360, delta = 60
    await internalMovementService.transferOwnership(facilityId, {
      grnId, newCustomerId: customerC, movementDate: new Date('2026-05-20'),
      confirmedSmallBags: 10, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Month 2 transfer',
    }, userId);

    const trfBills = await DeliveryChallanModel.find({ facilityId, grnId, id: /^del-trf-/ }).sort({ createdAt: 1 }).lean().exec();
    expect(trfBills.map((b) => b.rentCharge)).toEqual([300, 60]);

    const summary = await rentService.getRentSummary(facilityId, grnId);
    expect(summary.totalDue).toBe(360);
    expect(summary.totalPaid).toBe(100);
    expect(summary.remainingBalance).toBe(260);
  });

  it('excludes unpaid standalone del-rpk- from del-mrg- so Repack charges are not double-counted', async () => {
    const { grn: srcGrn } = await createGrn(facilityId, {
      grnNumber: 'Q05-SRC', date: new Date('2026-04-10'), customerId: customerA,
      commodityId, chamber: 'CH-04', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 0, smallBagPrice: 50, bigBagPrice: 80,
    }, userId);
    const targetId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Party A', commodityId, commodityName: 'Mirchi Q05',
      chamber: 'CH-05', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 500, smallBagPrice: 50, bigBagPrice: 80, date: new Date('2026-04-10'),
    });

    // Simulate a standalone unpaid del-rpk- (250) created prior to merging Source into Target without Repack
    await GrnModel.updateOne({ id: srcGrn.id }, { $set: { rentAmount: 500, hamaliRate: 4, hamaliAmount: 40 } }).exec();
    await DeliveryChallanModel.create({
      id: 'del-rpk-q05-standalone', facilityId, challanNumber: 'CHL-Q05-RPK', date: new Date('2026-05-01'),
      grnId: srcGrn.id, grnNumber: srcGrn.grnNumber, customerId: customerA, customerName: 'Party A',
      commodityId, commodityName: 'Mirchi Q05', chamber: 'CH-04', bagType: 'S/B', smallBags: 5, bigBags: 5,
      gpNumber: null, rentCharge: 250, status: 'ISSUED', issuedBy: userId,
      billScope: 'REPACK_NEW_BAGS', remarks: 'Standalone unpaid repack bill',
    });

    await internalMovementService.mergeGrn(facilityId, {
      targetGrnId: targetId, sourceGrnIds: [srcGrn.id], movementDate: new Date('2026-06-15'),
      additionalRentAmount: 0, isRepackSelected: false, destinationChamber: 'CH-05', remarks: 'Merge after standalone repack',
    }, userId);

    const mrgBill = await DeliveryChallanModel.findOne({ facilityId, grnId: srcGrn.id, id: /^del-mrg-/ }).lean().exec();
    expect(mrgBill?.rentCharge).toBe(540); // 500 rent + 40 hamali only, NOT 790 (540 + 250)

    const summary = await rentService.getRentSummary(facilityId, srcGrn.id);
    expect(summary.totalDue).toBe(790); // 540 (storage+hamali) + 250 (repack), NOT 1040
    expect(summary.remainingBalance).toBe(790);
  });
});
