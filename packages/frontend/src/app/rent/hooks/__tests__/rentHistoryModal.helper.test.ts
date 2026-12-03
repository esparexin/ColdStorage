import { describe, expect, it } from 'vitest';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import {
  deriveRentHistoryDisplay,
  resolveSelectedHistoryDelivery,
} from '../rentHistoryModal.helper';
import { getRentRowStatusBadge } from '../rentTableRows.helper';

function makeAccount(overrides: Partial<RentSummaryDto> = {}): RentSummaryDto {
  return {
    grnId: 'grn-1',
    grnNumber: '0007',
    facilityId: 'fac-1',
    customerId: 'cust-1',
    customerName: 'Kalyan',
    commodityId: 'cmd-1',
    commodityName: 'Mirchi',
    chamber: 'CH-1',
    inwardDate: new Date('2026-03-01'),
    totalBags: 100,
    bagType: 'S',
    smallBags: 100,
    bigBags: 0,
    deliveredBags: 0,
    remainingBags: 100,
    bagPrice: 120,
    smallBagPrice: 120,
    bigBagPrice: null,
    totalBagsWeight: null,
    rentType: 'Seasonal',
    rentAmount: 12000,
    outwardRentCharges: 0,
    hamaliShare: 0,
    rentMonths: null,
    totalPaid: 2000,
    remainingBalance: 10000,
    paymentStatus: 'Not Settled',
    rentState: 'PENDING',
    verificationReason: null,
    payments: [],
    extensions: [],
    totalDue: 12000,
    remarks: null,
    ...overrides,
  };
}

describe('rentHistoryModal helpers', () => {
  it('resolves selected delivery from deliveries or embedded deliveryBills fallback', () => {
    const account = makeAccount({
      deliveryBills: [
        {
          deliveryId: 'del-bill-1',
          challanNumber: 'CHL-101',
          gpNumber: 'GP-101',
          date: new Date('2026-07-01'),
          totalBags: 20,
          smallBags: 20,
          bigBags: 0,
          rentCharge: 2400,
          rentTotalPaid: 0,
          rentRemainingBalance: 2400,
          rentPaymentStatus: 'Not Settled',
        },
      ],
    });

    const reversed = { id: 'del-bill-1', status: 'REVERSED' } as DeliveryChallan;
    const resolved = resolveSelectedHistoryDelivery([reversed], 'del-bill-1', account);
    expect(resolved?.challanNumber).toBe('CHL-101');
    expect(resolved?.rentCharge).toBe(2400);
    expect(resolveSelectedHistoryDelivery([], undefined, account)).toBeUndefined();
  });

  it('derives display summary for standard GRN and selected Gate Pass', () => {
    const account = makeAccount();
    expect(deriveRentHistoryDisplay(account, undefined)).toEqual({
      title: 'Cash Memos & Rent History: 0007',
      subtitle: 'Kalyan',
      statRentLabel: 'Total Billed',
      statTotalRent: '₹12,000',
      statPaid: '₹2,000',
      statRemaining: '₹10,000',
    });

    const delivery = {
      id: 'del-1',
      challanNumber: 'CHL-005',
      gpNumber: 'GP-005',
      rentCharge: 2400,
      rentTotalPaid: 2400,
      rentRemainingBalance: 0,
    } as DeliveryChallan;
    expect(deriveRentHistoryDisplay(account, delivery)).toEqual({
      title: 'Cash Memos & Rent Bill: Gate Pass CHL-005 (GP-005)',
      subtitle: 'Kalyan · GRN: 0007',
      statRentLabel: 'Total Outward Rent',
      statTotalRent: '₹2,400',
      statPaid: '₹2,400',
      statRemaining: '₹0 (Settled)',
    });
  });
});

describe('getRentRowStatusBadge', () => {
  it('classifies settled, unbilled, partial, and pending rows', () => {
    expect(getRentRowStatusBadge({ remainingBalance: 0, totalPaid: 500 })).toEqual({
      label: 'Settled',
      variant: 'success',
      isSettled: true,
    });
    expect(getRentRowStatusBadge({ remainingBalance: 0, totalPaid: 0 })).toEqual({
      label: 'Unbilled',
      variant: 'neutral',
      isSettled: false,
    });
    expect(getRentRowStatusBadge({ remainingBalance: 300, totalPaid: 200 })).toEqual({
      label: 'Partially Paid',
      variant: 'warning',
      isSettled: false,
    });
    expect(getRentRowStatusBadge({ remainingBalance: 500, totalPaid: 0 })).toEqual({
      label: 'Pending',
      variant: 'neutral',
      isSettled: false,
    });
  });
});
