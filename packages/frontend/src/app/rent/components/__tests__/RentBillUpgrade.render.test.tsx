import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { DeliveryChallan, Grn, RentSummaryDto } from '@cold-storage/contracts';
import { MergeTargetSettlementCard } from '../../../grns/components/MergeTargetSettlementCard';
import { GatePassRentBillCard } from '../GatePassRentBillCard';
import { RentBillingChargesSection } from '../RentBillingChargesSection';
import { RentHistoryModalFooter } from '../RentHistoryModalFooter';

const mockDeliveries: DeliveryChallan[] = [];
vi.mock('../../hooks/useRentBillingCharges', () => ({
  useRentBillingCharges: () => ({
    loading: false,
    activeDeliveries: mockDeliveries,
    excludePeriodKeys: [],
    agreedRates: { small: 120, big: 200 },
    monthlyRates: { small: 40, big: 60 },
    hamaliRate: 25,
    commodityHamaliRate: 25,
    isBilledAtOutward: true,
    storageRentTotal: 0,
    rows: [],
  }),
}));

vi.mock('lucide-react', () => ({ IndianRupee: 'span', Printer: 'span', ChevronRight: 'span' }));
vi.mock('@/lib/date-format', () => ({ formatDisplayDate: (d: unknown) => String(d) }));
vi.mock('@/components/ui', () => ({
  Badge: ({ children }: { children?: unknown }) => createElement('span', null, children as never),
  Button: ({ children }: { children?: unknown }) => createElement('button', null, children as never),
  DataTable: () => createElement('table', null, 'legacy-table'),
  FeedbackStates: { Loading: () => null, Empty: () => null },
}));
vi.mock('@/app/deliveries/components/OutwardRentBreakdown', () => ({
  OutwardRentBreakdown: ({ periodRatesByKey, excludePeriodKeys }: { periodRatesByKey?: unknown; excludePeriodKeys?: string[] }) =>
    createElement('div', { 'data-periods': JSON.stringify(periodRatesByKey ?? null), 'data-excl': JSON.stringify(excludePeriodKeys ?? []) }, 'OutwardRentBreakdown'),
}));

const account = {
  grnId: 'grn-1', grnNumber: '0007', customerName: 'Balaji', commodityName: 'Mirchi',
  inwardDate: new Date('2025-03-01'), rentType: 'Seasonal', bagType: 'S/B',
  remainingBalance: 950, totalPaid: 0, extensions: [],
  payments: [
    {
      id: 'pay-1', facilityId: 'fac-1', grnId: 'grn-1', grnNumber: '0007',
      deliveryId: 'del-paid', challanNumber: 'CHL-PAID', receiptNumber: 'CM-101',
      amountPaid: 500, paymentMode: 'Cash', paymentDate: new Date('2026-04-01'), createdBy: 'admin', createdAt: new Date('2026-04-01'),
    },
  ],
} as unknown as RentSummaryDto;

const unpaidBill = {
  id: 'del-mrg-1', challanNumber: 'CHL-0035', date: new Date('2026-06-15'), status: 'ISSUED',
  customerName: 'Balaji', commodityName: 'Mirchi', bagType: 'S/B', smallBags: 5, bigBags: 5, totalBags: 10,
  rentCharge: 950, rentTotalPaid: 0, rentRemainingBalance: 950, billedSmallRate: 120, billedBigRate: 200,
  billedHamaliAmount: 0, periodRatesByKey: { SEASON_2025: { small: 95, big: 175 } },
} as unknown as DeliveryChallan;

