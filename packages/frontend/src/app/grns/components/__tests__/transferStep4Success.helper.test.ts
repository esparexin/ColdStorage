import { describe, expect, it } from 'vitest';
import type { RentSummaryDto } from '@cold-storage/contracts';
import {
  buildTransferSettlementRows,
  findRepackBillPair,
  oldBagsBillStatus,
  formatTransferStockSummary,
  resolveAuthoritativeTransferChallan,
  resolveTransferDocumentUrl,
  resolveTransferSuccessFinancials,
} from '../transferStep4Success.helper';

describe('transferStep4Success.helper', () => {
  describe('resolveTransferDocumentUrl', () => {
    it('constructs properly URI-encoded document URL for transfer receipt', () => {
      const url = resolveTransferDocumentUrl('fac-123', 'mov-456');
      expect(url).toBe('/api/facilities/fac-123/documents/transfer-deed/mov-456');
    });

    it('handles special characters safely with URI encoding', () => {
      const url = resolveTransferDocumentUrl('fac/special#1', 'mov/batch 2');
      expect(url).toBe('/api/facilities/fac%2Fspecial%231/documents/transfer-deed/mov%2Fbatch%202');
    });
  });

  describe('formatTransferStockSummary', () => {
    it('uses resultingBagType when present', () => {
      expect(formatTransferStockSummary(150, 'Hybrid', 'S')).toBe('150 bags (Hybrid)');
    });

    it('falls back to grnBagType when resultingBagType is omitted', () => {
      expect(formatTransferStockSummary(200, null, 'S+B')).toBe('200 bags (S+B)');
    });

    it('falls back to S/B when both are missing', () => {
      expect(formatTransferStockSummary(100, null, null)).toBe('100 bags (S/B)');
    });
  });

  describe('resolveTransferSuccessFinancials & buildTransferSettlementRows', () => {
    it('preserves the historical transfer total without inferring Hamali from the intake snapshot', () => {
      const financials = resolveTransferSuccessFinancials(
        {
          financialSnapshot: {
            rentAmount: 1475,
            totalPaid: 0,
            remainingBalance: 1475,
            paymentStatus: 'Not Settled',
            rentState: 'PENDING',
            hamaliAmount: 0,
          },
        },
        { rentAmount: 1375, hamaliAmount: 100 },
      );

      expect(financials).toEqual({
        hasAuthoritativeSnapshot: true,
        settlementTotal: 1475,
        totalPaid: 0,
        remainingBalance: 1475,
        paymentStatus: 'Not Settled',
        netStorageRent: 1375,
      });

      const rows = buildTransferSettlementRows(financials, 'CHL-26-27-0009');
      expect(rows).toEqual([
        { label: 'Net Storage Rent:', value: '₹1,375' },
        {
          label: 'Transfer Settlement Total (#CHL-26-27-0009):',
          value: '₹1,475 (Balance Due: ₹1,475)',
          tone: 'warning',
          emphasize: true,
        },
      ]);
    });

    it('uses persisted movement.financialSnapshot.rentAmount verbatim without recalculating GRN fields', () => {
      const financials = resolveTransferSuccessFinancials(
        {
          financialSnapshot: {
            rentAmount: 1975,
            totalPaid: 475,
            remainingBalance: 1500,
            paymentStatus: 'Partially Paid',
          },
        },
        { rentAmount: 1375, hamaliAmount: 100 },
      );

      expect(financials.settlementTotal).toBe(1975);
      const rows = buildTransferSettlementRows(financials, 'CHL-26-27-0012');
      expect(rows[1]).toEqual({
        label: 'Transfer Settlement Total (#CHL-26-27-0012):',
        value: '₹1,975 (Paid: ₹475 · Due: ₹1,500)',
        tone: 'warning',
        emphasize: true,
      });
    });

    it('handles settled-now transfers, zero hamali, and zero settlement cleanly', () => {
      const zeroHamaliSettled = resolveTransferSuccessFinancials(
        {
          financialSnapshot: {
            rentAmount: 1375,
            totalPaid: 1375,
            remainingBalance: 0,
            paymentStatus: 'Settled',
          },
        },
        { rentAmount: 1375, hamaliAmount: 0 },
      );
      expect(buildTransferSettlementRows(zeroHamaliSettled)).toEqual([
        { label: 'Net Storage Rent:', value: '₹1,375' },
        {
          label: 'Transfer Settlement Total:',
          value: '₹1,375 (Settled — Paid: ₹1,375)',
          tone: 'success',
          emphasize: true,
        },
      ]);

      const zeroSettlement = resolveTransferSuccessFinancials(
        {
          financialSnapshot: {
            rentAmount: 0,
            totalPaid: 0,
            remainingBalance: 0,
            paymentStatus: 'Settled',
          },
        },
        { rentAmount: 0, hamaliAmount: 0 },
      );
      expect(buildTransferSettlementRows(zeroSettlement, 'CHL-26-27-0001')).toEqual([
        { label: 'Net Storage Rent:', value: '₹0' },
        {
          label: 'Transfer Settlement Total:',
          value: '₹0 (Settled)',
          tone: 'success',
          emphasize: true,
        },
      ]);
    });

    it('handles missing or legacy financial snapshots safely without displaying grn.rentAmount as a settlement total', () => {
      const missingSnapshot = resolveTransferSuccessFinancials(
        { financialSnapshot: undefined },
        { rentAmount: 1375, hamaliAmount: 100 },
      );
      expect(missingSnapshot.hasAuthoritativeSnapshot).toBe(false);
      expect(missingSnapshot.settlementTotal).toBeNull();
      expect(buildTransferSettlementRows(missingSnapshot)).toEqual([
        {
          label: 'Transfer Settlement Total:',
          value: 'Unavailable (Legacy snapshot)',
          tone: 'muted',
        },
      ]);
    });
  });

  describe('resolveAuthoritativeTransferChallan & findRepackBillPair', () => {
    const mkBill = (deliveryId: string, challanNumber: string, date: string, rentCharge: number, rentTotalPaid: number) => ({
      deliveryId, challanNumber, gpNumber: null, date: new Date(date),
      totalBags: 5, smallBags: 5, bigBags: 0, rentCharge, rentTotalPaid,
      rentRemainingBalance: rentCharge - rentTotalPaid,
      rentPaymentStatus: rentCharge - rentTotalPaid <= 0 ? 'Settled' : 'Not Settled',
    });

    it('does not infer del-trf- challans from GRN deliveryBills history (different dates, same date, same amount, or pre-settled)', () => {
      const summary = {
        deliveryBills: [
          mkBill('del-trf-hist-0081', 'CHL-26-27-0081', '2026-06-15', 1475, 1475),
          mkBill('del-trf-sameday-0002', 'CHL-26-27-0002', '2026-12-04', 1475, 0),
          mkBill('del-rpk-old-1', 'CHL-26-27-0003', '2026-12-04', 500, 0),
          mkBill('del-rpk-1', 'CHL-26-27-0004', '2026-12-04', 200, 0),
        ],
      } as unknown as RentSummaryDto;

      const pair = findRepackBillPair(summary);
      expect('transferBill' in pair).toBe(false);
      expect(pair.oldBagsBill?.challanNumber).toBe('CHL-26-27-0003');
      expect(pair.repackBill?.challanNumber).toBe('CHL-26-27-0004');
    });

    it('returns challanNumber only when an authoritative transaction-linked del-trf- payment exists', () => {
      const settled = resolveTransferSuccessFinancials(
        { financialSnapshot: { rentAmount: 1475, totalPaid: 1475, remainingBalance: 0, paymentStatus: 'Settled' } },
        { rentAmount: 1375, hamaliAmount: 100 },
      );
      expect(resolveAuthoritativeTransferChallan(settled, { deliveryId: 'del-trf-new-1', challanNumber: 'CHL-26-27-0099' }))
        .toBe('CHL-26-27-0099');

      const partial = resolveTransferSuccessFinancials(
        { financialSnapshot: { rentAmount: 1475, totalPaid: 475, remainingBalance: 1000, paymentStatus: 'Partially Paid' } },
        { rentAmount: 1375, hamaliAmount: 100 },
      );
      expect(resolveAuthoritativeTransferChallan(partial, { deliveryId: 'del-trf-partial-1', challanNumber: 'CHL-26-27-0100' }))
        .toBe('CHL-26-27-0100');
    });

    it('suppresses challan reference when payment is absent (pre-settled/agreed-pending), non-transfer bill, zero settlement, or legacy snapshot', () => {
      const settledNoNewPayment = resolveTransferSuccessFinancials(
        { financialSnapshot: { rentAmount: 1475, totalPaid: 1475, remainingBalance: 0, paymentStatus: 'Settled' } },
        { rentAmount: 1375, hamaliAmount: 100 },
      );
      expect(resolveAuthoritativeTransferChallan(settledNoNewPayment, undefined)).toBeNull();
      expect(resolveAuthoritativeTransferChallan(settledNoNewPayment, { deliveryId: 'del-rpk-1', challanNumber: 'CHL-26-27-0081' }))
        .toBeNull();

      const zeroSettlement = resolveTransferSuccessFinancials(
        { financialSnapshot: { rentAmount: 0, totalPaid: 0, remainingBalance: 0, paymentStatus: 'Settled' } },
        { rentAmount: 0, hamaliAmount: 0 },
      );
      expect(resolveAuthoritativeTransferChallan(zeroSettlement, { deliveryId: 'del-trf-0', challanNumber: 'CHL-26-27-0001' }))
        .toBeNull();

      const legacyMissing = resolveTransferSuccessFinancials(
        { financialSnapshot: undefined },
        { rentAmount: 1375, hamaliAmount: 100 },
      );
      expect(resolveAuthoritativeTransferChallan(legacyMissing, { deliveryId: 'del-trf-legacy', challanNumber: 'CHL-26-27-0001' }))
        .toBeNull();
    });
  });
});

it('distinguishes a zero settlement from a paid bill', () => {
  expect(oldBagsBillStatus({ rentCharge: 0, rentRemainingBalance: 0 })).toBe('Settled');
  expect(oldBagsBillStatus({ rentCharge: 100, rentRemainingBalance: 0 })).toBe('Paid');
  expect(oldBagsBillStatus({ rentCharge: 100, rentRemainingBalance: 100 })).toBe('Unpaid');
});
