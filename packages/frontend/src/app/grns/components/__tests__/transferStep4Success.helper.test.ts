import { describe, expect, it } from 'vitest';
import type { RentSummaryDto } from '@cold-storage/contracts';
import {
  buildTransferSettlementRows,
  findRepackBillPair,
  formatTransferStockSummary,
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
    it('displays authoritative ₹1,475 settlement total and persisted ₹1,375 + ₹100 breakdown for GRN 0006', () => {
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
        inwardHamali: 100,
      });

      const rows = buildTransferSettlementRows(financials, 'CHL-26-27-0009');
      expect(rows).toEqual([
        { label: 'Net Storage Rent:', value: '₹1,375' },
        { label: 'Inward Hamali:', value: '₹100' },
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
      expect(rows[2]).toEqual({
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

  describe('findRepackBillPair transfer bill extraction', () => {
    it('extracts the latest active del-trf- challan alongside repack bills', () => {
      const summary = {
        deliveryBills: [
          {
            deliveryId: 'del-trf-1',
            challanNumber: 'CHL-26-27-0009',
            gpNumber: null,
            date: new Date('2026-12-04'),
            totalBags: 5,
            smallBags: 5,
            bigBags: 0,
            rentCharge: 1475,
            rentTotalPaid: 0,
            rentRemainingBalance: 1475,
            rentPaymentStatus: 'Not Settled',
          },
        ],
      } as unknown as RentSummaryDto;

      const pair = findRepackBillPair(summary);
      expect(pair.transferBill?.challanNumber).toBe('CHL-26-27-0009');
      expect(pair.transferBill?.rentCharge).toBe(1475);
      expect(pair.oldBagsBill).toBeUndefined();
      expect(pair.repackBill).toBeUndefined();
    });
  });
});
