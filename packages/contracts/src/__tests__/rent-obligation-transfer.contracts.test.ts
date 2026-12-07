import { describe, expect, it } from 'vitest';
import {
  rentObligationInputSchema,
  resolveTotalRentObligation,
} from '../rent-obligation.js';
import { computeIncrementalSettlementBillAmount } from '../settlement-delta.js';

describe('resolveTotalRentObligation: ownership-transfer challans (PR B1)', () => {
  it('uses transferCharges as base+Hamali floor without double-counting inward Hamali', () => {
    expect(
      resolveTotalRentObligation({
        rentType: 'Seasonal',
        rentAmount: 5000,
        outwardRentCharges: 0,
        transferCharges: 5400,
        hamaliShare: 400,
        remainingBags: 100,
        totalBags: 100,
      }),
    ).toBe(5400);
  });

  it('preserves Monthly zero-inward transferCharges liability and validates schema', () => {
    const input = {
      rentType: 'Monthly' as const,
      rentAmount: 0,
      outwardRentCharges: 0,
      transferCharges: 3000,
      hamaliShare: 0,
    };
    expect(resolveTotalRentObligation(input)).toBe(3000);
    expect(rentObligationInputSchema.safeParse(input).success).toBe(true);
  });

  it('does not double-count extensionAmounts already included inside transferCharges', () => {
    expect(
      resolveTotalRentObligation({
        rentType: 'Seasonal',
        rentAmount: 410,
        outwardRentCharges: 440,
        transferCharges: 950,
        extensionAmounts: [180, 180],
        hamaliShare: 250,
        remainingBags: 6,
        totalBags: 10,
      }),
    ).toBe(950);
  });

  it('uses mergeCharges as settlement floor for same-season zero-rent del-mrg- Hamali collection', () => {
    const input = {
      rentType: 'Seasonal' as const,
      rentAmount: 0,
      outwardRentCharges: 0,
      mergeCharges: 500,
      hamaliShare: 500,
      remainingBags: 0,
      totalBags: 100,
    };
    expect(resolveTotalRentObligation(input)).toBe(500);
    expect(rentObligationInputSchema.safeParse(input).success).toBe(true);
  });

  it('does not double-count inward Hamali when del-mrg- bill already covers base + Hamali', () => {
    expect(
      resolveTotalRentObligation({
        rentType: 'Monthly',
        rentAmount: 300,
        outwardRentCharges: 0,
        mergeCharges: 550,
        hamaliShare: 250,
        remainingBags: 0,
        totalBags: 10,
      }),
    ).toBe(550);
  });

  it('sums sequential non-overlapping movement settlement challans for zero-rent GRNs (Q-05)', () => {
    expect(
      resolveTotalRentObligation({
        rentType: 'Monthly',
        rentAmount: 1000,
        transferCharges: 1000,
        sortCharges: 1000,
        mergeCharges: 0,
      }),
    ).toBe(2000);
  });
});

describe('computeIncrementalSettlementBillAmount (PR 4 / Q-05)', () => {
  it('deducts prior ISSUED settlement challans so repeated activities issue ₹0 when nothing new accrued', () => {
    expect(
      computeIncrementalSettlementBillAmount({
        totalObligation: 5400,
        priorChallans: [{ rentCharge: 5400, date: '2026-06-15' }],
        payments: [],
      }),
    ).toBe(0);

    expect(
      computeIncrementalSettlementBillAmount({
        totalObligation: 5400,
        priorChallans: [{ rentCharge: 5400, date: '2026-06-15', createdAt: '2026-06-15T10:00:00Z' }],
        payments: [{ amountPaid: 2000, deliveryId: 'del-trf-1', paymentDate: '2026-06-16', createdAt: '2026-06-16T10:00:00Z' }],
      }),
    ).toBe(0);
  });

  it('excludes prior del-rpk- challans and pre-challan unlinked payments without double-counting', () => {
    expect(
      computeIncrementalSettlementBillAmount({
        totalObligation: 1250,
        priorChallans: [{ rentCharge: 250, date: '2026-06-10', createdAt: '2026-06-10T10:00:00Z' }],
        payments: [],
      }),
    ).toBe(1000);

    expect(
      computeIncrementalSettlementBillAmount({
        totalObligation: 1200,
        priorChallans: [{ id: 'del-srt-1', rentCharge: 600, date: '2026-06-10', createdAt: '2026-06-10T10:00:00Z' }],
        payments: [{ amountPaid: 400, deliveryId: null, paymentDate: '2026-06-01', createdAt: '2026-06-01T10:00:00Z' }],
      }),
    ).toBe(200);

    expect(
      computeIncrementalSettlementBillAmount({
        totalObligation: 500,
        priorChallans: [{ id: 'del-out-1', rentCharge: 290, date: '2025-07-01' }],
        payments: [],
      }),
    ).toBe(500);

    expect(
      computeIncrementalSettlementBillAmount({
        totalObligation: 1250,
        priorChallans: [
          { id: 'del-rpk-1', rentCharge: 250, date: '2026-06-05', createdAt: '2026-06-05T10:00:00Z' },
          { id: 'del-out-1', rentCharge: 100, date: '2026-06-08', createdAt: '2026-06-08T10:00:00Z' },
        ],
        payments: [{ amountPaid: 100, deliveryId: 'del-out-1', paymentDate: '2026-06-08', createdAt: '2026-06-08T10:00:00Z' }],
      }),
    ).toBe(900);
  });
});
