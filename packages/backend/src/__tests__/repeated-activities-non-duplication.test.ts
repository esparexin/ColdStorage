import { grnService } from '../modules/grn/grn.service.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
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

  afterEach(() => { vi.useRealTimers(); });

  it('Option A saves confirmation and repack once, defers active rent and charges Hamali only on dispatch', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-05T08:00:00Z') });
    const grnId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Party A', commodityId, commodityName: 'Mirchi Q05',
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 0, smallBagPrice: 50, bigBagPrice: 80, date: new Date('2025-05-10'),
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 4, hamaliAmount: 0 } });
    const input = {
      grnId, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0 },
      resultingBagType: 'S/B', isCustomerAgreed: true, repackedSmallBags: 8, repackedBigBags: 0,
      destinationChamber: 'CH-01', remarks: 'Physical repacking', idempotencyKey: 'option-a-repack',
    } as const;
    await expect(internalMovementService.repackGrn(facilityId, { ...input, repackedSmallBags: 0 }, userId)).rejects.toThrow();
    expect(await DeliveryChallanModel.countDocuments({ grnId })).toBe(0);
    expect((await GrnModel.findOne({ id: grnId }))?.bags).toBe(10);
    const result = await internalMovementService.repackGrn(facilityId, input, userId);
    await internalMovementService.repackGrn(facilityId, input, userId);
    expect(result.grn).toMatchObject({ bags: 8, activeNetRent: null, rentAmount: 0 });
    expect((await grnService.getGrnById(grnId))?.activeNetRent).toBe(368);
    const prior = await DeliveryChallanModel.find({ grnId }).lean();
    expect(prior).toHaveLength(1);
    expect(prior[0]).toMatchObject({ rentCharge: 580, billedHamaliAmount: 0, billScope: 'PRIOR_STOCK' });
    expect((await rentService.getRentSummary(facilityId, grnId)).totalDue).toBe(580);
    await deliveryService.createDelivery(facilityId, {
      grnId, date: new Date(), smallBags: 3, bigBags: 0, gpNumber: 'GP-A', vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu',
    }, userId);
    expect(await DeliveryChallanModel.findOne({ grnId, billScope: 'OUTWARD' }).lean()).toMatchObject({
      rentCharge: 150, billedHamaliAmount: 12, billedNetRentAmount: 138,
    });
    expect((await rentService.getRentSummary(facilityId, grnId)).totalDue).toBe(730);
    expect((await GrnModel.findOne({ id: grnId }))?.activeNetRent).toBe(230);
    expect(await RentPaymentModel.countDocuments({ grnId })).toBe(0);
    const { payment } = await rentService.recordPayment(facilityId, {
      grnId, deliveryId: prior[0].id, amountPaid: 580, paymentMode: 'Cash', paymentDate: new Date(),
    }, userId);
    expect(await rentService.renderReceipt(facilityId, payment.receiptNumber, userId)).toContain(prior[0].challanNumber);
    expect((await rentService.getRentSummary(facilityId, grnId)).remainingBalance).toBe(150);
  });

  it('Option A preserves paid bills across transfer and merge and excludes the running month', async () => {
    const grnId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Party A', commodityId, commodityName: 'Mirchi Q05',
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Monthly', rentAmount: 0, smallBagPrice: 10, bigBagPrice: 15, date: new Date('2026-04-05'),
    });
    await GrnModel.updateOne({ id: grnId }, { $set: { hamaliRate: 4, hamaliAmount: 0, activeHamaliRate: 4 } });
    const transfer = await internalMovementService.transferOwnership(facilityId, {
      grnId, newCustomerId: customerB, movementDate: new Date('2026-05-10'),
      confirmedSmallBags: 10, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Transfer once',
    }, userId);
    expect(transfer.grn).toMatchObject({ activeNetRent: 60, rentAmount: 0 });
    const prior = await DeliveryChallanModel.findOne({ grnId }).lean();
    expect(prior).toMatchObject({ rentCharge: 60, billedHamaliAmount: 0 });
    await RentPaymentModel.create({
      id: 'rp-option-a', facilityId, grnId, grnNumber: prior!.grnNumber, deliveryId: prior!.id,
      receiptNumber: 'RRCPT-26-27-0100', amountPaid: 30, paymentMode: 'Cash', paymentDate: new Date('2026-05-11'), createdBy: userId,
    });
    const payment = await RentPaymentModel.findOne({ grnId }).lean();
    const targetGrnId = await seedGrn({
      facilityId, customerId: customerB, customerName: 'Party B', commodityId, commodityName: 'Mirchi Q05',
      chamber: 'CH-02', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Monthly', rentAmount: 0, smallBagPrice: 10, bigBagPrice: 15, date: new Date('2026-06-10'),
    });
    const merged = await internalMovementService.mergeGrn(facilityId, {
      targetGrnId, sourceGrnIds: [grnId], movementDate: new Date('2026-06-12'),
      additionalRentAmount: 0, isRepackSelected: false, destinationChamber: 'CH-02', remarks: 'Merge into target',
    }, userId);
    expect(merged.targetGrn).toMatchObject({ activeNetRent: 120, bags: 20, rentAmount: 0 });
    expect(await DeliveryChallanModel.findOne({ id: prior!.id }).lean()).toEqual(prior);
    expect(await RentPaymentModel.find({ grnId }).lean()).toEqual([payment]);
    expect(await DeliveryChallanModel.countDocuments({ grnId: targetGrnId })).toBe(0);
    expect(await DeliveryChallanModel.findOne({ grnId, id: /^del-mrg-/ }).lean()).toMatchObject({ rentCharge: 60, billedHamaliAmount: 0 });
    expect(await rentService.getRentSummary(facilityId, grnId)).toMatchObject({ totalDue: 120, totalPaid: 30, remainingBalance: 90 });
  });

  it('preserves historical dues without zero bills on repeated transfers, sorting and merge', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T08:00:00Z') });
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

    await internalMovementService.repackGrn(facilityId, {
      grnId: srcId, resultingBagType: 'S/B', repackedSmallBags: 100, repackedBigBags: 0,
      isCustomerAgreed: false, remarks: 'Sorting and repacking',
      confirmation: { grnId: srcId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 100, confirmedBigBags: 0 },
    }, userId);

    await internalMovementService.mergeGrn(facilityId, {
      targetGrnId: targetId, sourceGrnIds: [srcId], movementDate: new Date('2026-06-15T08:00:00Z'),
      additionalRentAmount: 0, isRepackSelected: false, destinationChamber: 'CH-02', remarks: 'Merge into target',
    }, userId);

    const challans = await DeliveryChallanModel.find({ facilityId, grnId: srcId, status: 'ISSUED' }).sort({ createdAt: 1 }).lean().exec();
    expect(challans).toEqual([]);
    expect(await GrnModel.findOne({ id: srcId }).lean()).toMatchObject({ rentAmount: 5000, hamaliAmount: 400 });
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

    // Cycle 1 completed by May 20 at the agreed net rate of 26.
    await internalMovementService.transferOwnership(facilityId, {
      grnId, newCustomerId: customerB, movementDate: new Date('2026-05-20'),
      confirmedSmallBags: 10, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Month 1 transfer',
    }, userId);
    const firstBill = await DeliveryChallanModel.findOne({ facilityId, grnId, id: /^del-trf-/ }).lean().exec();
    expect(firstBill?.rentCharge).toBe(260);

    await RentPaymentModel.create({
      id: 'rp-first-transfer', facilityId, grnId, grnNumber: firstBill!.grnNumber,
      deliveryId: firstBill!.id, receiptNumber: 'RRCPT-26-27-0100',
      amountPaid: 100, paymentMode: 'Cash', paymentDate: new Date('2026-05-25'), createdBy: userId,
    });

    // Cycle 2 by 2026-06-20 -> controller monthly 10 * (10 - 4 hamali) = 60 incremental net => total 320, delta = 60
    await internalMovementService.transferOwnership(facilityId, {
      grnId, newCustomerId: customerC, movementDate: new Date('2026-06-20'),
      confirmedSmallBags: 10, confirmedBigBags: 0, paymentDecision: 'AGREED_PENDING', remarks: 'Month 2 transfer',
    }, userId);

    const trfBills = await DeliveryChallanModel.find({ facilityId, grnId, id: /^del-trf-/ }).sort({ createdAt: 1 }).lean().exec();
    expect(trfBills.map((b) => b.rentCharge)).toEqual([260, 60]);

    const summary = await rentService.getRentSummary(facilityId, grnId);
    expect(summary.totalDue).toBe(320);
    expect(summary.totalPaid).toBe(100);
    expect(summary.remainingBalance).toBe(220);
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
    expect(mrgBill).toBeNull(); // The stored obligation and prior repack bill are both preserved.

    const summary = await rentService.getRentSummary(facilityId, srcGrn.id);
    expect(summary.totalDue).toBe(790); // 540 (storage+hamali) + 250 (repack), NOT 1040
    expect(summary.remainingBalance).toBe(790);
  });
});
