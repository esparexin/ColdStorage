import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { getGrnMovementHistory } from '../modules/common/grn-movement-history.js';
import { generateStorageOccupancyReport } from '../modules/common/storage-audit-report.js';
import { buildGrnDocumentDto, buildReceiptDocumentDto } from '../modules/documents/grn-document.builder.js';
import { buildMergeShiftingInvoiceDto } from '../modules/documents/merge-shifting-invoice.builder.js';
import { resolveReceiptBillingCycle } from '../modules/rent/handlers/rent-receipt-format.helper.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { resetAllFinancialCollections } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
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
});
