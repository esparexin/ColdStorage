import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { RentExtensionModel } from '../database/models/rent-extension.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { SystemSettingsModel } from '../database/models/system-settings.model.js';
import { calculateGrnMonthlyOccupancyRent, calculateGrnSeasonalOccupancyRent } from '../modules/common/occupancy-rent.js';
import { generateStorageOccupancyReport } from '../modules/common/storage-audit-report.js';
import { readLedgerBalanceMany, readLedgerNetDeliveredMany, readLedgerStockSnapshotsMany } from '../modules/inventory/ledger-balance.js';
import { rentService } from '../modules/rent/rent.service.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';

describe('PERF-05 — Rent, Ledger & Occupancy Optimization + Financial Parity', () => {
  let facilityId: string;
  let otherFacilityId: string;
  let customerId: string;

  beforeAll(connectToTestDatabase);
  afterAll(disconnectTestDatabase);
  afterEach(() => vi.restoreAllMocks());

  beforeEach(async () => {
    await resetStockCollections();
    await SystemSettingsModel.findOneAndUpdate(
      { _id: 'SYSTEM_SETTINGS' },
      { $set: { orgName: 'ColdCo Test' } },
      { upsert: true },
    ).exec();
    await CommodityModel.findOneAndUpdate(
      { id: 'cmd-p5' },
      { $set: { name: 'Potato P5', normalizedName: 'potato p5', isActive: true, isHamaliApplicable: true, hamaliRate: 5 } },
      { upsert: true },
    ).exec();
    await CommodityRateModel.deleteMany({ commodityId: 'cmd-p5' }).exec();
    await CommodityRateModel.create([
      { id: 'crt-p5-m', commodityId: 'cmd-p5', rentType: 'Monthly', effectiveFrom: new Date('2026-01-01'), smallRate: 10, bigRate: 15, isActive: true },
      { id: 'crt-p5-s', commodityId: 'cmd-p5', rentType: 'Seasonal', effectiveFrom: new Date('2026-01-01'), smallRate: 40, bigRate: 60, isActive: true },
    ]);
    facilityId = await seedFacility({ name: 'PERF05 Primary' });
    otherFacilityId = await seedFacility({ name: 'PERF05 Secondary' });
    customerId = await seedCustomer({ facilityId, name: 'Kaveri Farms' });
  });

  async function seedChallan(opts: { id: string; grnId: string; grnNumber: string; challanNumber: string; rentCharge: number; smallBags?: number; bigBags?: number; date?: Date; recordTx?: boolean }) {
    const sb = opts.smallBags ?? 10;
    const bb = opts.bigBags ?? 0;
    const d = opts.date ?? new Date('2026-04-10T00:00:00Z');
    await DeliveryChallanModel.create({
      id: opts.id, facilityId, grnId: opts.grnId, grnNumber: opts.grnNumber, challanNumber: opts.challanNumber,
      customerId, customerName: 'Kaveri Farms', commodityId: 'cmd-p5', commodityName: 'Potato P5', chamber: 'CH-1',
      date: d, smallBags: sb, bigBags: bb, status: 'ISSUED',
      rentCharge: opts.rentCharge, issuedBy: 'usr-1', createdAt: d, updatedAt: d,
    });
    if (opts.recordTx !== false && sb + bb > 0) {
      await InventoryTransactionModel.create({
        id: `tx-${opts.id}`, facilityId, grnId: opts.grnId, grnNumber: opts.grnNumber, commodityId: 'cmd-p5', chamber: 'CH-1',
        transactionType: 'OUTWARD_DELIVERY', referenceType: 'DELIVERY', referenceId: opts.id,
        smallQuantity: sb, bigQuantity: bb, balanceBefore: 100, balanceAfter: 100 - sb - bb, createdBy: 'usr-1', createdAt: d,
      });
    }
  }

  it('eliminates N+1 in generateStorageOccupancyReport across 12 GRNs with single-GRN parity and facility isolation', async () => {
    const inwardDate = new Date('2026-02-15T00:00:00Z');
    const grnIds: string[] = [];
    for (let i = 0; i < 12; i++) {
      const gid = await seedGrn({
        facilityId, customerId, commodityId: 'cmd-p5', chamber: 'CH-1', bags: 50, smallBags: 50, bigBags: 0,
        commodityName: 'Potato P5', rentType: i % 2 === 0 ? 'Monthly' : 'Seasonal', rentMonths: i % 2 === 0 ? 1 : null,
        bagPrice: i % 2 === 0 ? 10 : 40, rentAmount: i % 2 === 0 ? 500 : 2000,
        grnNumber: `GRN-P5-${String(i).padStart(3, '0')}`, date: inwardDate,
      });
      grnIds.push(gid);
      if (i % 3 === 0) {
        await seedChallan({ id: `del-p5-${i}`, grnId: gid, grnNumber: `GRN-P5-${i}`, challanNumber: `DC-${i}`, rentCharge: 300, smallBags: 20, date: new Date('2026-03-20T00:00:00Z') });
      }
    }
    const otherCust = await seedCustomer({ facilityId: otherFacilityId, name: 'Other Cust' });
    await seedGrn({
      facilityId: otherFacilityId, customerId: otherCust, commodityId: 'cmd-p5', chamber: 'CH-9',
      bags: 99, smallBags: 99, bigBags: 0, rentType: 'Seasonal', rentAmount: 9900, grnNumber: 'GRN-OTHER-01', date: inwardDate,
    });

    const grnFindSpy = vi.spyOn(GrnModel, 'find');
    const grnOneSpy = vi.spyOn(GrnModel, 'findOne');
    const txSpy = vi.spyOn(InventoryTransactionModel, 'find');
    const movSpy = vi.spyOn(InternalMovementModel, 'find');
    const delFindSpy = vi.spyOn(DeliveryChallanModel, 'find');
    const delAggSpy = vi.spyOn(DeliveryChallanModel, 'aggregate');
    const payAggSpy = vi.spyOn(RentPaymentModel, 'aggregate');
    const extAggSpy = vi.spyOn(RentExtensionModel, 'aggregate');
    const cmdFindSpy = vi.spyOn(CommodityModel, 'find');

    const report = await generateStorageOccupancyReport(facilityId, { view: 'movement' });
    const totalDbCalls =
      grnFindSpy.mock.calls.length + grnOneSpy.mock.calls.length + txSpy.mock.calls.length +
      movSpy.mock.calls.length + delFindSpy.mock.calls.length + delAggSpy.mock.calls.length +
      payAggSpy.mock.calls.length + extAggSpy.mock.calls.length + cmdFindSpy.mock.calls.length;

    expect(grnOneSpy).not.toHaveBeenCalled();
    expect(totalDbCalls).toBeLessThanOrEqual(8);
    expect(report.items.some((it) => it.grnNumber === 'GRN-OTHER-01')).toBe(false);

    vi.restoreAllMocks();
    const monthlyReport = await generateStorageOccupancyReport(facilityId, { view: 'monthly' });
    const singleMonthly = await calculateGrnMonthlyOccupancyRent(facilityId, grnIds[0]);
    const grn0MonthlyRows = monthlyReport.items.filter((it) => it.grnId === grnIds[0]);
    expect(grn0MonthlyRows).toHaveLength(singleMonthly!.periods.length);
    expect(grn0MonthlyRows.map((r) => r.calculatedRent)).toEqual(singleMonthly!.periods.map((p) => p.calculatedCharge));

    const seasonalReport = await generateStorageOccupancyReport(facilityId, { view: 'seasonal' });
    const singleSeasonal = await calculateGrnSeasonalOccupancyRent(facilityId, grnIds[1]);
    const grn1SeasonalRow = seasonalReport.items.find((it) => it.grnId === grnIds[1]);
    expect(grn1SeasonalRow?.calculatedRent).toBe(singleSeasonal!.calculatedCharge);
  });

  it('reduces getRentSummary, getRentSummariesForFacility, and renderReceipt scans while preserving all classifications and receipt parity', async () => {
    const grnId = await seedGrn({
      facilityId, customerId, commodityId: 'cmd-p5', chamber: 'CH-1', bagType: 'S+B', bags: 100, smallBags: 60, bigBags: 40,
      commodityName: 'Potato P5', rentType: 'Seasonal', smallBagPrice: 40, bigBagPrice: 60, rentAmount: 4000,
      grnNumber: 'GRN-FIN-001', date: new Date('2026-01-10T00:00:00Z'),
    });
    await seedChallan({ id: 'del-out-1', grnId, grnNumber: 'GRN-FIN-001', challanNumber: 'DC-1', rentCharge: 600, smallBags: 20, bigBags: 10 });
    await seedChallan({ id: 'del-trf-1', grnId, grnNumber: 'GRN-FIN-001', challanNumber: 'TRF-1', rentCharge: 120, recordTx: false });
    await seedChallan({ id: 'del-srt-1', grnId, grnNumber: 'GRN-FIN-001', challanNumber: 'SRT-1', rentCharge: 80, recordTx: false });
    await seedChallan({ id: 'del-mrg-1', grnId, grnNumber: 'GRN-FIN-001', challanNumber: 'MRG-1', rentCharge: 50, recordTx: false });
    await seedChallan({ id: 'del-rpk-1', grnId, grnNumber: 'GRN-FIN-001', challanNumber: 'RPK-1', rentCharge: 90, recordTx: false });
    await RentExtensionModel.create({
      id: 'ext-1', facilityId, grnId, grnNumber: 'GRN-FIN-001', seasonYear: 2026, period: 'SEASON',
      snapshotDate: new Date('2026-03-01T00:00:00Z'), snapshotBags: 70, bagRate: 40,
      calculatedAmount: 2800, finalAmount: 2600, finalizedBy: 'usr-1', finalizedAt: new Date('2026-03-02T00:00:00Z'),
    });
    await RentPaymentModel.create({
      id: 'rp-partial', facilityId, grnId, grnNumber: 'GRN-FIN-001', receiptNumber: 'RRCPT-P5-001',
      deliveryId: 'del-out-1', challanNumber: 'DC-1', amountPaid: 400, paymentMode: 'Cash',
      paymentDate: new Date('2026-04-11T00:00:00Z'), createdBy: 'usr-1',
    });

    // Verify single-pass ledger snapshot matches canonical helpers byte-for-byte
    const [snaps, oldBal, oldDel] = await Promise.all([
      readLedgerStockSnapshotsMany(facilityId, [grnId]),
      readLedgerBalanceMany(facilityId, [grnId]),
      readLedgerNetDeliveredMany(facilityId, [grnId]),
    ]);
    expect(snaps.get(grnId)?.balance).toEqual(oldBal.get(grnId));
    expect(snaps.get(grnId)?.netDelivered).toEqual(oldDel.get(grnId));

    const delFindSpy = vi.spyOn(DeliveryChallanModel, 'find');
    const delAggSpy = vi.spyOn(DeliveryChallanModel, 'aggregate');
    const txAggSpy = vi.spyOn(InventoryTransactionModel, 'aggregate');
    const grnOneSpy = vi.spyOn(GrnModel, 'findOne');
    const payFindSpy = vi.spyOn(RentPaymentModel, 'find');

    const single = await rentService.getRentSummary(facilityId, grnId);
    expect(delAggSpy).not.toHaveBeenCalled();
    expect(delFindSpy).toHaveBeenCalledTimes(1);
    expect(txAggSpy).toHaveBeenCalledTimes(1);

    delFindSpy.mockClear(); delAggSpy.mockClear(); txAggSpy.mockClear();
    const list = await rentService.getRentSummariesForFacility(facilityId);
    expect(delAggSpy).not.toHaveBeenCalled();
    expect(delFindSpy).toHaveBeenCalledTimes(1);
    expect(txAggSpy).toHaveBeenCalledTimes(1);
    expect(list[0]).toEqual(single);

    // Total due preserves Seasonal obligation SSOT: GRN rent (4000) + hamali (500) + repack (90) + extension (2600)
    expect(single.deliveredBags).toBe(30);
    expect(single.remainingBags).toBe(70);
    expect(single.totalDue).toBe(7190);
    expect(single.totalPaid).toBe(400);
    expect(single.remainingBalance).toBe(6790);
    expect(single.paymentStatus).toBe('Not Settled');
    expect(single.rentState).toBe('PENDING');
    expect(single.deliveryBills).toHaveLength(5);

    delFindSpy.mockClear(); txAggSpy.mockClear(); grnOneSpy.mockClear(); payFindSpy.mockClear();
    const html = await rentService.renderReceipt(facilityId, 'RRCPT-P5-001', 'usr-1');
    expect(grnOneSpy).toHaveBeenCalledTimes(1);
    expect(txAggSpy).toHaveBeenCalledTimes(1);
    expect(delFindSpy).toHaveBeenCalledTimes(1);
    expect(payFindSpy).toHaveBeenCalledTimes(1);
    expect(html).toContain('RRCPT-P5-001');
    expect(html).toContain('DC-1');

    // Recording settlement of remaining balance updates summary accurately
    await rentService.recordPayment(facilityId, { grnId, amountPaid: 6790, paymentMode: 'UPI', paymentDate: new Date() }, 'usr-1');
    const settled = await rentService.getRentSummary(facilityId, grnId);
    expect(settled.remainingBalance).toBe(0);
    expect(settled.paymentStatus).toBe('Settled');
  });
});
