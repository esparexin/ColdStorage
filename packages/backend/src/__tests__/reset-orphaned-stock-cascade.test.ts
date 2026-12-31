import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { buildAffectedGrnCascadePlan } from '../scripts/reset-grn-cascade.helper.js';
import { executeAffectedGrnCascadePlan } from '../scripts/reset-grn-cascade-exec.helper.js';

describe('reset-orphaned-stock cascade cleanup helper', () => {
  beforeAll(async () => {
    await connectToDatabase();
  });

  async function clearCascadeCollections() {
    const db = mongoose.connection.db!;
    for (const col of [
      'grns', 'inventorytransactions', 'deliverychallans', 'internalmovements',
      'rentpayments', 'rentextensions', 'putawayallocations', 'deliveryreversals',
      'commodityrates', 'commodities', 'customers', 'counters', 'backuplogs', 'auditlogs',
    ]) {
      await db.collection(col).deleteMany({});
    }
  }

  afterAll(async () => {
    await clearCascadeCollections();
    await disconnectDatabase();
  });

  beforeEach(async () => {
    await clearCascadeCollections();
  });

  async function seedFixture() {
    const db = mongoose.connection.db!;
    await db.collection('commodities').insertOne({ id: 'cmd-1', name: 'Mirchi' });
    await db.collection('commodityrates').insertOne({
      id: 'rate-1',
      commodityId: 'cmd-1',
      rentType: 'Seasonal',
      smallRate: 120,
      bigRate: 130,
      effectiveFrom: new Date('2026-12-27T00:00:00Z'),
      rateHistory: [],
    });
    await db.collection('customers').insertOne({ id: 'cust-1', name: 'Balaji' });
    await db.collection('counters').insertOne({ id: 'cnt-1', counterType: 'CHALLAN', lastSequence: 3 });
    await db.collection('auditlogs').insertOne({ id: 'aud-1', action: 'TEST' });
    await db.collection('backuplogs').insertOne({
      id: 'bkp-ok',
      status: 'COMPLETED',
      checksum: 'abc123',
      storageLocation: 'bkp-ok.enc',
      createdAt: new Date('2026-12-29T00:00:00Z'),
    });

    // Affected connected component: grn-src (missing historical rate) merged into grn-tgt (agreed rate but legacy 4-bucket & linked)
    await db.collection('grns').insertMany([
      {
        id: 'grn-src', facilityId: 'fac-1', grnNumber: '0007', inwardReceiptNumber: 'INW-0007',
        date: new Date('2024-01-08T00:00:00Z'),
        customerId: 'cust-1', customerName: 'Balaji', commodityId: 'cmd-1',
        bagType: 'S/B', rentType: 'Seasonal', bags: 10, status: 'CLOSED', mergedIntoGrnId: 'grn-tgt',
        createdAt: new Date('2026-12-09T00:00:00Z'),
      },
      {
        id: 'grn-tgt', facilityId: 'fac-1', grnNumber: '0008', inwardReceiptNumber: 'INW-0008',
        date: new Date('2026-03-14T00:00:00Z'),
        customerId: 'cust-1', customerName: 'Balaji', commodityId: 'cmd-1',
        bagType: 'Hybrid', rentType: 'Seasonal', bags: 20, status: 'OPEN', mergedIntoGrnId: null,
        bagPrice: 110, createdAt: new Date('2026-12-09T00:00:00Z'),
      },
      // Genuine GRN (valid rate >= 2026-12-27 and valid 4-bucket unclassifiedQuantity)
      {
        id: 'grn-real', facilityId: 'fac-1', grnNumber: '5001', inwardReceiptNumber: 'INW-5001',
        date: new Date('2026-12-28T00:00:00Z'),
        customerId: 'cust-1', customerName: 'Balaji', commodityId: 'cmd-1',
        bagType: 'S/B', rentType: 'Seasonal', bags: 15, status: 'OPEN', mergedIntoGrnId: null,
        createdAt: new Date('2026-12-28T00:00:00Z'),
      },
    ]);

    await db.collection('inventorytransactions').insertMany([
      {
        id: 'tx-1', facilityId: 'fac-1', grnId: 'grn-src', transactionType: 'INWARD_PUTAWAY',
        referenceId: 'ref-1', smallQuantity: 10, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: 0,
      },
      {
        id: 'tx-2', facilityId: 'fac-1', grnId: 'grn-tgt', transactionType: 'INWARD_PUTAWAY',
        referenceId: 'ref-2', smallQuantity: 20, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: 0,
      },
      {
        id: 'tx-real', facilityId: 'fac-1', grnId: 'grn-real', transactionType: 'INWARD_PUTAWAY',
        referenceId: 'ref-real', smallQuantity: 0, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: 15,
      },
    ]);
    await db.collection('internalmovements').insertOne({
      id: 'mov-1', facilityId: 'fac-1', movementType: 'MERGE', targetGrnId: 'grn-tgt', sourceGrnIds: ['grn-src'],
    });
    await db.collection('deliverychallans').insertMany([
      { id: 'ch-1', facilityId: 'fac-1', challanNumber: 'CHL-0001', grnId: 'grn-src', movementId: null },
      { id: 'ch-2', facilityId: 'fac-1', challanNumber: 'CHL-0002', grnId: 'grn-tgt', movementId: 'mov-1' },
      { id: 'ch-real', facilityId: 'fac-1', challanNumber: 'CHL-0003', grnId: 'grn-real', movementId: null },
    ]);
    await db.collection('rentpayments').insertMany([
      {
        id: 'pay-1', facilityId: 'fac-1', grnId: 'grn-src', deliveryId: null, receiptNumber: 'RRCPT-0001', amountPaid: 50,
      },
      {
        id: 'pay-del', facilityId: 'fac-1', grnId: 'grn-other-ref', deliveryId: 'ch-2', receiptNumber: 'RRCPT-0002', amountPaid: 75,
      },
      {
        id: 'pay-real', facilityId: 'fac-1', grnId: 'grn-real', deliveryId: 'ch-real', receiptNumber: 'RRCPT-0003', amountPaid: 100,
      },
    ]);
    await db.collection('rentextensions').insertOne({
      id: 'ext-1', facilityId: 'fac-1', grnId: 'grn-tgt', seasonYear: 2026, period: 'SEASON', finalAmount: 100,
    });
    return db;
  }

  it('discovers only affected legacy GRNs + connected graph and leaves healthy GRN untouched', async () => {
    const db = await seedFixture();
    const plan = await buildAffectedGrnCascadePlan(db, { asOfDate: new Date('2026-12-29T00:00:00Z') });
    expect(plan.targetGrns.map((g) => g.id)).toEqual(['grn-src', 'grn-tgt']);
    expect(plan.targets.inventorytransactions.ids).toEqual(['tx-1', 'tx-2']);
    expect(plan.targets.deliverychallans.ids).toEqual(['ch-1', 'ch-2']);
    expect(plan.targets.internalmovements.ids).toEqual(['mov-1']);
    expect(plan.targets.rentpayments.ids).toEqual(['pay-1', 'pay-del']);
    expect(plan.targets.rentextensions.ids).toEqual(['ext-1']);
    expect(plan.externalDanglingRefs).toEqual([]);
    expect(plan.latestBackup?.id).toBe('bkp-ok');
  });

  it('rejects partial connected-component deletion, healthy GRN deletion, and missing backup', async () => {
    const db = await seedFixture();
    await expect(
      executeAffectedGrnCascadePlan(db, ['grn-src'], { backupId: 'bkp-ok', requireBackup: true }),
    ).rejects.toThrow(/missing linked connected-graph/i);

    await expect(
      executeAffectedGrnCascadePlan(db, ['grn-src', 'grn-tgt', 'grn-real'], { backupId: 'bkp-ok', requireBackup: true }),
    ).rejects.toThrow(/non-affected GRN/i);

    await expect(
      executeAffectedGrnCascadePlan(db, ['grn-src', 'grn-tgt'], { requireBackup: true }),
    ).rejects.toThrow(/--backup-id/i);
  });

  it('atomically removes confirmed legacy component while preserving real GRN and master collections', async () => {
    const db = await seedFixture();
    const res = await executeAffectedGrnCascadePlan(db, ['grn-src', 'grn-tgt'], {
      backupId: 'bkp-ok',
      requireBackup: true,
      asOfDate: new Date('2026-12-29T00:00:00Z'),
    });

    expect(res.deletedCounts).toMatchObject({
      grns: 2,
      inventorytransactions: 2,
      deliverychallans: 2,
      internalmovements: 1,
      rentpayments: 2,
      rentextensions: 1,
    });
    expect(await db.collection('rentpayments').countDocuments({ id: 'pay-real' })).toBe(1);
    expect(res.integrity).toEqual({
      remainingGrns: 1,
      orphanRefs: {
        txWithoutGrn: 0,
        challanWithoutGrn: 0,
        paymentWithoutGrn: 0,
        extensionWithoutGrn: 0,
        movementWithMissingGrn: 0,
        danglingMergedInto: 0,
      },
      remainingRateGaps: 0,
      remainingLegacyLedgerGrns: 0,
      negativeBalanceGrns: [],
      preservedMatches: true,
    });
    expect(await db.collection('grns').countDocuments({ id: 'grn-real' })).toBe(1);
    expect(await db.collection('customers').countDocuments({})).toBe(1);
    expect(await db.collection('counters').countDocuments({})).toBe(1);
    expect(await db.collection('auditlogs').countDocuments({})).toBe(1);
  });
});
