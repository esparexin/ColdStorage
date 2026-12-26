import { confirmedPeriods } from './mergeRentAssessment.test-fixtures';
import { describe, expect, it } from 'vitest';
import { calculateMergeSourceRentSummary } from '../mergeRentAssessment.helper';
import { computeTransferRentAssessment } from '../transferRentAssessment.helper';
import { makeSourceGrn } from './mergeRentAssessment.test-fixtures';

describe('mergeRentAssessment.helper - calculateMergeSourceRentSummary', () => {
  it('computes Hybrid source GRN rent, hamali, and total to pay correctly', () => {
    const source = makeSourceGrn({
      rentAmount: 0,
      id: 'grn-source-0008', hybridRenewals: confirmedPeriods([2026], 120, 60),
      grnNumber: '0008',
      date: new Date('2025-03-01'),
      bags: 100,
      closingBags: 100,
      bagType: 'Hybrid',
      rentType: 'Seasonal',
    });

    const result = calculateMergeSourceRentSummary({
      source,
      confirmation: {
        category: 'Hybrid',
        quantity: 100,
        smallBags: 100,
        bigBags: 0,
        seasonalBagPrice: 120,
        monthlyBagPrice: 60,
        bagPrice: 120,
      },
      movementDate: '2026-10-23',
      targetGrnDate: new Date('2026-03-01'),
      commodityHamaliRate: 25,
    });

    expect(result.isHybrid).toBe(true);
    expect(result.bagTypeLabel).toBe('Hybrid');
    expect(result.totalBags).toBe(100);
    expect(result.bagCountLabel).toBe('100 Bags');
    expect(result.hamaliAmount).toBe(0);
    expect(result.netStorageRent).toBe(16500);
    expect(result.totalRent).toBe(16500);
    expect(result.totalAmountToPay).toBe(16500);
  });

  it('computes S/B source GRN with split counts and formats breakdown label', () => {
    const source = makeSourceGrn({
      rentAmount: 0,
      id: 'grn-source-0007',
      grnNumber: '0007',
      date: new Date('2024-03-01'),
      bags: 100,
      closingBags: 100,
      bagType: 'S/B',
      smallBags: 60,
      bigBags: 40,
      smallBagPrice: 100,
      bigBagPrice: 150,
      rentType: 'Seasonal',
    });

    const result = calculateMergeSourceRentSummary({
      source,
      confirmation: {
        category: 'S/B',
        quantity: 100,
        smallBags: 60,
        bigBags: 40,
        seasonalBagPrice: '',
        monthlyBagPrice: '',
        bagPrice: '',
      },
      movementDate: '2025-01-01',
      commodityHamaliRate: 20,
    });

    expect(result.isHybrid).toBe(false);
    expect(result.bagTypeLabel).toBe('S/B');
    expect(result.smallBags).toBe(60);
    expect(result.bigBags).toBe(40);
    expect(result.bagCountLabel).toBe('100 Bags (60 Small, 40 Big)');
    expect(result.hamaliAmount).toBe(0);
    expect(result.netStorageRent).toBe(10000);
    // 60 * 100 + 40 * 150 = 6,000 + 6,000 = 12,000 inclusive
    expect(result.totalRent).toBe(10000);
    expect(result.totalAmountToPay).toBe(10000);
  });

  it('handles unconfirmed S/B composition by labeling Pending Split', () => {
    const source = makeSourceGrn({
      rentAmount: 0,
      id: 'grn-source-0005',
      grnNumber: '0005',
      date: new Date('2024-03-01'),
      bags: 100,
      closingBags: 100,
      bagType: 'S/B',
      smallBags: 0,
      bigBags: 0,
      isCompositionVerified: false,
    });

    const result = calculateMergeSourceRentSummary({
      source,
      confirmation: {
        category: 'S/B',
        quantity: '',
        smallBags: '',
        bigBags: '',
        seasonalBagPrice: '',
        monthlyBagPrice: '',
        bagPrice: '',
      },
      movementDate: '2024-11-01',
      commodityHamaliRate: 0,
    });

    expect(result.isHybrid).toBe(false);
    expect(result.isConfirmed).toBe(false);
    expect(result.bagCountLabel).toBe('Pending Split');
  });

  it('excludes historical hamali and respects snapshot even after partial deliveries', () => {
    const source = makeSourceGrn({
      rentAmount: 0,
      id: 'grn-source-partially-delivered',
      grnNumber: '0033',
      date: new Date('2025-03-01'),
      bags: 100,
      closingBags: 60,
      hamaliAmount: 500,
      hamaliRate: 5,
      bagType: 'Hybrid',
      rentType: 'Seasonal',
    });

    const result = calculateMergeSourceRentSummary({
      source,
      confirmation: {
        category: 'Hybrid',
        quantity: 60,
        smallBags: 60,
        bigBags: 0,
        seasonalBagPrice: 50,
        monthlyBagPrice: 10,
        bagPrice: 50,
      },
      movementDate: '2025-10-23',
      commodityHamaliRate: 5,
    });

    expect(source.hamaliAmount).toBe(500);
    expect(result.hamaliAmount).toBe(0);
  });

  it('keeps active subscription storage rent at ₹0 while preserving the stored snapshot for live target GRN', () => {
    const target = makeSourceGrn({
      rentAmount: 0,
      id: 'grn-target-2026',
      grnNumber: '5001',
      date: new Date('2026-04-01'),
      bags: 100,
      closingBags: 100,
      bagType: 'Hybrid',
      rentType: 'Seasonal',
      hamaliAmount: 2500,
    });

    const result = calculateMergeSourceRentSummary({
      source: target,
      movementDate: '2026-08-01',
      commodityHamaliRate: 25,
      isTargetGrn: true,
    });

    expect(result.totalRent).toBe(0);
    expect(target.hamaliAmount).toBe(2500);
    expect(result.hamaliAmount).toBe(0);
    expect(result.totalAmountToPay).toBe(0); // Preserved live target subscription incurs ₹0 merge dues
    expect(result.isConfirmed).toBe(true);
    expect(result.bagCountLabel).toBe('100 Bags');
  });

  it('computes historical rent dues when target GRN belongs to previous closed season', () => {
    const target = makeSourceGrn({
      rentAmount: 0,
      id: 'grn-target-2023', hybridRenewals: confirmedPeriods([2024, 2025, 2026], 100, 50),
      grnNumber: '4001',
      date: new Date('2023-04-01'),
      bags: 100,
      closingBags: 100,
      bagType: 'Hybrid',
      rentType: 'Seasonal',
      bagPrice: 100,
    });

    const result = calculateMergeSourceRentSummary({
      source: target,
      confirmation: {
        category: 'Hybrid',
        quantity: 100,
        smallBags: 100,
        bigBags: 0,
        seasonalBagPrice: 100,
        monthlyBagPrice: 50,
        bagPrice: 100,
      },
      movementDate: '2026-08-01',
      commodityHamaliRate: 25,
      isTargetGrn: true,
    });

    expect(result.totalRent).toBeGreaterThan(0);
    expect(result.totalAmountToPay).toBeGreaterThan(0);
  });

  it('reconciles GRN #0006 Merge and Ownership Transfer completed-period assessments identically to ₹440 without double-charging hamali', () => {
    const grn0006 = makeSourceGrn({
      id: 'grn-0006', grnNumber: '0006', date: new Date('2025-04-17'), bags: 2, closingBags: 2,
      bagType: 'S/B', smallBags: 1, bigBags: 1, smallBagPrice: 135, bigBagPrice: 225,
      rentType: 'Seasonal', rentAmount: 0, hamaliRate: 20, hamaliAmount: 40,
    });
    const ratesCommodity = {
      rates: [
        { id: 'r-s', commodityId: 'cmd-1', rentType: 'Seasonal' as const, smallRate: 135, bigRate: 225, isActive: true },
        { id: 'r-m', commodityId: 'cmd-1', rentType: 'Monthly' as const, smallRate: 40, bigRate: 60, isActive: true },
      ],
    };
    const mergeSummary = calculateMergeSourceRentSummary({
      source: grn0006,
      confirmation: { category: 'S/B', quantity: 2, smallBags: 1, bigBags: 1, bagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '' },
      movementDate: '2026-12-03', targetGrnDate: new Date('2026-06-01'), commodityHamaliRate: 25, commodity: ratesCommodity,
    });
    expect(mergeSummary).toMatchObject({ hamaliRate: 20, totalRent: 440, netStorageRent: 440, hamaliAmount: 0, totalAmountToPay: 440 });

    const transferSummary = computeTransferRentAssessment({
      currentGrn: grn0006, remainingBags: 2, movementDate: '2026-12-03', sourceBagCategory: 'S/B',
      sourceQuantity: '', sourceBagPrice: '', confirmedSmallBags: 1, confirmedBigBags: 1,
      hamaliRate: 20, seasonalRates: { small: 135, big: 225 }, monthlyRates: { small: 40, big: 60 },
    });
    expect(transferSummary).toMatchObject({ totalRent: 440, totalObligation: 440 });
  });
});
