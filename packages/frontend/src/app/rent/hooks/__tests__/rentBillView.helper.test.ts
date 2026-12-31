import { describe, expect, it } from 'vitest';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { resolveBillCardBreakdownContext, resolveRentModalPayAction } from '../rentBillView.helper';

function makeAccount(overrides: Partial<RentSummaryDto> = {}): RentSummaryDto {
  return {
    grnId: 'grn-1', grnNumber: '0007', facilityId: 'fac-1', customerId: 'cust-1', customerName: 'Kalyan',
    commodityId: 'cmd-1', commodityName: 'Mirchi', chamber: 'CH-1', inwardDate: new Date('2024-03-01'),
    totalBags: 10, bagType: 'S/B', smallBags: 5, bigBags: 5, deliveredBags: 0, remainingBags: 10,
    bagPrice: null, smallBagPrice: 120, bigBagPrice: 200, totalBagsWeight: null, rentType: 'Seasonal',
    rentAmount: 1600, outwardRentCharges: 0, hamaliShare: 250, rentMonths: null, totalPaid: 0,
    remainingBalance: 2000, paymentStatus: 'Not Settled', rentState: 'PENDING', verificationReason: null,
    payments: [], extensions: [], totalDue: 2000, remarks: null, ...overrides,
  };
}

function makeBill(overrides: Partial<DeliveryChallan> = {}): DeliveryChallan {
  return {
    id: 'del-out-1', facilityId: 'fac-1', challanNumber: 'CHL-001', gpNumber: 'GP-001',
    date: new Date('2025-06-01'), grnId: 'grn-1', grnNumber: '0007', customerId: 'cust-1',
    customerName: 'Kalyan', commodityId: 'cmd-1', commodityName: 'Mirchi', chamber: 'CH-1',
    smallBags: 5, bigBags: 0, totalBags: 5, rentCharge: 1000, rentTotalPaid: 0,
    rentRemainingBalance: 1000, status: 'ISSUED', issuedBy: 'usr-1',
    createdAt: new Date('2025-06-01'), updatedAt: new Date('2025-06-01'), ...overrides,
  };
}

describe('resolveRentModalPayAction', () => {
  it('matches selected individual bill balance instead of account remainingBalance', () => {
    const d1 = makeBill({ id: 'del-1', rentCharge: 1000, rentRemainingBalance: 1000 });
    const d2 = makeBill({ id: 'del-2', challanNumber: 'CHL-002', rentCharge: 2000, rentRemainingBalance: 2000 });
    const action = resolveRentModalPayAction({
      account: makeAccount({ remainingBalance: 3000 }), deliveries: [d1, d2], selectedDelivery: d1,
    });
    expect(action).toMatchObject({ canPay: true, payAmount: 1000, displayedBalance: 1000, payLabel: 'Pay ₹1,000' });
    expect(action.collectDelivery?.id).toBe('del-1');
  });

  it('suppresses Pay action when viewing a fully paid selected bill', () => {
    const d1 = makeBill({ id: 'del-1', rentCharge: 1000, rentTotalPaid: 1000, rentRemainingBalance: 0 });
    const d2 = makeBill({ id: 'del-2', rentCharge: 1500, rentRemainingBalance: 1500 });
    const action = resolveRentModalPayAction({
      account: makeAccount({ remainingBalance: 1500, totalPaid: 1000 }), deliveries: [d1, d2], selectedDelivery: d1,
    });
    expect(action.canPay).toBe(false);
    expect(action.payAmount).toBe(0);
  });

  it('restricts consolidated Pay button to eligible Outward bills when mixed with Settlement bills', () => {
    const out1 = makeBill({ id: 'del-1', rentCharge: 1000, rentRemainingBalance: 1000 });
    const out2 = makeBill({ id: 'del-2', challanNumber: 'CHL-002', rentCharge: 2000, rentRemainingBalance: 2000 });
    const mrg = makeBill({ id: 'del-mrg-1', challanNumber: 'CHL-003', gpNumber: null, rentCharge: 500, rentRemainingBalance: 500 });
    const action = resolveRentModalPayAction({
      account: makeAccount({ remainingBalance: 3500 }), deliveries: [out1, out2, mrg],
    });
    expect(action).toMatchObject({
      canPay: true, payAmount: 3000, displayedBalance: 3500,
      payLabel: 'Pay Outward Bills (₹3,000)', balanceLabel: 'Grand Total Due:',
    });
    expect(action.collectDelivery).toBeUndefined();
  });

  it('targets single unpaid bill and notes non-bill held Hamali difference accurately', () => {
    const settle = makeBill({ id: 'del-mrg-1', challanNumber: 'CHL-003', gpNumber: null, rentCharge: 500, rentRemainingBalance: 500 });
    const action = resolveRentModalPayAction({
      account: makeAccount({ remainingBalance: 750 }), deliveries: [settle],
    });
    expect(action).toMatchObject({ canPay: true, payAmount: 500, displayedBalance: 500, payLabel: 'Pay ₹500' });
    expect(action.collectDelivery?.id).toBe('del-mrg-1');
    expect(action.balanceMismatchNote).toContain('250');
  });
});

describe('resolveBillCardBreakdownContext', () => {
  it('excludes pre-settled periods absent from sequential settlement periodRatesByKey', () => {
    const secondBill = makeBill({
      id: 'del-mrg-2', date: new Date('2026-06-15'),
      periodRatesByKey: { SEASON_2025: { small: 95, big: 175 }, JANUARY_2026: { small: 15, big: 35 } },
      billedHamaliAmount: 0, billedHamaliRate: 0,
    });
    const ctx = resolveBillCardBreakdownContext({
      account: makeAccount({ inwardDate: new Date('2024-03-01') }),
      delivery: secondBill, isSettlementBill: true, isRepackingBill: false,
      isSettled: false, isPartiallyPaid: false, excludePeriodKeys: [],
      agreedRates: { small: 120, big: 200 }, hamaliRate: 25,
    });
    expect(ctx.showOutwardBreakdown).toBe(true);
    expect(ctx.effectiveExcludeKeys).toContain('SEASON_2024');
    expect(ctx.effectiveExcludeKeys).not.toContain('SEASON_2025');
    expect(ctx.breakdownHamaliRate).toBe(25);
  });
});
