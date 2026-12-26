import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { confirmHybridRate } from '../modules/grn/handlers/confirm-hybrid-rate.handler.js';
import { createGrn } from '../modules/grn/handlers/create-grn.handler.js';
import { createDeliveryWithRetry } from '../modules/delivery/handlers/create-delivery.handler.js';
import { internalMovementService } from '../modules/internal-movement/internal-movement.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

describe('Centralized First-Eligible Hamali & Hybrid Billing Regression', () => {
  const facilityId = 'fac-chb-reg';
  const customerId = 'cust-chb-reg';
  const commodityId = 'cmd-chb-mirchi';
  const commodity3mId = 'cmd-chb-mirchi-3m';
  const userId = 'usr-chb-reg';
  const origEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let seq = 0;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
  });

  afterAll(async () => {
    if (origEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = origEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetStockCollections();
    await Promise.all([
      CommodityRateModel.deleteMany({}),
      mongoose.connection.collection('rentpayments').deleteMany({}),
      mongoose.connection.collection('rentextensions').deleteMany({}),
      mongoose.connection.collection('internalmovements').deleteMany({}),
    ]);
    await FacilityModel.create({ id: facilityId, name: 'Mirchi Cold Storage', code: 'CHB', isActive: true });
    await CustomerModel.create({ id: customerId, name: 'Rao Farmer', facilityIds: [facilityId], isActive: true });
    await CommodityModel.create([
      { id: commodityId, name: 'Mirchi', normalizedName: 'mirchi', seasonDuration: 'Seasonal', isHamaliApplicable: true, hamaliRate: 25, isActive: true },
      { id: commodity3mId, name: 'Mirchi 3M', normalizedName: 'mirchi 3m', seasonDuration: 'Seasonal_3M', isHamaliApplicable: true, hamaliRate: 25, isActive: true },
    ]);
    await CommodityRateModel.create([
      { id: 'cr-mirchi-s', commodityId, rentType: 'Seasonal', smallRate: 135, bigRate: 225, isActive: true, effectiveFrom: new Date('2023-01-01') },
      { id: 'cr-mirchi-m', commodityId, rentType: 'Monthly', smallRate: 40, bigRate: 60, isActive: true, effectiveFrom: new Date('2023-01-01') },
      { id: 'cr-mirchi3m-s', commodityId: commodity3mId, rentType: 'Seasonal', smallRate: 135, bigRate: 225, isActive: true, effectiveFrom: new Date('2023-01-01') },
      { id: 'cr-mirchi3m-m', commodityId: commodity3mId, rentType: 'Monthly', smallRate: 40, bigRate: 60, isActive: true, effectiveFrom: new Date('2023-01-01') },
    ]);
  });

  async function seedSbGrn(opts: { date: string; rentType: 'Seasonal' | 'Monthly' | 'Seasonal_3M'; bags?: number; smallBags?: number; bigBags?: number }) {
    seq += 1;
    const bags = opts.bags ?? ((opts.smallBags ?? 1) + (opts.bigBags ?? 1));
    const rates = opts.rentType === 'Monthly' ? { smallBagPrice: 40, bigBagPrice: 60 } : { smallBagPrice: 135, bigBagPrice: 225 };
    const { grn } = await createGrn(facilityId, {
      grnNumber: `00${seq}`, date: new Date(opts.date), customerId, commodityId: opts.rentType === 'Seasonal' ? commodityId : commodity3mId,
      chamber: 'CH-1', bags, bagType: 'S/B', smallBags: opts.smallBags ?? 1, bigBags: opts.bigBags ?? 1,
      rentType: opts.rentType, rentAmount: 0, ...rates,
    }, userId, { requireRates: true });
    return grn;
  }

  it.each([
    { label: 'January only (1S+1B)', date: '2026-01-02', del: '2026-01-25', rentType: 'Seasonal' as const, expected: 100 },
    { label: 'January-February (1S+1B)', date: '2026-01-02', del: '2026-02-20', rentType: 'Seasonal' as const, expected: 150 },
    { label: 'January-March crossing (1S+1B)', date: '2026-01-02', del: '2026-03-10', rentType: 'Seasonal' as const, expected: 460 },
    { label: 'Three monthly subscriptions (1S+1B)', date: '2026-04-02', del: '2026-06-10', rentType: 'Monthly' as const, expected: 200 },
    { label: 'Multiple renewals 2024->2026 (1S+1B)', date: '2024-01-02', del: '2026-12-05', rentType: 'Seasonal' as const, expected: 1280 },
    { label: 'Seasonal 3M plus one month (1S+1B)', date: '2026-01-02', del: '2026-04-10', rentType: 'Seasonal_3M' as const, expected: 410 },
  ])('$label produces exact ₹$expected with zero duplicate Hamali across bill, summary, payment, and receipt', async ({ date, del, rentType, expected }) => {
    const grn = await seedSbGrn({ date, rentType });
    const out = await createDeliveryWithRetry(facilityId, { grnId: grn.id, date: new Date(del), smallBags: 1, bigBags: 1, bagCategory: 'S/B' }, userId);
    expect(out.delivery.rentCharge).toBe(expected);

    const summary = await rentService.getRentSummary(facilityId, grn.id);
    expect(summary.totalDue).toBe(expected);
    expect(summary.deliveryBills?.reduce((s, b) => s + b.rentCharge, 0)).toBe(expected);

    const paid = await rentService.recordPayment(facilityId, { grnId: grn.id, amountPaid: expected, paymentMode: 'Cash', paymentDate: new Date(del) }, userId);
    expect(paid.summary.remainingBalance).toBe(0);
    expect(paid.summary.paymentStatus).toBe('Settled');

    const receiptHtml = await rentService.renderReceipt(facilityId, paid.payment.receiptNumber, userId);
    expect(receiptHtml).toContain(paid.payment.receiptNumber);
    expect(receiptHtml).toContain(`₹${expected.toFixed(2)}`);
  });

  it('prices Partial Outward quantity-based Hamali without duplicating already-billed Hamali (₹350 total)', async () => {
    const grn = await seedSbGrn({ date: '2026-01-02', rentType: 'Seasonal', bags: 6, smallBags: 3, bigBags: 3 });
    const d1 = await createDeliveryWithRetry(facilityId, { grnId: grn.id, date: new Date('2026-01-20'), smallBags: 2, bigBags: 2, bagCategory: 'S/B' }, userId);
    const d2 = await createDeliveryWithRetry(facilityId, { grnId: grn.id, date: new Date('2026-02-20'), smallBags: 1, bigBags: 1, bagCategory: 'S/B' }, userId);
    expect(d1.delivery.rentCharge).toBe(200);
    expect(d2.delivery.rentCharge).toBe(150);
    const summary = await rentService.getRentSummary(facilityId, grn.id);
    expect(summary.totalDue).toBe(350);
  });

  it('prices Multiple renewals Hybrid (₹225/₹100, Hamali ₹25) at ₹1,075, rejects <= Hamali, and avoids S/B fallback', async () => {
    seq += 1;
    const { grn } = await createGrn(facilityId, {
      grnNumber: `H-${seq}`, date: new Date('2024-01-02'), customerId, commodityId,
      chamber: 'CH-1', bags: 2, bagType: 'Hybrid', bagPrice: 100, rentType: 'Seasonal', rentAmount: 0,
    }, userId, { requireRates: false });

    await expect(
      createDeliveryWithRetry(facilityId, { grnId: grn.id, date: new Date('2026-12-05'), bagCategory: 'Hybrid', quantity: 1 }, userId),
    ).rejects.toThrow(/Confirm Hybrid renewal rate/);
    await CommodityRateModel.updateMany({ commodityId }, { $set: { hamaliSnapshot: 25 } });
    await expect(confirmHybridRate(facilityId, grn.id, { start: '2024-02-01', rate: 25 }, userId)).rejects.toThrow(/must exceed/);
    for (const start of ['2024-02-01', '2024-03-01', '2025-01-01', '2025-02-01', '2025-03-01', '2026-01-01', '2026-02-01', '2026-03-01']) {
      await confirmHybridRate(facilityId, grn.id, { start, rate: start.endsWith('03-01') ? 225 : 100 }, userId);
    }

    const out = await createDeliveryWithRetry(facilityId, {
      grnId: grn.id, date: new Date('2026-12-05'), bagCategory: 'Hybrid', quantity: 1, seasonalBagPrice: 225, monthlyBagPrice: 100,
    }, userId);
    expect(out.delivery.rentCharge).toBe(1075);

    const paid = await rentService.recordPayment(facilityId, {
      grnId: grn.id, deliveryId: out.delivery.id, amountPaid: 1075, paymentMode: 'Cash', paymentDate: new Date('2026-12-05'),
    }, userId);
    const hybridReceipt = await rentService.renderReceipt(facilityId, paid.payment.receiptNumber, userId);
    expect(hybridReceipt).toContain('₹1075.00');

    // A subsequent withdrawal cannot rewrite any confirmed period.
    const outUpdated = await createDeliveryWithRetry(facilityId, {
      grnId: grn.id, date: new Date('2026-12-05'), bagCategory: 'Hybrid', quantity: 1, seasonalBagPrice: 250, monthlyBagPrice: 110,
    }, userId);
    expect(outUpdated.delivery.rentCharge).toBe(1075);
  });
  it('defers Hamali across a combined repack and a transfer with a legacy GENERATE flag', async () => {
      const grn = await seedSbGrn({ date: '2026-04-02', rentType: 'Seasonal', bags: 4, smallBags: 2, bigBags: 2 });
      const sorted = await internalMovementService.repackGrn(facilityId, {
        grnId: grn.id, confirmation: { grnId: grn.id, confirmedBags: 4, confirmedBagType: 'S/B', confirmedSmallBags: 2, confirmedBigBags: 2 },
        resultingBagType: 'S/B', repackedSmallBags: 2, repackedBigBags: 2, remarks: 'Repack once', isCustomerAgreed: false,
      }, userId);
    expect(sorted.grn.hamaliAmount).toBe(0);
    const rpkChallans = await DeliveryChallanModel.find({ facilityId, grnId: grn.id, id: /^del-rpk-/ }).lean().exec();
    expect(rpkChallans).toHaveLength(0);

    const target = await seedSbGrn({ date: '2026-04-02', rentType: 'Monthly', bags: 2, smallBags: 2, bigBags: 0 });
    const buyerId = `${customerId}-buyer`;
    await CustomerModel.create({ id: buyerId, name: 'Buyer Farmer', facilityIds: [facilityId], isActive: true });
    await internalMovementService.transferOwnership(facilityId, {
      grnId: target.id, newCustomerId: buyerId, movementDate: new Date('2026-04-05'), isRepackSelected: true,
      resultingBagType: 'S/B', repackedSmallBags: 2, repackedBigBags: 0, hamaliGenerationMode: 'GENERATE',
      destinationChamber: 'CH-2', paymentDecision: 'AGREED_PENDING', remarks: 'Repack with unpaid GENERATE hamali',
    }, userId);
    const outAfterUnpaid = await createDeliveryWithRetry(facilityId, {
      grnId: target.id, date: new Date('2026-04-20'), smallBags: 2, bigBags: 0, bagCategory: 'S/B',
    }, userId);
    expect(outAfterUnpaid.delivery).toMatchObject({ rentCharge: 80, billedNetRentAmount: 30, billedHamaliAmount: 50 });
  });
});
