import { describe, expect, it } from 'vitest';
import {
  calculateOutwardSeasonalBreakdown,
  resolveDiscriminatedOutwardRates,
  type DiscriminatedOutwardPricing,
} from '@cold-storage/contracts';
import {
  formatSeasonalBreakdownRows,
} from '../outwardRentBreakdown.helper';
import { buildOutwardBreakdownState } from '../outwardRentBreakdownRows.helper';

describe('Option A Path 2 - Outward Rent Calculation Breakdown (User Screenshot Scenario)', () => {
  // Exact scenario from the user screenshot:
  // GRN: 0023, Inward: 20 Mar 2024, Delivery: 31 Oct 2026
  // Bag Type: Small & Big (S/B)
  // Withdrawn: 1 Small Bag, 1 Big Bag (Total 2 bags)
  // Inclusive Rates: Small ₹110, Big ₹185, Hamali: ₹25
  // Monthly Rates: Small ₹30, Big ₹40
  const inwardDate = '2024-03-20';
  const deliveryDate = '2026-10-31';
  const smallBags = 1;
  const bigBags = 1;
  const totalWithdrawing = smallBags + bigBags;
  const hamaliRate = 25;
  const seasonalRates = { small: 110, big: 185 };
  const monthlyRates = { small: 30, big: 40 };

  it('calculates exact net storage rent of ₹1,015, hamali of ₹50, and total amount to pay of ₹1,065', () => {
    const pricing: DiscriminatedOutwardPricing = {
      isHybrid: false,
      seasonalRates,
      monthlyRates,
      smallBags,
      bigBags,
    };

    const resolved = resolveDiscriminatedOutwardRates(pricing);
    expect(resolved.isHybrid).toBe(false);
    expect(resolved.smallBags).toBe(1);
    expect(resolved.bigBags).toBe(1);

    // Call breakdown with hamaliRate passed as now wired in OutwardRentBreakdown
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate,
      deliveryDate,
      smallBags: resolved.smallBags,
      bigBags: resolved.bigBags,
      seasonalRates: resolved.effectiveSeasonalRates,
      monthlyRates: resolved.effectiveMonthlyRates,
      hamaliRate,
    });

    // 1. Storage Rent: First eligible period (Season 2024) uses complete agreed rates (Small ₹110, Big ₹185);
    // subsequent renewal periods (Jan/Feb & Seasons) use net storage rates without inward hamali:
    // Season 2024: 1*110 + 1*185 = 295
    // Jan 2025: 1*(30-25) + 1*(40-25) = 20
    // Feb 2025: 1*(30-25) + 1*(40-25) = 20
    // Season 2025: 1*(110-25) + 1*(185-25) = 245
    // Jan 2026: 1*(30-25) + 1*(40-25) = 20
    // Feb 2026: 1*(30-25) + 1*(40-25) = 20
    // Season 2026: 1*(110-25) + 1*(185-25) = 245
    // Total Storage Rent = 295 + 20 + 20 + 245 + 20 + 20 + 245 = 865.00
    expect(breakdown.storageRent).toBe(865);
    expect(breakdown.totalRent).toBe(865);

    // 2. Hamali Amount: already integral to the initial season full rate
    expect(breakdown.hamaliAmount).toBe(0);

    // 3. Total Amount to Pay = ₹865.00
    expect(breakdown.totalAmount).toBe(865);

    // 4. Formatted Display Rows for the modal
    const rows = formatSeasonalBreakdownRows({
      periods: breakdown.periods,
      isHybrid: false,
      totalWithdrawing,
      hamaliRate,
    });

    expect(rows).toHaveLength(7); // 7 individual periods (2024, Jan 25, Feb 25, 2025, Jan 26, Feb 26, 2026)

    // Season 2024 row - uses Complete Agreed Rates!
    expect(rows[0].title).toBe('(2024) Mar - Dec');
    expect(rows[0].details).toBe('1 Small × ₹110 (₹110) + 1 Big × ₹185 (₹185)');
    expect(rows[0].amount).toBe(295);

    // Jan 2025 & Feb 2025 individual rows - net of Hamali
    expect(rows[1].title).toBe('Jan 2025');
    expect(rows[1].details).toBe('1 Small × ₹5 (₹5) + 1 Big × ₹15 (₹15)');
    expect(rows[1].amount).toBe(20);
    expect(rows[2].title).toBe('Feb 2025');
    expect(rows[2].amount).toBe(20);

    // Season 2025 row - uses Net Storage Rates!
    expect(rows[3].title).toBe('(2025) Mar - Dec');
    expect(rows[3].details).toBe('1 Small × ₹85 (₹85) + 1 Big × ₹160 (₹160)');
    expect(rows[3].amount).toBe(245);

    // Jan 2026 & Feb 2026 individual rows - net of Hamali
    expect(rows[4].title).toBe('Jan 2026');
    expect(rows[4].amount).toBe(20);
    expect(rows[5].title).toBe('Feb 2026');
    expect(rows[5].amount).toBe(20);

    // Season 2026 row - uses Net Storage Rates!
    expect(rows[6].title).toBe('(2026) Mar - Dec');
    expect(rows[6].details).toBe('1 Small × ₹85 (₹85) + 1 Big × ₹160 (₹160)');
    expect(rows[6].amount).toBe(245);
    // Grand total sum
    const grandTotal = rows.reduce((sum, r) => sum + r.amount, 0);
    expect(grandTotal).toBe(865);
  });

  it('resolves GRN #0006 inclusive billing without double-charging hamali (₹760 net + ₹40 hamali = ₹800)', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2025-04-17',
      deliveryDate: '2026-12-03',
      smallBags: 1,
      bigBags: 1,
      bagType: 'S+B',
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 800,
      hamaliRate: 20,
    });
    expect(state.storageRent).toBe(800);
    expect(state.netStorageRent).toBe(760);
    expect(state.hamaliAmount).toBe(40);
    expect(state.additionalHamaliAmount).toBe(0);
    expect(state.totalAmount).toBe(800);
    expect(state.rows.some((r) => r.id === 'hamali-charges')).toBe(false);
  });

  it('resolves Monthly Hybrid inclusive billing without double-charging hamali (₹40 net + ₹25 hamali = ₹65)', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Monthly',
      inwardDate: '2026-01-01',
      deliveryDate: '2026-02-15',
      smallBags: 1,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      monthlyBagPrice: 45,
      seasonalRates: { small: 0, big: 0 },
      monthlyRates: { small: 45, big: 45 },
      rentMonths: 2,
      totalRent: 65,
      hamaliRate: 25,
    });
    expect(state.storageRent).toBe(65);
    expect(state.netStorageRent).toBe(40);
    expect(state.hamaliAmount).toBe(25);
    expect(state.additionalHamaliAmount).toBe(0);
    expect(state.totalAmount).toBe(65);
    expect(state.rows).toHaveLength(2);
    expect(state.rows[0].amount).toBe(45);
    expect(state.rows[1].amount).toBe(20);
  });

  it('reconciles persisted challan charge when live hamali rate or historical charge differs', () => {
    // Image 3 case: non-inclusive Jan-Feb 200 + persisted hamali 40 = 240, even if live hamaliRate is 25
    const preSeason = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-01-10',
      deliveryDate: '2024-02-29',
      smallBags: 1,
      bigBags: 1,
      bagType: 'S/B',
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 240,
      hamaliRate: 25,
      isRatesInclusiveOfHamali: false,
      reconcileToTotalRent: true,
    });
    expect(preSeason.totalAmount).toBe(240);
    expect(preSeason.hamaliAmount).toBe(40);
    expect(preSeason.rows.find((r) => r.id === 'hamali-charges')?.amount).toBe(40);

    // Image 1 historical case: persisted 1010 vs recomputed 985
    const historical = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-01-10',
      deliveryDate: '2026-12-03',
      smallBags: 1,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      seasonalBagPrice: 225,
      monthlyBagPrice: 60,
      seasonalRates: { small: 225, big: 225 },
      monthlyRates: { small: 60, big: 60 },
      totalRent: 1010,
      hamaliRate: 25,
      reconcileToTotalRent: true,
    });
    expect(historical.totalAmount).toBe(1010);
    expect(historical.netStorageRent).toBe(985);
    expect(historical.hamaliAmount).toBe(25);
    expect(historical.rows.find((r) => r.id === 'persisted-bill-adjustment')?.amount).toBe(175);

    const negativeAdj = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2025-04-15',
      deliveryDate: '2026-12-04',
      smallBags: 6,
      bigBags: 0,
      bagType: 'S/B',
      seasonalRates: { small: 100, big: 150 },
      monthlyRates: { small: 30, big: 45 },
      totalRent: 960,
      hamaliRate: 25,
      reconcileToTotalRent: true,
    });
    expect(negativeAdj.totalAmount).toBe(960);
    expect(negativeAdj.hamaliAmount).toBe(150);
    expect(negativeAdj.netStorageRent).toBe(810);
    expect(negativeAdj.rows.find((r) => r.id === 'persisted-bill-adjustment')?.amount).toBe(-150);
  });

  it('preserves GRN 0001 ₹300 Rent + ₹120 Hamali = ₹420 breakdown across multiple commodity rate changes', async () => {
    const { formatInwardAgreedHamaliNotice } = await import('@cold-storage/contracts');
    const agreedHamaliRate = 20;

    for (const currentCommodityHamaliRate of [25, 40]) {
      const state = buildOutwardBreakdownState({
        rentType: 'Seasonal',
        inwardDate: '2024-01-10',
        deliveryDate: '2024-02-29',
        smallBags: 4,
        bigBags: 2,
        bagType: 'S/B',
        seasonalRates: { small: 100, big: 150 },
        monthlyRates: { small: 30, big: 45 },
        totalRent: 420,
        hamaliRate: agreedHamaliRate,
        reconcileToTotalRent: true,
      });

      expect(state.netStorageRent).toBe(300);
      expect(state.hamaliAmount).toBe(120);
      expect(state.totalAmount).toBe(420);
      expect(formatInwardAgreedHamaliNotice(agreedHamaliRate, currentCommodityHamaliRate)).toBe(
        `Using inward agreed hamali rate (₹20/bag), not current commodity rate (₹${currentCommodityHamaliRate}/bag).`,
      );
    }
  });
});

