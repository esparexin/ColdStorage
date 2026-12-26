import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { dashboardService } from '../modules/dashboard/dashboard.service.js';
import {
  previousMonthDate,
  seedLedgerEntries,
  seedLedgerEntry,
} from './helpers/ledger-fixtures.js';
import type { SeedLedgerOptions } from './helpers/ledger-fixtures.js';
import { seedFacility, seedGrn } from './helpers/master-data-fixtures.js';

/**
 * P7 DashboardService Unit Tests — the monthly inward / delivered windows.
 *
 * The window is half-open `[startOfMonth, startOfNextMonth)` in Asia/Kolkata, computed by
 * `getIstMonthlyWindow`. It is intentionally independent of `totalStockBags`, which is lifetime:
 * a previous-month put-away still counts toward stock but must not count toward this month.
 *
 * NOT in scope: lifetime stock totals and chamber grouping (dashboard.service.test.ts).
 */
describe('P7 DashboardService monthly window (IST)', () => {
  const facilityId = 'fac-dash-monthly-1';
  const ledger: SeedLedgerOptions = { facilityId, commodityId: 'cmd-monthly-1', chamber: 'CH-1' };

  beforeAll(async () => {
    await connectToDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  beforeEach(async () => {
    await FacilityModel.deleteMany({});
    await CustomerModel.deleteMany({});
    await GrnModel.deleteMany({});
    await InventoryTransactionModel.deleteMany({});
    await seedFacility({ id: facilityId, code: 'MON' });
    await seedGrn({ facilityId, chamber: 'CH-1' });
    // The fixture receipt's own inward leg is removed: this suite builds its ledger scenarios
    // by hand, so totals reflect only the seeded movements. The GRN-implies-inward-row invariant
    // itself is covered by the grn-lifecycle and inventory suites.
    await InventoryTransactionModel.deleteMany({ facilityId });
  });

  it('counts INWARD_PUTAWAY within the current IST month', async () => {
    await seedLedgerEntry({
      ...ledger,
      transactionType: 'INWARD_PUTAWAY',
      smallQuantity: 150,
      bigQuantity: 0,
      createdAt: new Date(),
    });
    const summary = await dashboardService.getSummary(facilityId);
    expect(summary.monthlyInwardBags).toBe(150);
  });

  it('does not count INWARD_PUTAWAY from a previous month, but still counts it toward stock', async () => {
    await seedLedgerEntry({
      ...ledger,
      transactionType: 'INWARD_PUTAWAY',
      smallQuantity: 999,
      bigQuantity: 0,
      createdAt: previousMonthDate(),
    });
    const summary = await dashboardService.getSummary(facilityId);
    expect(summary.monthlyInwardBags).toBe(0);
    expect(summary.totalStockBags).toBe(999);
  });

  it('excludes another facility ledger from both monthly windows', async () => {
    await seedLedgerEntries([
      { ...ledger, transactionType: 'INWARD_PUTAWAY', smallQuantity: 500, bigQuantity: 0, createdAt: new Date() },
      {
        ...ledger,
        facilityId: 'fac-dash-monthly-other',
        transactionType: 'INWARD_PUTAWAY',
        smallQuantity: 400,
        bigQuantity: 0,
        createdAt: new Date(),
      },
      {
        ...ledger,
        facilityId: 'fac-dash-monthly-other',
        transactionType: 'OUTWARD_DELIVERY',
        smallQuantity: 300,
        bigQuantity: 0,
        createdAt: new Date(),
      },
    ]);
    const summary = await dashboardService.getSummary(facilityId);
    expect(summary.monthlyInwardBags).toBe(500);
    expect(summary.monthlyDeliveredBags).toBe(0);
  });

  it('computes monthlyDeliveredBags = OUTWARD_DELIVERY in the current month', async () => {
    const now = new Date();
    await seedLedgerEntries([
      { ...ledger, transactionType: 'INWARD_PUTAWAY', smallQuantity: 500, bigQuantity: 0, createdAt: now },
      { ...ledger, transactionType: 'OUTWARD_DELIVERY', smallQuantity: 80, bigQuantity: 0, createdAt: now },
    ]);
    const summary = await dashboardService.getSummary(facilityId);
    expect(summary.monthlyDeliveredBags).toBe(80);
    expect(summary.monthlyInwardBags).toBe(500);
  });

  it('includes repacking in physical stock but excludes it from gate counts and recent deliveries', async () => {
    await seedLedgerEntries([
      { ...ledger, smallQuantity: 100 },
      { ...ledger, transactionType: 'OUTWARD_DELIVERY', referenceId: 'mov-repack', smallQuantity: 100 },
      { ...ledger, referenceId: 'mov-repack', smallQuantity: 95 },
      { ...ledger, transactionType: 'OUTWARD_DELIVERY', smallQuantity: 30 },
    ]);
    const summary = await dashboardService.getSummary(facilityId);
    expect(summary.totalStockBags).toBe(65);
    expect(summary.monthlyInwardBags).toBe(100);
    expect(summary.monthlyDeliveredBags).toBe(30);
    expect(summary.recentActivity).toHaveLength(2);
  });

  it('counts only physical arrivals and releases while retaining internal chamber changes', async () => {
    const now = new Date();
    await seedLedgerEntries([
      { ...ledger, smallQuantity: 80, createdAt: previousMonthDate() },
      { ...ledger, referenceId: 'grn-in', smallQuantity: 12, bigQuantity: 4, createdAt: now },
      { ...ledger, referenceId: 'mov-transfer', transactionType: 'OUTWARD_DELIVERY', smallQuantity: 44, createdAt: now },
      { ...ledger, referenceId: 'mov-transfer', chamber: 'CH-2', smallQuantity: 44, createdAt: now },
      { ...ledger, referenceId: 'del-first', transactionType: 'OUTWARD_DELIVERY', smallQuantity: 48, bigQuantity: 4, createdAt: now },
      { ...ledger, referenceId: 'del-final', chamber: 'CH-2', transactionType: 'OUTWARD_DELIVERY', smallQuantity: 4, createdAt: now },
    ]);
    const summary = await dashboardService.getSummary(facilityId);
    expect(summary).toMatchObject({ monthlyInwardBags: 16, monthlyDeliveredBags: 56, totalStockBags: 40 });
    expect(summary.chamberStock).toContainEqual({ chamber: 'CH-2', totalBags: 40 });
    expect(summary.commodityBreakdown).toMatchObject([{ totalBags: 40 }]);
    expect(summary.recentActivity).toHaveLength(4);
  });

  it('reports 0 for both monthly windows when the ledger is empty', async () => {
    await GrnModel.deleteMany({});
    const summary = await dashboardService.getSummary(facilityId);
    expect(summary.monthlyInwardBags).toBe(0);
    expect(summary.monthlyDeliveredBags).toBe(0);
  });
});
