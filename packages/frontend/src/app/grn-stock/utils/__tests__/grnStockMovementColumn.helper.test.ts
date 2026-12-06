import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import {
  canShowGrnStockMerge,
  formatReceivedSubtext,
  resolveGrnStockStatus,
  resolveMovementDate,
  resolveMovementType,
} from '../grnStockMovementColumn.helper';

function makeGrn(overrides: Partial<Grn> = {}): Grn {
  return {
    id: 'grn-1',
    facilityId: 'fac-1',
    grnNumber: '3001',
    inwardReceiptNumber: 'RCPT-1',
    date: new Date('2026-01-10'),
    customerId: 'cust-1',
    customerName: 'Ramesh',
    commodityId: 'comm-1',
    commodityName: 'Chilli',
    chamber: 'A1',
    bags: 120,
    smallBags: 80,
    bigBags: 40,
    bagType: 'S+B',
    rentType: 'Monthly',
    rentAmount: 0,
    createdBy: 'user-1',
    isBondForLoan: false,
    bondNumber: null,
    loanStatus: 'NONE',
    isCompositionVerified: true,
    status: 'OPEN',
    ...overrides,
  };
}

describe('formatReceivedSubtext', () => {
  it('returns Hybrid when bagType is Hybrid', () => {
    expect(formatReceivedSubtext(makeGrn({ bagType: 'Hybrid', isCompositionVerified: false }))).toBe('Hybrid');
  });

  it('returns S/B breakdown when composition is verified and bags are non-zero', () => {
    expect(formatReceivedSubtext(makeGrn({ smallBags: 80, bigBags: 40, isCompositionVerified: true }))).toBe('S: 80 • B: 40');
  });

  it('returns null when composition is unverified or both counts are zero', () => {
    expect(formatReceivedSubtext(makeGrn({ isCompositionVerified: false }))).toBeNull();
    expect(formatReceivedSubtext(makeGrn({ smallBags: 0, bigBags: 0 }))).toBeNull();
  });
});

describe('resolveMovementType & resolveMovementDate', () => {
  it('resolves closed merged GRN as MergeOut and extracts merge date from remarks', () => {
    const grn = makeGrn({
      status: 'CLOSED',
      mergedIntoGrnNumber: '3002',
      remarks: 'Merged into 3002 on 2026-02-14',
    });
    expect(resolveMovementType(grn)).toEqual({ kind: 'merge-out', label: 'MergeOut' });
    expect(resolveMovementDate(grn)).toBe('2026-02-14');
  });

  it('resolves merge-in, outward, repack, and transfer from stock meta over updatedAt', () => {
    const map = new Map([
      ['3001', { sourceNumbers: ['3000'], date: '2026-02-15' }],
      ['g-out', { sourceNumbers: [], date: null, lastActivityType: 'OUTWARD' as const, lastActivityDate: '2026-02-10' }],
      ['g-rpk', { sourceNumbers: [], date: null, lastActivityType: 'REPACK' as const, lastActivityDate: '2026-02-11' }],
      ['g-trf', { sourceNumbers: [], date: null, lastActivityType: 'TRANSFER_OWNERSHIP' as const, lastActivityDate: '2026-02-12' }],
    ]);
    expect(resolveMovementType(makeGrn({ status: 'OPEN', grnNumber: '3001' }), map)).toEqual({ kind: 'merge-in', label: 'MERGE IN: 3000' });
    expect(resolveMovementDate(makeGrn({ status: 'OPEN', grnNumber: '3001' }), map)).toBe('2026-02-15');

    const outGrn = makeGrn({ id: 'g-out', netDeliveredBags: 5, updatedAt: new Date('2026-12-05') });
    expect(resolveMovementType(outGrn, map)).toEqual({ kind: 'outward', label: 'Outward' });
    expect(resolveMovementDate(outGrn, map)).toBe('2026-02-10');

    expect(resolveMovementType(makeGrn({ id: 'g-rpk' }), map)).toEqual({ kind: 'repack', label: 'Repack' });
    expect(resolveMovementDate(makeGrn({ id: 'g-rpk' }), map)).toBe('2026-02-11');

    expect(resolveMovementType(makeGrn({ id: 'g-trf' }), map)).toEqual({ kind: 'transfer', label: 'Transfer' });
    expect(resolveMovementDate(makeGrn({ id: 'g-trf' }), map)).toBe('2026-02-12');
  });
});

describe('resolveGrnStockStatus & canShowGrnStockMerge', () => {
  it('resolves CLOSED and hides Merge for zero-balance OPEN GRNs, loan holds, or missing permission', () => {
    const zeroBalance = makeGrn({ status: 'OPEN', bags: 2, closingBags: 0 });
    expect(resolveGrnStockStatus(zeroBalance)).toBe('CLOSED');
    expect(canShowGrnStockMerge(zeroBalance, true)).toBe(false);

    const loanHold = makeGrn({ status: 'OPEN', bags: 2, closingBags: 2, loanStatus: 'TAKEN' });
    expect(resolveGrnStockStatus(loanHold)).toBe('OPEN');
    expect(canShowGrnStockMerge(loanHold, true)).toBe(false);

    const active = makeGrn({ status: 'OPEN', bags: 2, closingBags: 2, loanStatus: 'NONE' });
    expect(resolveGrnStockStatus(active)).toBe('OPEN');
    expect(canShowGrnStockMerge(active, false)).toBe(false);
    expect(canShowGrnStockMerge(active, true)).toBe(true);
  });
});
