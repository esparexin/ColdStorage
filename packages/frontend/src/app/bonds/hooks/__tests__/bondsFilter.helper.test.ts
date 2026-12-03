import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { filterBondGrns } from '../bondsFilter.helper';

function makeBondGrn(overrides: Partial<Grn> = {}): Grn {
  return {
    id: 'grn-1',
    facilityId: 'fac-1',
    grnNumber: '1001',
    inwardReceiptNumber: 'RCPT-1',
    date: new Date('2026-01-15'),
    customerId: 'cust-1',
    customerName: 'Ramesh Traders',
    commodityId: 'comm-1',
    commodityName: 'Turmeric',
    chamber: 'A1',
    bags: 100,
    smallBags: 100,
    bigBags: 0,
    bagType: 'S',
    rentType: 'Monthly',
    rentAmount: 0,
    createdBy: 'user-1',
    status: 'OPEN',
    isBondForLoan: true,
    bondNumber: null,
    loanStatus: 'TAKEN',
    loanBankName: 'SBI Agri',
    loanReferenceNumber: 'LN-442',
    ...overrides,
  };
}

describe('filterBondGrns', () => {
  const sample = [
    makeBondGrn({ id: '1', grnNumber: '1001', customerName: 'Ramesh', loanStatus: 'TAKEN', status: 'OPEN', loanBankName: 'SBI', loanReferenceNumber: 'REF-1' }),
    makeBondGrn({ id: '2', grnNumber: '1002', customerName: 'Suresh', loanStatus: 'CLEARED', status: 'CLOSED', loanBankName: 'HDFC', loanReferenceNumber: 'REF-2' }),
    makeBondGrn({ id: '3', grnNumber: '1003', customerName: 'Mahesh', loanStatus: 'NOT_TAKEN', status: 'OPEN', loanBankName: undefined, loanReferenceNumber: undefined }),
  ];

  it('filters by statusFilter variants', () => {
    expect(filterBondGrns(sample, '', '').map((g) => g.id)).toEqual(['1', '2', '3']);
    expect(filterBondGrns(sample, '', 'LOAN_ACTIVE').map((g) => g.id)).toEqual(['1']);
    expect(filterBondGrns(sample, '', 'LOAN_CLEARED').map((g) => g.id)).toEqual(['2']);
    expect(filterBondGrns(sample, '', 'OPEN').map((g) => g.id)).toEqual(['1', '3']);
    expect(filterBondGrns(sample, '', 'CLOSED').map((g) => g.id)).toEqual(['2']);
  });

  it('matches searchTerm across grnNumber, customerName, loanBankName, and loanReferenceNumber', () => {
    expect(filterBondGrns(sample, '1002', '').map((g) => g.id)).toEqual(['2']);
    expect(filterBondGrns(sample, '  ramesh ', '').map((g) => g.id)).toEqual(['1']);
    expect(filterBondGrns(sample, 'hdfc', '').map((g) => g.id)).toEqual(['2']);
    expect(filterBondGrns(sample, 'ref-1', '').map((g) => g.id)).toEqual(['1']);
  });
});
