import { describe, expect, it } from 'vitest';
import type { DeliveryChallan } from '@cold-storage/contracts';
import {
  computeLinkedPaymentApplied,
  findLinkedGatePassPayments,
  formatRentRowChallanLabel,
  resolveGatePassBillState,
  type RentSummaryPayment,
} from '../rentDeliveries.helper';

function makeDelivery(overrides: Partial<DeliveryChallan> = {}): DeliveryChallan {
  return {
    id: 'del-1',
    facilityId: 'fac-1',
    challanNumber: 'CHL-001',
    gpNumber: 'GP-001',
    date: new Date('2026-06-01'),
    grnId: 'grn-1',
    grnNumber: '0007',
    customerId: 'cust-1',
    customerName: 'Kalyan',
    commodityId: 'cmd-1',
    commodityName: 'Mirchi',
    chamber: 'CH-1',
    smallBags: 10,
    bigBags: 10,
    totalBags: 20,
    rentCharge: 1000,
    rentTotalPaid: 400,
    rentRemainingBalance: 600,
    status: 'ISSUED',
    issuedBy: 'usr-1',
    createdAt: new Date('2026-06-01'),
    updatedAt: new Date('2026-06-01'),
    ...overrides,
  };
}

describe('gatePassBill helpers', () => {
  it('resolves partially paid gate pass bill state', () => {
    const state = resolveGatePassBillState({ remainingBalance: 600, totalPaid: 400 }, makeDelivery());
    expect(state).toMatchObject({
      deliveryCharge: 1000,
      remainingDue: 600,
      totalPaid: 400,
      isSettled: false,
      isPartiallyPaid: true,
      isRepackingBill: false,
      billLabel: 'Gate Pass CHL-001 (GP-001)',
    });
  });

  it('marks delivery settled when parent GRN is settled', () => {
    const state = resolveGatePassBillState(
      { remainingBalance: 0, totalPaid: 1000 },
      makeDelivery({ id: 'del-rpk-1', remarks: 'Repacking · 20 bags' }),
    );
    expect(state).toMatchObject({
      remainingDue: 0,
      totalPaid: 1000,
      isSettled: true,
      isPartiallyPaid: false,
      isRepackingBill: true,
      billLabel: 'Repacking · CHL-001',
    });
  });

  it('matches linked payments directly or falls back to unallocated lump-sum receipts', () => {
    const basePayment = {
      createdAt: new Date('2026-06-02'),
      facilityId: 'fac-1',
      grnId: 'grn-1',
      grnNumber: '0007',
      createdBy: 'usr-1',
    };
    const directPayment: RentSummaryPayment = {
      ...basePayment,
      id: 'p1',
      receiptNumber: 'CM-001',
      amountPaid: 400,
      paymentMode: 'Cash',
      paymentDate: new Date('2026-06-02'),
      deliveryId: 'del-1',
    };
    const lumpSumPayment: RentSummaryPayment = {
      ...basePayment,
      id: 'p2',
      receiptNumber: 'CM-002',
      amountPaid: 1500,
      paymentMode: 'UPI',
      paymentDate: new Date('2026-06-03'),
    };

    const delivery = makeDelivery();
    expect(findLinkedGatePassPayments([directPayment, lumpSumPayment], delivery, 400)).toEqual([
      directPayment,
    ]);
    expect(findLinkedGatePassPayments([lumpSumPayment], delivery, 400)).toEqual([lumpSumPayment]);
    expect(computeLinkedPaymentApplied(lumpSumPayment, delivery, 400, 1000)).toEqual({
      appliedAmount: 400,
      isLumpSumReceipt: true,
    });
  });

  it('distinguishes del-rpk-old- and del-srt- from del-rpk- repacking bills', () => {
    const oldBagsState = resolveGatePassBillState(
      { remainingBalance: 1400, totalPaid: 0 },
      makeDelivery({ id: 'del-rpk-old-1', gpNumber: null, remarks: 'Old-Bags Rent Bill' }),
    );
    expect(oldBagsState.isRepackingBill).toBe(false);
    expect(oldBagsState.billLabel).toBe('Old-Bags Bill · CHL-001');

    const sortingState = resolveGatePassBillState(
      { remainingBalance: 1400, totalPaid: 0 },
      makeDelivery({ id: 'del-srt-1', gpNumber: null, remarks: 'Sorting Step 1 Rent Bill' }),
    );
    expect(sortingState.isRepackingBill).toBe(false);
    expect(sortingState.billLabel).toBe('Sorting Settlement · CHL-001');

    expect(formatRentRowChallanLabel({ deliveryId: 'del-rpk-old-1', challanNumber: 'CHL-001' })).toBe('Old-Bags Bill - CHL-001');
    expect(formatRentRowChallanLabel({ deliveryId: 'del-rpk-1', challanNumber: 'CHL-001' })).toBe('Repacking - CHL-001');
    expect(formatRentRowChallanLabel({ deliveryId: 'del-srt-1', challanNumber: 'CHL-001' })).toBe('Sorting Settlement - CHL-001');
    expect(formatRentRowChallanLabel({ deliveryId: 'del-1', challanNumber: 'CHL-001', gpNumber: 'GP-001' })).toBe('OutWard - CHL-001 (GP-001)');
  });
});