describe('Phase 7B.2 & 7B.3 Rent Bill & Target Merge UI Upgrade', () => {
  it('renders single unpaid bill with breakup, single Pay action, and no Print Bill button', () => {
    const html = renderToStaticMarkup(createElement(GatePassRentBillCard, {
      delivery: unpaidBill, index: 0, account, agreedRates: { small: 120, big: 200 },
      hamaliRate: 25, excludePeriodKeys: [], canCollect: true, canPrint: true, onCollectDelivery: vi.fn(),
    }));
    expect(html).toContain('Pay ₹950');
    expect(html).toContain('OutwardRentBreakdown');
    expect(html).toContain('SEASON_2025');
    expect(html).not.toContain('Print Bill');
    expect(html).not.toContain('Collect Rent');
  });

  it('renders fully paid bill with Cash Memo receipt and zero Pay buttons', () => {
    const paidBill = { ...unpaidBill, id: 'del-paid', challanNumber: 'CHL-PAID', rentCharge: 500, rentTotalPaid: 500, rentRemainingBalance: 0 } as unknown as DeliveryChallan;
    const html = renderToStaticMarkup(createElement(GatePassRentBillCard, {
      delivery: paidBill, index: 0, account: { ...account, remainingBalance: 0, totalPaid: 500 },
      agreedRates: { small: 120, big: 200 }, excludePeriodKeys: [], canCollect: true, canPrint: true, onPrintReceipt: vi.fn(),
    }));
    expect(html).toContain('CM-101');
    expect(html).toContain('Print');
    expect(html).not.toContain('Pay ₹');
    expect(html).not.toContain('OutwardRentBreakdown');

    const footerHtml = renderToStaticMarkup(createElement(RentHistoryModalFooter, {
      account: { ...account, remainingBalance: 950 }, deliveries: [paidBill, unpaidBill], selectedDelivery: paidBill,
      canCollect: true, onClose: vi.fn(), onOpenCollect: vi.fn(),
    }));
    expect(footerHtml).not.toContain('Pay ₹');
  });

  it('renders partially paid bill with breakup, remaining Pay action, and Cash Memo Print', () => {
    const partialBill = {
      ...unpaidBill, id: 'del-paid', challanNumber: 'CHL-PAID', rentCharge: 950, rentTotalPaid: 500, rentRemainingBalance: 450,
    } as unknown as DeliveryChallan;
    const html = renderToStaticMarkup(createElement(GatePassRentBillCard, {
      delivery: partialBill, index: 0, account: { ...account, remainingBalance: 450, totalPaid: 500 },
      agreedRates: { small: 120, big: 200 }, hamaliRate: 25, excludePeriodKeys: [],
      canCollect: true, canPrint: true, onCollectDelivery: vi.fn(), onPrintReceipt: vi.fn(),
    }));
    expect(html).toContain('Partial');
    expect(html).toContain('Pay ₹450');
    expect(html).toContain('CM-101');
    expect(html).toContain('Print');
    expect(html).toContain('OutwardRentBreakdown');
  });

  it('renders Consolidated Rent Bill collapsed by default with Grand Total Due and eligible Outward Pay', () => {
    const out1 = { ...unpaidBill, id: 'del-out-1', challanNumber: 'CHL-1', gpNumber: 'GP-1', rentCharge: 1000, rentRemainingBalance: 1000 } as unknown as DeliveryChallan;
    const out2 = { ...unpaidBill, id: 'del-out-2', challanNumber: 'CHL-2', gpNumber: 'GP-2', rentCharge: 2000, rentRemainingBalance: 2000 } as unknown as DeliveryChallan;
    const mrg = { ...unpaidBill, id: 'del-mrg-1', challanNumber: 'CHL-3', rentCharge: 500, rentRemainingBalance: 500 } as unknown as DeliveryChallan;
    mockDeliveries.splice(0, mockDeliveries.length, out1, out2, mrg);

    const html = renderToStaticMarkup(createElement(RentBillingChargesSection, {
      account: { ...account, outwardRentCharges: 3000, remainingBalance: 3500 },
      originSeason: 2025, canCollect: true, canPrint: true, onCollectDelivery: vi.fn(), onPrintReceipt: vi.fn(),
    }));
    expect(html).toContain('Consolidated Rent Bill (3 Bills)');
    expect(html).toContain('Grand Total Due: ₹3,500');
    expect(html).toContain('Expand All');
    expect(html).toContain('Pay Outward Dues (₹3,000)');
    expect(html).toContain('Settlement and repacking bills are collected individually');
    expect(html).toContain('<details');
    expect(html).not.toMatch(/<details[^>]*\bopen(?:=""|\b)/);
  });

  it('distinguishes existing target GRN balance from newly assessed merge dues in MergeTargetSettlementCard', () => {
    const targetGrn = {
      id: 'grn-tgt', grnNumber: '0009', customerName: 'Balaji', date: new Date('2025-03-01'),
      rentType: 'Seasonal', bagType: 'S/B', bags: 10, closingBags: 10,
    } as unknown as Grn;
    const html = renderToStaticMarkup(createElement(MergeTargetSettlementCard, {
      targetGrn,
      targetCalc: {
        isHybrid: false, totalBags: 10, smallBags: 10, bigBags: 0, hamaliAmount: 0, hamaliRate: 25,
        seasonalRates: { small: 120, big: 200 }, monthlyRates: { small: 40, big: 60 },
        excludePeriodKeys: [], netStorageRent: 950, totalRent: 950, totalAmountToPay: 950,
        bagTypeLabel: 'S/B', bagCountLabel: '10 Bags',
      } as never,
      movementDate: '2026-06-15',
      targetSummary: { totalPaid: 200, remainingBalance: 1400, totalDue: 1600 },
    }));
    expect(html).toContain('Existing GRN Outstanding Balance (prior to merge)');
    expect(html).toContain('1,400');
    expect(html).toContain('Newly Assessed Merge Dues (Completed Storage Rent)');
  });
});
