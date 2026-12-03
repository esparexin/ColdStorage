import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { filterEligibleGrns } from '../groups.helper';

function makeGrn(overrides: Partial<Grn> = {}): Grn {
  return {
    id: 'grn-1',
    facilityId: 'fac-1',
    grnNumber: '2001',
    inwardReceiptNumber: 'RCPT-1',
    date: new Date('2026-01-10'),
    customerId: 'cust-1',
    customerName: 'Ramesh Agro',
    commodityId: 'comm-1',
    commodityName: 'Chilli',
    chamber: 'B2',
    bags: 50,
    smallBags: 50,
    bigBags: 0,
    bagType: 'S',
    rentType: 'Monthly',
    rentAmount: 0,
    createdBy: 'user-1',
    isBondForLoan: false,
    bondNumber: null,
    loanStatus: 'NONE',
    status: 'OPEN',
    ...overrides,
  };
}

describe('filterEligibleGrns', () => {
  const sample = [
    makeGrn({ id: '1', grnNumber: '2001', commodityName: 'Chilli', chamber: 'B2', customerName: 'Ramesh Agro' }),
    makeGrn({ id: '2', grnNumber: '2002', commodityName: 'Turmeric', chamber: 'C1', customerName: 'Suresh Traders' }),
  ];

  it('returns all GRNs when search is empty or whitespace', () => {
    expect(filterEligibleGrns(sample, '')).toHaveLength(2);
    expect(filterEligibleGrns(sample, '   ')).toHaveLength(2);
  });

  it('filters case-insensitively by grnNumber, commodityName, chamber, or customerName', () => {
    expect(filterEligibleGrns(sample, '2002').map((g) => g.id)).toEqual(['2']);
    expect(filterEligibleGrns(sample, 'chilli').map((g) => g.id)).toEqual(['1']);
    expect(filterEligibleGrns(sample, 'c1').map((g) => g.id)).toEqual(['2']);
    expect(filterEligibleGrns(sample, 'ramesh').map((g) => g.id)).toEqual(['1']);
  });
});
