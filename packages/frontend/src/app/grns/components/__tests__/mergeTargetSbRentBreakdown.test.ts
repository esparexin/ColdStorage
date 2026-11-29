import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { calculateOutwardSeasonalBreakdown } from '@cold-storage/contracts';
import { calculateMergeSourceRentSummary } from '../mergeRentAssessment.helper';
import {
  deriveLivePeriodLabel,
  formatSeasonalBreakdownRows,
} from '../../../deliveries/components/outwardRentBreakdown.helper';

describe('Merge Step 3 Settlement - Target GRN S/B Breakdown SSOT Alignment', () => {
  it('correctly preserves S/B composition for Target GRN with uniform bag price without forcing Hybrid', () => {
    const movementDate = '2026-03-15';
    const targetSb5011: Grn = {
      id: 'grn-5011',
      facilityId: 'fac-1',
      grnNumber: '5011',
      inwardReceiptNumber: 'RCP-5011',
      date: new Date('2025-02-05'),
      customerId: 'cust-kalyan',
      customerName: 'KALYAN',
      commodityId: 'cmd-mirchi',
      commodityName: 'Mirchi',
      chamber: 'CH-01',
      bags: 2,
      closingBags: 2,
      bagType: 'S/B',
      smallBags: 2,
      bigBags: 0,
      bagPrice: 225,
      rentAmount: 0,
      rentType: 'Seasonal',
      status: 'OPEN',
      createdBy: 'admin',
      isBondForLoan: false,
      bondNumber: null,
      loanStatus: 'NONE',
      isCompositionVerified: true,
    };

    const targetCalc = calculateMergeSourceRentSummary({
      source: targetSb5011,
      confirmation: {
        category: 'S/B',
        quantity: 2,
        smallBags: 2,
        bigBags: 0,
        confirmedSmallBags: 2,
        confirmedBigBags: 0,
        bagPrice: 225,
        seasonalBagPrice: 225,
        monthlyBagPrice: 45,
      },
      movementDate,
      commodityHamaliRate: 0,
      isTargetGrn: true,
    });

    expect(targetCalc.isHybrid).toBe(false);
    expect(targetCalc.bagTypeLabel).toBe('S/B');
    expect(targetCalc.smallBags).toBe(2);
    expect(targetCalc.bigBags).toBe(0);
    // Prior season completed periods are evaluated for historical assessment
    expect(targetCalc.totalRent).toBeGreaterThan(0);

    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: targetSb5011.date,
      deliveryDate: movementDate,
      smallBags: targetCalc.smallBags,
      bigBags: targetCalc.bigBags,
      seasonalRates: { small: 225, big: 225 },
      monthlyRates: { small: 45, big: 45 },
      excludePeriodKeys: targetCalc.excludePeriodKeys,
    });

    const rows = formatSeasonalBreakdownRows({
      periods: breakdown.periods,
      isHybrid: targetCalc.isHybrid,
      totalWithdrawing: 2,
      livePeriodLabel: deriveLivePeriodLabel(movementDate, targetCalc.excludePeriodKeys),
    });

    // Rows must render with explicit Small bag details, NOT generic "2 Bags × ₹..."
    expect(rows[0]?.details).toContain('Small');
    expect(rows[0]?.details).not.toContain('Bags ×');
    expect(rows[1]?.details).toContain('Small');
    expect(rows[1]?.details).not.toContain('Bags ×');
  });

  it('preserves ₹0 merge settlement dues for active live season S/B target lot', () => {
    const movementDate = '2026-03-15';
    const liveTargetSb: Grn = {
      id: 'grn-5012',
      facilityId: 'fac-1',
      grnNumber: '5012',
      inwardReceiptNumber: 'RCP-5012',
      date: new Date('2026-03-10'),
      customerId: 'cust-kalyan',
      customerName: 'KALYAN',
      commodityId: 'cmd-mirchi',
      commodityName: 'Mirchi',
      chamber: 'CH-01',
      bags: 10,
      closingBags: 10,
      bagType: 'S/B',
      smallBags: 6,
      bigBags: 4,
      bagPrice: 150,
      rentAmount: 0,
      rentType: 'Seasonal',
      status: 'OPEN',
      createdBy: 'admin',
      isBondForLoan: false,
      bondNumber: null,
      loanStatus: 'NONE',
      isCompositionVerified: true,
    };

    const targetCalc = calculateMergeSourceRentSummary({
      source: liveTargetSb,
      movementDate,
      commodityHamaliRate: 0,
      isTargetGrn: true,
    });

    expect(targetCalc.isHybrid).toBe(false);
    expect(targetCalc.bagTypeLabel).toBe('S/B');
    expect(targetCalc.smallBags).toBe(6);
    expect(targetCalc.bigBags).toBe(4);
    expect(targetCalc.totalRent).toBe(0);
  });
});
