import { describe, expect, it } from 'vitest';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import {
  computeRentTabCounts,
  filterRentAccounts,
  getRentStatusCategory,
  isBilledRentAccount,
} from '../rentFilter.helper';
import { getRentRowStatusBadge, projectRentBillRows } from '../rentTableRows.helper';
import { resolveGatePassBillState } from '../rentDeliveries.helper';
import { deriveRentHistoryDisplay } from '../rentHistoryModal.helper';

function makeZeroSettlementAccount(deliveryId: string, challanNumber: string): RentSummaryDto {
  const billDate = new Date('2026-04-01T10:00:00.000Z');
  return {
    grnId: `grn-${deliveryId}`,
    grnNumber: `GRN-${challanNumber}`,
    facilityId: 'fac-1',
    customerId: 'cust-1',
    customerName: 'Zero Party',
    commodityId: 'cmd-1',
    commodityName: 'Chilli',
    chamber: 'CH-1',
    inwardDate: billDate,
    rentType: 'Monthly',
    rentAmount: 0,
    totalBags: 20,
    smallBags: 20,
    bigBags: 0,
    remainingBags: 20,
    deliveredBags: 0,
    totalDue: 0,
    totalPaid: 0,
    remainingBalance: 0,
    paymentStatus: 'Settled',
    rentState: 'UNBILLED',
    extensions: [],
    payments: [],
    deliveryBills: [
      {
        deliveryId,
        challanNumber,
        gpNumber: null,
        date: billDate,
        totalBags: 20,
        smallBags: 20,
        bigBags: 0,
        rentCharge: 0,
        rentTotalPaid: 0,
        rentRemainingBalance: 0,
        rentPaymentStatus: 'Settled',
      },
    ],
  };
}

describe('Zero-value settlement bills in /rent helpers (Q-02)', () => {
  const zeroPrefixes: Array<[string, string]> = [
    ['del-mrg-001', 'CHL-MRG-001'],
    ['del-rpk-old-001', 'CHL-RPK-001'],
    ['del-srt-001', 'CHL-SRT-001'],
    ['del-trf-001', 'CHL-TRF-001'],
  ];

  it.each(zeroPrefixes)('never bills the running subscription alongside %s', (id, number) => {
    const account = makeZeroSettlementAccount(id, number);
    account.rentAmount = 720;
    account.rentType = 'Seasonal';
    const bill = account.deliveryBills![0];
    expect(projectRentBillRows([account]).map(row => row.totalDue)).toEqual([0]);
    bill.rentCharge = 100;
    bill.rentRemainingBalance = 100;
    bill.rentPaymentStatus = 'Not Settled';
    expect(projectRentBillRows([account])).toMatchObject([{ deliveryId: id, totalDue: 100, remainingBalance: 100 }]);
  });

  it('retains a physical bill alongside linked movement rent without projecting the active subscription', () => {
    const account = makeZeroSettlementAccount('del-mrg-1', 'CHL-01');
    account.rentAmount = 870;
    const bill = account.deliveryBills![0];
    account.deliveryBills = [
      { ...bill, movementId: 'mov-1', rentCharge: 100, rentRemainingBalance: 100, rentPaymentStatus: 'Not Settled' },
      { ...bill, deliveryId: 'del-2', challanNumber: 'CHL-02', gpNumber: 'GP-1', rentCharge: 150, rentTotalPaid: 150 },
    ];
    const rows = projectRentBillRows([account]);
    expect(rows.map(row => row.totalDue)).toEqual([100, 150]);
    expect(rows.map(row => row.remainingBalance)).toEqual([100, 0]);
  });

  it('classifies ₹0 settlement bills as SETTLED and keeps them visible in /rent ledger', () => {
    const accounts = zeroPrefixes.map(([id, num]) => makeZeroSettlementAccount(id, num));
    for (const acc of accounts) {
      expect(getRentStatusCategory(acc)).toBe('SETTLED');
      expect(isBilledRentAccount(acc)).toBe(true);
    }

    const counts = computeRentTabCounts(accounts);
    expect(counts).toEqual({ all: 4, unpaid: 0, partiallyPaid: 0, settled: 4 });
    expect(filterRentAccounts(accounts, { searchTerm: '', statusFilter: 'SETTLED', typeFilter: '' })).toHaveLength(4);
    expect(filterRentAccounts(accounts, { searchTerm: '', statusFilter: 'NO_DUES', typeFilter: '' })).toHaveLength(0);

    const rows = projectRentBillRows(accounts);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(getRentRowStatusBadge(row)).toEqual({ label: 'Settled', variant: 'success', isSettled: true });
    }
  });

  it('marks ₹0 settlement challans settled in GatePassRentBillCard and RentHistoryModal displays', () => {
    const account = makeZeroSettlementAccount('del-srt-001', 'CHL-SRT-001');
    const challan = {
      id: 'del-srt-001',
      facilityId: 'fac-1',
      grnId: account.grnId,
      grnNumber: account.grnNumber,
      challanNumber: 'CHL-SRT-001',
      gpNumber: null,
      date: new Date('2026-04-01T10:00:00.000Z'),
      customerId: 'cust-1',
      customerName: 'Zero Party',
      commodityId: 'cmd-1',
      commodityName: 'Chilli',
      smallBags: 20,
      bigBags: 0,
      totalBags: 20,
      rentCharge: 0,
      status: 'ISSUED',
    } as DeliveryChallan;

    const billState = resolveGatePassBillState(account, challan);
    expect(billState.isSettlementBill).toBe(true);
    expect(billState.isSettled).toBe(true);
    expect(billState.remainingDue).toBe(0);

    const modalDisplay = deriveRentHistoryDisplay(account, challan);
    expect(modalDisplay.title).toBe('Cash Memos & Rent Bill: Settlement (CHL-SRT-001)');
    expect(modalDisplay.statRentLabel).toBe('Settlement Bill');
    expect(modalDisplay.statTotalRent).toBe('₹0');
    expect(modalDisplay.statRemaining).toBe('₹0 (Settled)');
  });

  it('does not project duplicate inward row when del-trf- or del-mrg- already bills acc.rentAmount (Q-05)', () => {
    const base = makeZeroSettlementAccount('del-trf-1', 'CHL-26-27-0002');
    const monthlyTransferGrn: RentSummaryDto = {
      ...base,
      rentAmount: 150,
      totalDue: 150,
      remainingBalance: 150,
      rentState: 'PENDING',
      paymentStatus: 'Not Settled',
      deliveryBills: [
        {
          deliveryId: 'del-trf-1',
          challanNumber: 'CHL-26-27-0002',
          gpNumber: null,
          date: new Date('2026-04-01T10:00:00.000Z'),
          totalBags: 20,
          smallBags: 20,
          bigBags: 0,
          rentCharge: 150,
          rentTotalPaid: 0,
          rentRemainingBalance: 150,
          rentPaymentStatus: 'Not Settled',
        },
      ],
    };
    const rows = projectRentBillRows([monthlyTransferGrn]);
    expect(rows).toHaveLength(1);
    expect(rows[0].deliveryId).toBe('del-trf-1');
    expect(rows[0].totalDue).toBe(150);
  });
});
