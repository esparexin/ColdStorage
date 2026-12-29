import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { getGrnMovementHistory } from '../modules/common/grn-movement-history.js';
import { computeMonthlyOccupancyFromHistory } from '../modules/common/occupancy-rent.js';
import { generateStorageOccupancyReport } from '../modules/common/storage-audit-report.js';
import { buildGrnDocumentDto, buildReceiptDocumentDto } from '../modules/documents/grn-document.builder.js';
import { buildMergeShiftingInvoiceDto } from '../modules/documents/merge-shifting-invoice.builder.js';
import { resolveReceiptBillingCycle } from '../modules/rent/handlers/rent-receipt-format.helper.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { resetAllFinancialCollections } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-scope4-parity';

describe('Scope 4 Real API: 4-Bucket CSV Exports, Merge Invoice, Movement History & Calendar Docs', () => {
  useHistoricalTestingDates();
  let token: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token } = await seedAuth({
      userId: 'usr-scope4', username: 'scope4.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'S4P', name: 'Scope 4 Parity Facility' });
    customerId = await seedCustomer({ id: 'cust-s4', facilityId, name: 'Surya Cold Farmers' });
    const comm = await CommodityModel.create({
      id: 'cmd-s4-mirchi', name: 'Mirchi S4', normalizedName: 'mirchi s4',
      seasonDuration: 'Seasonal', isActive: true, isHamaliApplicable: true, hamaliRate: 5,
    });
    commodityId = comm.id;
    await CommodityRateModel.create([
      { id: 'cr-s4-s', commodityId, rentType: 'Seasonal', effectiveFrom: new Date('2024-01-01'), smallRate: 135, bigRate: 225, isActive: true },
      { id: 'cr-s4-m', commodityId, rentType: 'Monthly', effectiveFrom: new Date('2024-01-01'), smallRate: 30, bigRate: 45, isActive: true },
    ]);
  });

  it('exports 4-bucket Unclassified & Hybrid totals cleanly in ledger CSV while keeping 12 headers', async () => {
    await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '4101', date: '2026-01-15T00:00:00+05:30', commodityId, customerId, chamber: 'Ch 1', rentType: 'Seasonal', bags: 10,
    }).expect(201);
    await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '4102', date: '2026-04-10T00:00:00+05:30', commodityId, customerId, chamber: 'Ch 2', bagType: 'Hybrid', rentType: 'Seasonal', bags: 25,
    }).expect(201);

    const ledgerRes = await request(app).get(`/api/facilities/${facilityId}/export/inventory-ledger`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    const lines = ledgerRes.text.trim().split(/\r?\n/);
    expect(lines[0]).toBe('createdAt,transactionType,grnNumber,chamber,commodityId,bagType,smallQuantity,bigQuantity,quantity,referenceType,referenceId,createdBy');
    const row4101 = lines.find((l) => l.includes(',4101,'))?.split(',');
    const row4102 = lines.find((l) => l.includes(',4102,'))?.split(',');
    expect(row4101?.slice(6, 9)).toEqual(['0', '0', '10']);
    expect(row4102?.slice(6, 9)).toEqual(['0', '0', '25']);

    // Legacy Jan Monthly GRN transitions cleanly to Seasonal across March 1 in GRN CSV, GRN Doc, Receipt & Audit Report,
    // while keeping its pre-transition Monthly cycle when receipt paymentDate is still inside January.
    await GrnModel.updateOne({ grnNumber: '4101' }, { $set: { rentType: 'Monthly' } }).exec();
    const grn4101 = await GrnModel.findOne({ grnNumber: '4101' }).lean().exec();
    const grnCsvRes = await request(app).get(`/api/facilities/${facilityId}/export/grns`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    const grn4101Row = grnCsvRes.text.split(/\r?\n/).find((l) => l.startsWith('4101,'))?.split(',');
    expect(grn4101Row?.[10]).toBe('Seasonal');

    const docDto = await buildGrnDocumentDto(facilityId, grn4101!.id, 'usr-scope4');
    const rcptDto = await buildReceiptDocumentDto(facilityId, grn4101!.id, 'usr-scope4');
    expect(docDto.rentType).toBe('Seasonal');
    expect(rcptDto.rentType).toBe('Seasonal');
    expect(resolveReceiptBillingCycle(grn4101!.date, 'Monthly', new Date('2026-01-25'))).toContain('–');

    const report = await generateStorageOccupancyReport(facilityId, { view: 'movement', grnId: grn4101!.id });
    expect(report.items[0]?.month).toBe('2026-01');
  });

  it('prints exact Unclassified/Hybrid movedBags in Merge Invoice and preserves historical S/B movement rows across repack', async () => {
    const src1 = await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '4201', date: '2026-04-05T00:00:00+05:30', commodityId, customerId, chamber: 'Ch 1', rentType: 'Seasonal', bags: 10,
    }).expect(201);
    const src2 = await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '4202', date: '2026-04-06T00:00:00+05:30', commodityId, customerId, chamber: 'Ch 1', bagType: 'Hybrid', rentType: 'Seasonal', bags: 15,
    }).expect(201);
    const tgt = await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '4203', date: '2026-04-07T00:00:00+05:30', commodityId, customerId, chamber: 'Ch 2', rentType: 'Seasonal', bags: 20,
    }).expect(201);

    // Partial 3S+2B outward on 4203 before merge/repack
    await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId: tgt.body.grn.id, date: '2026-04-09T00:00:00+05:30', smallBags: 3, bigBags: 2,
      gpNumber: 'GP-4203', vehicleNumber: 'AP26TA4203', driverName: 'Ramesh',
    }).expect(201);

    const mergeRes = await request(app).post(`/api/facilities/${facilityId}/internal-movements/merge`).set('Authorization', `Bearer ${token}`).send({
      targetGrnId: tgt.body.grn.id, sourceGrnIds: [src1.body.grn.id, src2.body.grn.id],
      movementDate: '2026-04-12T00:00:00+05:30', destinationChamber: 'Ch 2',
      isRepackSelected: true, sourceBagType: 'Hybrid', repackedBagCount: 40, repackBagPrice: 200,
      targetBagType: 'S/B', targetSmallBags: 10, targetBigBags: 5,
      sourceConfirmations: {
        [src1.body.grn.id]: { bagType: 'S/B', smallBags: 10, bigBags: 0 },
        [src2.body.grn.id]: { bagType: 'Hybrid', quantity: 15, bagPrice: 200 },
      },
      remarks: 'Scope 4 merge invoice verification',
    }).expect(200);

    const invoice = await buildMergeShiftingInvoiceDto(facilityId, mergeRes.body.movement.id, 'usr-scope4');
    expect(invoice.sourceLots.find((l) => l.grnNumber === '4201')?.movedBags).toBe(10);
    expect(invoice.sourceLots.find((l) => l.grnNumber === '4202')?.movedBags).toBe(15);

    const history = await getGrnMovementHistory(facilityId, tgt.body.grn.id);
    expect(history!.entries[0]).toMatchObject({ type: 'INWARD', smallBags: null, bigBags: null, bagType: 'S/B' });
    expect(history!.entries[1]).toMatchObject({ type: 'PARTIAL_OUTWARD', smallBags: 3, bigBags: 2, deliveredBags: 5 });
    const repackIn = history!.entries.find((e) => e.receivedBags === 40 && e.type !== 'INWARD');
    expect(repackIn?.bagType).toBe('Hybrid');
  });

  it('resolves date-effective rateHistory display fallback without fabricating earlier prices or mutating dues', async () => {
    await CommodityRateModel.updateOne(
      { id: 'cr-s4-s' },
      {
        $set: {
          effectiveFrom: new Date('2026-01-01'), smallRate: 150, bigRate: 240,
          rateHistory: [{ version: 1, smallRate: 115, bigRate: 190, hamaliSnapshot: 4, effectiveFrom: new Date('2024-01-01'), effectiveTo: new Date('2026-01-01'), changedAt: new Date('2026-01-01'), changedBy: 'usr-scope4' }],
        },
      },
    );
    const g2025 = await seedGrn({
      facilityId, customerId, commodityId, chamber: 'Ch 1', grnNumber: '4301',
      date: new Date('2025-05-10'), bags: 10, smallBags: 10, bigBags: 0, bagType: 'S', rentType: 'Seasonal',
      rentAmount: 0, smallBagPrice: null, bigBagPrice: null, bagPrice: null,
    });
    const g2023 = await seedGrn({
      facilityId, customerId, commodityId, chamber: 'Ch 1', grnNumber: '4302',
      date: new Date('2023-05-10'), bags: 10, smallBags: 10, bigBags: 0, bagType: 'S', rentType: 'Seasonal',
      rentAmount: 0, smallBagPrice: null, bigBagPrice: null, bagPrice: null,
    });

    const single2025 = await rentService.getRentSummary(facilityId, g2025);
    const single2023 = await rentService.getRentSummary(facilityId, g2023);
    const listed = await rentService.getRentSummariesForFacility(facilityId, [g2025, g2023]);
    expect(single2025).toMatchObject({ smallBagPrice: 115, bigBagPrice: 190, totalDue: 0 });
    expect(single2023).toMatchObject({ smallBagPrice: 0, bigBagPrice: 0, totalDue: 0 });
    expect(listed.find((r) => r.grnId === g2025)?.smallBagPrice).toBe(115);
    expect(listed.find((r) => r.grnId === g2023)?.smallBagPrice).toBe(0);
  });

  it('preserves historical Jan Monthly receipts & pre-March merge occupancy while transitioning post-March views', async () => {
    await CommodityRateModel.updateOne(
      { id: 'cr-s4-s' },
      { $set: { effectiveFrom: new Date('2026-01-01'), smallRate: 150, bigRate: 240, rateHistory: [{ version: 1, smallRate: 110, bigRate: 180, hamaliSnapshot: 4, effectiveFrom: new Date('2024-01-01'), effectiveTo: new Date('2026-01-01'), changedAt: new Date('2026-01-01'), changedBy: 'usr-scope4' }] } },
    );
    const grnId = await seedGrn({
      facilityId, customerId, commodityId, chamber: 'Ch 1', grnNumber: '4303',
      date: new Date('2025-01-10T12:00:00+05:30'), bags: 10, smallBags: 10, bigBags: 0, bagType: 'S',
      rentType: 'Monthly', rentMonths: 1, rentAmount: 0, smallBagPrice: null, bigBagPrice: null, bagPrice: null,
    });
    await RentPaymentModel.create([
      { id: 'pay-s4-jan', facilityId, grnId, grnNumber: '4303', receiptNumber: 'REC-S4-JAN', customerId, customerName: 'Surya Cold Farmers', amountPaid: 100, paymentMode: 'Cash', paymentDate: new Date('2025-01-20T12:00:00+05:30'), createdBy: 'usr-scope4' },
      { id: 'pay-s4-apr', facilityId, grnId, grnNumber: '4303', receiptNumber: 'REC-S4-APR', customerId, customerName: 'Surya Cold Farmers', amountPaid: 200, paymentMode: 'Cash', paymentDate: new Date('2025-04-05T12:00:00+05:30'), createdBy: 'usr-scope4' },
    ]);

    const htmlJan = await rentService.renderReceipt(facilityId, 'REC-S4-JAN', 'usr-scope4');
    const htmlApr = await rentService.renderReceipt(facilityId, 'REC-S4-APR', 'usr-scope4');
    expect(htmlJan).toContain('10 Jan 2025');
    expect(htmlJan).toContain('Small: ₹110.00 | Big: ₹180.00');
    expect(htmlApr).toContain('Season total (Mar');

    const grnDoc = await GrnModel.findOne({ id: grnId }).lean().exec();
    const history = await getGrnMovementHistory(facilityId, grnId);
    const occJan = computeMonthlyOccupancyFromHistory(grnDoc as never, history!, { asOfDate: new Date('2025-01-25T12:00:00+05:30') });
    const occFebMerge = computeMonthlyOccupancyFromHistory(grnDoc as never, history!, { asOfDate: new Date('2025-02-15T12:00:00+05:30') });
    const occApr = computeMonthlyOccupancyFromHistory(grnDoc as never, history!, { asOfDate: new Date('2025-04-05T12:00:00+05:30') });
    expect(occJan.rentType).toBe('Monthly');
    expect(occFebMerge.rentType).toBe('Monthly');
    expect(occFebMerge.totalOccupancyCharge).toBe(occJan.totalOccupancyCharge);
    expect(occApr.rentType).toBe('Seasonal');
  });
});
