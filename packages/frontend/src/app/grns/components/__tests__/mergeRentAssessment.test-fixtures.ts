import type { Grn, RentSummaryDto } from '@cold-storage/contracts';

export function makeSourceGrn(overrides: Partial<Grn> = {}): Grn {
  return {
    id: 'grn-source-0030',
    facilityId: 'fac-1',
    grnNumber: '0030',
    inwardReceiptNumber: 'RCP-0030',
    date: new Date('2024-06-04'),
    customerId: 'cust-1',
    customerName: 'Penchaliah',
    commodityId: 'cmd-1',
    commodityName: 'Mirchi',
    chamber: 'A-09,10',
    bags: 10,
    closingBags: 10,
    bagType: 'S/B',
    smallBags: 0,
    bigBags: 0,
    rentType: 'Seasonal',
    rentAmount: 12000,
    rentPaymentStatus: 'Settled',
    rentRemainingBalance: 0,
    status: 'OPEN',
    createdBy: 'admin',
    bondNumber: null,
    isBondForLoan: false,
    loanStatus: 'NONE',
    ...overrides,
  };
}

export function makeSummary(overrides: Partial<RentSummaryDto> = {}): RentSummaryDto {
  return {
    grnId: 'grn-source-0030',
    grnNumber: '0030',
    facilityId: 'fac-1',
    customerId: 'cust-1',
    customerName: 'Penchaliah',
    commodityName: 'Mirchi',
    chamber: 'A-09,10',
    inwardDate: new Date('2024-06-04'),
    totalBags: 10,
    deliveredBags: 0,
    remainingBags: 10,
    bagPrice: null,
    smallBagPrice: null,
    bigBagPrice: null,
    totalBagsWeight: null,
    rentType: 'Seasonal',
    rentAmount: 12000,
    rentMonths: null,
    totalPaid: 12000,
    remainingBalance: 0,
    paymentStatus: 'Settled',
    rentState: 'SETTLED',
    verificationReason: null,
    payments: [
      {
        id: 'pay-1',
        facilityId: 'fac-1',
        grnId: 'grn-source-0030',
        grnNumber: '0030',
        receiptNumber: 'RCPT-001',
        amountPaid: 12000,
        paymentMode: 'Cash',
        paymentDate: new Date('2024-07-01'),
        notes: 'Full payment',
        createdBy: 'admin',
        createdAt: new Date('2024-07-01'),
      },
    ],
    extensions: [],
    totalDue: 12000,
    remarks: null,
    ...overrides,
  };
}

export function confirmedPeriods(years: number[], seasonal: number, monthly: number) {
  return years.flatMap(year => ['01', '02', '03'].map(month => {
    const start = `${year}-${month}-01`;
    return { start, rate: month === '03' ? seasonal : monthly, hamaliRate: 25, confirmedBy: 'admin', confirmedAt: new Date(start) };
  }));
}
