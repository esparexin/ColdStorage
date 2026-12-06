import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { grnService } from '../modules/grn/grn.service.js';

describe('Centralized GRN Pagination, Filtering, Sorting & Metadata Parity', { timeout: 30000 }, () => {
  const fac1 = 'fac-pag-1';
  const fac2 = 'fac-pag-2';
  let seq = 0;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToDatabase();
  });

  afterAll(async () => {
    delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectDatabase();
  });

  beforeEach(async () => {
    seq = 0;
    await Promise.all([
      FacilityModel.deleteMany({}),
      CustomerModel.deleteMany({}),
      CommodityModel.deleteMany({}),
      GrnModel.deleteMany({}),
      InventoryTransactionModel.deleteMany({}),
      DeliveryChallanModel.deleteMany({}),
      mongoose.connection.collection('rentpayments').deleteMany({}),
    ]);

    await FacilityModel.create([
      { id: fac1, name: 'Fac 1', code: 'F1', isActive: true },
      { id: fac2, name: 'Fac 2', code: 'F2', isActive: true },
    ]);
    await CustomerModel.create({ id: 'cust-1', name: 'Ramesh', facilityIds: [fac1, fac2], isActive: true });
    await CommodityModel.create({
      id: 'cmd-1', name: 'Mirchi', normalizedName: 'mirchi',
      seasonDuration: 'Seasonal', isHamaliApplicable: false, isActive: true,
    });
  });

  async function seedGrn(overrides: Partial<Record<string, unknown>> = {}) {
    seq += 1;
    const grnId = (overrides.id as string) ?? `grn-${seq}`;
    const bags = (overrides.bags as number) ?? 100;
    const fac = (overrides.facilityId as string) ?? fac1;
    await GrnModel.create({
      id: grnId,
      facilityId: fac,
      grnNumber: (overrides.grnNumber as string) ?? String(1000 + seq),
      inwardReceiptNumber: `INW-${seq}`,
      date: (overrides.date as Date) ?? new Date(`2026-04-${String(seq).padStart(2, '0')}`),
      customerId: 'cust-1',
      customerName: (overrides.customerName as string) ?? 'Ramesh',
      commodityId: 'cmd-1',
      commodityName: 'Mirchi',
      chamber: 'C-1',
      bags,
      bagType: 'S/B',
      smallBags: bags,
      bigBags: 0,
      rentType: 'Seasonal',
      rentAmount: 10000,
      status: 'OPEN',
      createdBy: 'tester',
      ...overrides,
    });
    await InventoryTransactionModel.create({
      id: `inv-${seq}`,
      facilityId: fac,
      grnId,
      grnNumber: (overrides.grnNumber as string) ?? String(1000 + seq),
      chamber: 'C-1',
      commodityId: 'cmd-1',
      bagType: 'S/B',
      transactionType: 'INWARD_PUTAWAY',
      smallQuantity: bags,
      bigQuantity: 0,
      referenceType: 'PUT_AWAY',
      referenceId: grnId,
      createdBy: 'tester',
      createdAt: new Date('2026-04-01'),
    });
  }

  it('filters, searches, sorts, and paginates Bonds server-side without rent aggregations', async () => {
    await seedGrn({ grnNumber: '0001', isBondForLoan: false, customerName: 'NonBond' });
    await seedGrn({
      grnNumber: '0002', isBondForLoan: true, loanStatus: 'TAKEN',
      customerName: 'Zara', loanBankName: 'SBI Bank', loanReferenceNumber: 'REF-02', bondNumber: 'SECRET-BOND-99',
    });
    await seedGrn({
      grnNumber: '0003', isBondForLoan: true, loanStatus: 'CLEARED', status: 'CLOSED',
      customerName: 'Anil', loanBankName: 'HDFC Bank', loanReferenceNumber: 'REF-03',
    });
    await seedGrn({
      grnNumber: '0004', isBondForLoan: true, loanStatus: 'TAKEN',
      customerName: 'Mohan', loanBankName: 'Axis', loanReferenceNumber: 'REF-04',
    });
    await seedGrn({
      facilityId: fac2, grnNumber: '0005', isBondForLoan: true, loanStatus: 'TAKEN', customerName: 'OtherFac',
    });

    const paymentAggSpy = vi.spyOn(RentPaymentModel, 'aggregate');
    const page1 = await grnService.listGrns(fac1, {
      isBondForLoan: true, sortBy: 'customerName', sortDir: 'asc', page: 1, limit: 2,
    });
    const page2 = await grnService.listGrns(fac1, {
      isBondForLoan: true, sortBy: 'customerName', sortDir: 'asc', page: 2, limit: 2,
    });

    expect(paymentAggSpy).not.toHaveBeenCalled();
    expect(page1.total).toBe(3);
    expect(page1.items.map((g) => g.customerName)).toEqual(['Anil', 'Mohan']);
    expect(page2.items.map((g) => g.customerName)).toEqual(['Zara']);

    // Search respects Bonds keys (bank/reference/customer/GRN#) and ignores bondNumber
    const byBank = await grnService.listGrns(fac1, { isBondForLoan: true, search: 'SBI', page: 1, limit: 20 });
    expect(byBank.items.map((g) => g.grnNumber)).toEqual(['0002']);

    const byBondNumber = await grnService.listGrns(fac1, { isBondForLoan: true, search: 'SECRET-BOND', page: 1, limit: 20 });
    expect(byBondNumber.total).toBe(0);

    const activeLoans = await grnService.listGrns(fac1, { isBondForLoan: true, loanStatus: 'TAKEN', page: 1, limit: 20 });
    expect(activeLoans.total).toBe(2);
    paymentAggSpy.mockRestore();
  });

  it('returns Stock page items with complete-dataset statusCounts, cross-page mergeInMap, and computed closingBags sort', async () => {
    await seedGrn({
      id: 'grn-src-old', grnNumber: '0001', bags: 40, status: 'CLOSED', date: new Date('2026-04-01'),
      mergedIntoGrnId: 'grn-target-new', mergedIntoGrnNumber: '0003', remarks: 'Merged on 2026-04-05',
    });
    await seedGrn({ id: 'grn-mid', grnNumber: '0002', bags: 25, status: 'OPEN', date: new Date('2026-04-02') });
    await seedGrn({ id: 'grn-target-new', grnNumber: '0003', bags: 120, status: 'OPEN', date: new Date('2026-04-03') });
    await seedGrn({ facilityId: fac2, id: 'grn-f2', grnNumber: '9001', bags: 50, status: 'OPEN' });

    const paymentAggSpy = vi.spyOn(RentPaymentModel, 'aggregate');
    // Limit=1 puts grn-target-new (newest) on page 1 while its merged source (grn-src-old) sits on page 3!
    const stockPage1 = await grnService.listGrns(fac1, {
      includeStockMeta: true, status: 'OPEN', page: 1, limit: 1,
    });

    expect(paymentAggSpy).not.toHaveBeenCalled();
    expect(stockPage1.items.map((g) => g.id)).toEqual(['grn-target-new']);
    expect(stockPage1.total).toBe(2);
    expect(stockPage1.statusCounts).toEqual({ all: 3, open: 2, closed: 1 });
    expect(stockPage1.mergeInMap?.['grn-target-new']?.sourceNumbers).toEqual(['0001']);
    expect(stockPage1.mergeInMap?.['0003']?.sourceNumbers).toEqual(['0001']);

    // Server-side sort on computed closingBags orders the complete dataset before slicing
    const byBalanceAsc = await grnService.listGrns(fac1, {
      includeStockMeta: true, sortBy: 'closingBags', sortDir: 'asc', page: 1, limit: 2,
    });
    expect(byBalanceAsc.items.map((g) => g.closingBags)).toEqual([0, 25]);
    paymentAggSpy.mockRestore();
  });

  it('classifies zero-balance DB-OPEN GRNs as CLOSED on Stock page without rent aggregations', async () => {
    await seedGrn({ id: 'grn-zero-open', grnNumber: '0001', bags: 2, status: 'OPEN', date: new Date('2026-04-01') });
    await InventoryTransactionModel.create({
      id: 'inv-out-1',
      facilityId: fac1,
      grnId: 'grn-zero-open',
      grnNumber: '0001',
      chamber: 'C-1',
      commodityId: 'cmd-1',
      bagType: 'S/B',
      transactionType: 'OUTWARD_DELIVERY',
      smallQuantity: 2,
      bigQuantity: 0,
      referenceType: 'DELIVERY',
      referenceId: 'del-1',
      createdBy: 'tester',
      createdAt: new Date('2026-04-02'),
    });
    await seedGrn({ id: 'grn-has-stock', grnNumber: '0004', bags: 2, status: 'OPEN', date: new Date('2026-04-03') });

    const paymentAggSpy = vi.spyOn(RentPaymentModel, 'aggregate');
    const allRes = await grnService.listGrns(fac1, { includeStockMeta: true, page: 1, limit: 20 });
    expect(allRes.statusCounts).toEqual({ all: 2, open: 1, closed: 1 });
    expect(allRes.items.map((g) => [g.grnNumber, g.closingBags, g.status])).toEqual([
      ['0004', 2, 'OPEN'],
      ['0001', 0, 'CLOSED'],
    ]);

    const openRes = await grnService.listGrns(fac1, { includeStockMeta: true, status: 'OPEN', page: 1, limit: 20 });
    expect(openRes.items.map((g) => g.grnNumber)).toEqual(['0004']);

    const closedRes = await grnService.listGrns(fac1, { includeStockMeta: true, status: 'CLOSED', page: 1, limit: 20 });
    expect(closedRes.items.map((g) => g.grnNumber)).toEqual(['0001']);
    expect(paymentAggSpy).not.toHaveBeenCalled();
    paymentAggSpy.mockRestore();
  });

  it('preserves backward-compatible complete open list for Delivery/Merge and sorts GRNs server-side', async () => {
    await seedGrn({ grnNumber: '0101', bags: 90 });
    await seedGrn({ grnNumber: '0102', bags: 30 });
    await seedGrn({ grnNumber: '0103', bags: 60, status: 'CLOSED' });

    const openForSelectors = await grnService.listGrns(fac1, { status: 'OPEN', page: 1, limit: 500 });
    expect(openForSelectors.items.map((g) => g.grnNumber).sort()).toEqual(['0101', '0102']);
    expect(openForSelectors.statusCounts).toBeUndefined();

    const sortedGrnPage1 = await grnService.listGrns(fac1, { sortBy: 'bags', sortDir: 'asc', page: 1, limit: 2 });
    expect(sortedGrnPage1.total).toBe(3);
    expect(sortedGrnPage1.items.map((g) => g.bags)).toEqual([30, 60]);
  });
});
