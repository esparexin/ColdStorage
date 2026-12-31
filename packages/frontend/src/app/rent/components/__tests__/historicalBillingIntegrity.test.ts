import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { buildOutwardBreakdownState, type OutwardBreakdownStateParams } from '../../../deliveries/components/outwardRentBreakdownRows.helper';
import { GatePassRentBillCard } from '../GatePassRentBillCard';
import { OutwardTransactionCard } from '../OutwardTransactionCard';

vi.mock('lucide-react', () => ({ IndianRupee: 'span', Printer: 'span' }));
vi.mock('@/components/ui', () => ({ Badge: 'span', Button: 'button', DataTable: 'table' }));
vi.mock('../GatePassLinkedPayments', () => ({ GatePassLinkedPayments: () => null }));
vi.mock('@/app/deliveries/components/OutwardRentBreakdown', () => ({
  OutwardRentBreakdown: (props: OutwardBreakdownStateParams) =>
    createElement('pre', null, JSON.stringify(buildOutwardBreakdownState(props))),
}));

const account = {
  grnId: 'grn-hist-1', grnNumber: '4000', customerName: 'Balaji', commodityName: 'Mirchi',
  inwardDate: new Date('2024-03-01'), rentType: 'Seasonal', bagType: 'Hybrid',
  payments: [], deliveryBills: [], extensions: [],
} as unknown as RentSummaryDto;

const challanWithSnapshot = {
  id: 'del-out-1', challanNumber: 'CHL-1', date: new Date('2026-12-30'), status: 'ISSUED',
  customerName: 'Balaji', commodityName: 'Mirchi', bagType: 'Hybrid', bagCategory: 'Hybrid',
  smallBags: 2, bigBags: 0, totalBags: 2, seasonalBagPrice: 120, monthlyBagPrice: 80,
  yearlyHybridRates: { '2025': { seasonalRate: 140 }, '2026': { monthlyRate: 90 } },
  periodRatesByKey: {
    SEASON_2024: { small: 120, big: 120 }, JANUARY_2025: { small: 55, big: 55 }, FEBRUARY_2025: { small: 55, big: 55 },
    SEASON_2025: { small: 115, big: 115 }, JANUARY_2026: { small: 65, big: 65 }, FEBRUARY_2026: { small: 65, big: 65 },
    SEASON_2026: { small: 115, big: 115 },
  },
  rentCharge: 1180, billedNetRentAmount: 1130, billedHamaliAmount: 50, billedHamaliRate: 25,
} as unknown as DeliveryChallan;

describe('Phase 6: Historical Billing Integrity on GatePassRentBillCard & OutwardTransactionCard', () => {
  it('renders persisted year-wise periodRatesByKey snapshot verbatim without artificial adjustments', () => {
    const html = renderToStaticMarkup(createElement(OutwardTransactionCard, {
      delivery: challanWithSnapshot, account, agreedRates: { small: 110, big: 185 },
      monthlyRates: { small: 20, big: 35 }, hamaliRate: 25, excludePeriodKeys: [], isExpanded: true, onToggleExpand: vi.fn(),
    }));
    expect(html).toContain('&quot;totalAmount&quot;:1180');
    expect(html).toContain('Jan - Feb 2025');
    expect(html).toContain('(2025) Mar - Dec');
    expect(html).not.toContain('persisted-bill-adjustment');
  });

  it('renders persisted PRIOR_STOCK settlement challan breakup with 0 Hamali inside GatePassRentBillCard', () => {
    const settlement = {
      ...challanWithSnapshot, id: 'del-trf-1', billScope: 'PRIOR_STOCK', rentCharge: 900,
      smallBags: 2, bigBags: 0, totalBags: 2, billedNetRentAmount: 900, billedHamaliAmount: 0,
      periodRatesByKey: {
        SEASON_2024: { small: 85, big: 85 }, JANUARY_2025: { small: 85, big: 85 }, FEBRUARY_2025: { small: 85, big: 85 },
        SEASON_2025: { small: 105, big: 105 }, JANUARY_2026: { small: 45, big: 45 }, FEBRUARY_2026: { small: 45, big: 45 },
      },
    } as unknown as DeliveryChallan;

    const html = renderToStaticMarkup(createElement(GatePassRentBillCard, {
      delivery: settlement, index: 0, account, agreedRates: { small: 110, big: 110 },
      hamaliRate: 25, excludePeriodKeys: [],
    }));
    expect(html).toContain('&quot;totalAmount&quot;:900');
    expect(html).not.toContain('hamali-charges');
    expect(html).toContain('(2025) Mar - Dec');
  });

  it('preserves legacy mismatched bill totals without fabricating missing period breakdowns', () => {
    const legacy = buildOutwardBreakdownState({
      rentType: 'Seasonal', inwardDate: '2024-03-01', deliveryDate: '2026-12-30',
      smallBags: 2, bigBags: 0, bagType: 'Hybrid', bagCategory: 'Hybrid',
      seasonalRates: { small: 110, big: 110 }, monthlyRates: { small: 20, big: 20 },
      totalRent: 777, hamaliRate: 25, reconcileToTotalRent: true,
    });
    expect(legacy.totalAmount).toBe(777);
    expect(legacy.rows.map((r) => r.id)).toEqual(['historical-bill-total']);
    expect(legacy.breakdownNotice).toMatch(/unavailable/i);
  });
});
