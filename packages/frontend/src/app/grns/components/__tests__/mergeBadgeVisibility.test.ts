import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BAG_CONFIRMATION } from '../bagConfirmation.helper';
import type { Grn, RentSummaryDto } from '@cold-storage/contracts';
import { MergeSourceGrnCard } from '../MergeSourceGrnCard';
import { MergeStep3Settlement } from '../MergeStep3Settlement';

vi.mock('@/components/ui', () => ({ Badge: 'span', Button: 'button' }));
vi.mock('@/components/rent/HybridYearlyRateAdjustments', () => ({ HybridYearlyRateAdjustments: () => null }));
vi.mock('@/lib/date-format', () => ({ formatDisplayDate: String }));
vi.mock('../MergeBagTypeFields', () => ({ MergeBagTypeFields: () => null }));
vi.mock('../WizardStepActions', () => ({ WizardStepActions: () => null }));
vi.mock('@/app/deliveries/components/OutwardRentBreakdown', () => ({
  OutwardRentBreakdown: ({ totalRent, total }: { totalRent?: number; total?: number }) => 'Amount ' + (totalRent ?? total),
}));
vi.mock('../transferRentRates.helper', () => ({ resolveTransferRates: () => ({}) }));
vi.mock('../mergeRentAssessment.helper', () => ({
  calculateMergeSourceRentSummary: () => ({ isConfirmed: true, bagCountLabel: '2 Bags' }),
}));
vi.mock('../mergeStep3.helper', () => ({
  deriveStep3TargetContext: ({ sourceRentSummaries }: { sourceRentSummaries: Record<string, RentSummaryDto> }) => ({
    targetCalc: { totalAmountToPay: 100, totalRent: 100 }, preview: { total: 100 },
    targetSummary: sourceRentSummaries['2009'],
  }),
  deriveStep3SourceContext: () => ({
    rentCalc: { totalAmountToPay: 510, totalRent: 510 }, preview: { total: 510 },
  }),
}));

const movementDate = '2026-12-12';
const lot = (id: string, verified: boolean) => ({
  id, grnNumber: id, date: new Date('2025-01-09'), bags: 2, rentType: 'Seasonal',
  isCompositionVerified: verified, hamaliAmount: 0,
} as Grn);

const summary = (totalPaid: number) => ({ totalPaid } as RentSummaryDto);

describe('merge header badges', () => {
  it.each([false, true])('keeps bag confirmation with verified=%s', (verified) => {
    const html = renderToStaticMarkup(createElement(MergeSourceGrnCard, {
      source: lot('2008', verified), movementDate, confirmation: { ...DEFAULT_BAG_CONFIRMATION, smallBags: 1, bigBags: 1 },
      onConfirmationChange: vi.fn(), submitting: false, commodityHamaliRate: 0,
    }));
    expect(html).not.toContain('Awaiting Verification');
    expect(html.includes('Type 2 (Verified)')).toBe(verified);
    expect(html).toContain('Confirmed: 2 Bags');
  });

  it.each([false, true])('keeps both breakdowns and paid badges with paid=%s', (paid) => {
    const html = renderToStaticMarkup(createElement(MergeStep3Settlement, {
      targetGrn: lot('2009', true), selectedSources: [lot('2008', true)],
      sourceConfirmations: {}, movementDate, submitting: false, onBack: vi.fn(), onNext: vi.fn(),
      sourceRentSummaries: {
        '2008': summary(paid ? 510 : 0), '2009': summary(paid ? 100 : 0),
      },
    }));
    expect(html).not.toContain('Pending');
    expect(html).toContain('100');
    expect(html).toContain('510');
    expect(html.split('Paid (₹0 Due)').length - 1).toBe(paid ? 2 : 0);
  });
});
