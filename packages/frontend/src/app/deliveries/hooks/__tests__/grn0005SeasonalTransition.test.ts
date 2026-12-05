import { describe, expect, it } from 'vitest';
import { computeOutwardRentCharge } from '../deliveryRent.helper';
import { calculateOutwardSeasonalBreakdown } from '@cold-storage/contracts';
import { formatSeasonalBreakdownRows } from '../../components/outwardRentBreakdown.helper';

describe('GRN 0005 Seasonal Transition Remediation', () => {
  const inwardDate = '2026-01-01';
  const deliveryDate = '2026-11-02';
  const monthlyRates = { small: 45, big: 65 };
  const seasonalRates = { small: 125, big: 205 }; // Gross rate inclusive of ₹25 hamali: net is 100 / 180

  it('calculates 1 month monthly rent for January-only outward delivery', () => {
    const rent = computeOutwardRentCharge({
      rentType: 'Monthly',
      bagCategory: 'Small & Big',
      smallBags: 1,
      bigBags: 1,
      smallBagPrice: 45,
      bigBagPrice: 65,
      inwardDate: '2026-01-01',
      deliveryDate: '2026-01-20',
      rentMonths: 1,
    });
    // 1 small * 45 + 1 big * 65 = 110
    expect(rent).toBe(110);
  });

  it('calculates 2 months monthly rent for February outward delivery', () => {
    const rent = computeOutwardRentCharge({
      rentType: 'Monthly',
      bagCategory: 'Small & Big',
      smallBags: 1,
      bigBags: 1,
      smallBagPrice: 45,
      bigBagPrice: 65,
      inwardDate: '2026-01-01',
      deliveryDate: '2026-02-20',
      rentMonths: 2,
    });
    // (1 * 45 + 1 * 65) * 2 = 220
    expect(rent).toBe(220);
  });

  it('GRN 0005: transitions to Jan + Feb + Mar-Dec net Seasonal rent with 1x Hamali (₹450)', () => {
    const rent = computeOutwardRentCharge({
      rentType: 'Monthly',
      bagCategory: 'Small & Big',
      smallBags: 1,
      bigBags: 1,
      smallBagPrice: seasonalRates.small,
      bigBagPrice: seasonalRates.big,
      monthlySmallBagPrice: monthlyRates.small,
      monthlyBigBagPrice: monthlyRates.big,
      inwardDate,
      deliveryDate,
      rentMonths: 11,
      hamaliRate: 25,
      hasSeasonalRates: true,
    });
    // Jan 2026 (1st eligible): 45 + 65 = 110
    // Feb 2026 (net): 20 + 40 = 60
    // Season 2026 (net): 100 + 180 = 280
    // Total = 110 + 60 + 280 = 450
    expect(rent).toBe(450);
  });

  it('GRN 0005 breakdown rows: formats individual Jan 2026, Feb 2026, and (2026) Mar - Dec rows', () => {
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate,
      deliveryDate,
      smallBags: 1,
      bigBags: 1,
      seasonalRates,
      monthlyRates,
      hamaliRate: 25,
    });
    expect(breakdown.storageRent).toBe(450);
    expect(breakdown.hamaliAmount).toBe(0);
    expect(breakdown.totalAmount).toBe(450);

    const rows = formatSeasonalBreakdownRows({
      periods: breakdown.periods,
      isHybrid: false,
      totalWithdrawing: 2,
      hamaliRate: 25,
    });

    expect(rows).toHaveLength(3);
    expect(rows[0].title).toBe('Jan 2026');
    expect(rows[0].amount).toBe(110);

    expect(rows[1].title).toBe('Feb 2026');
    expect(rows[1].amount).toBe(60);

    expect(rows[2].title).toBe('(2026) Mar - Dec');
    expect(rows[2].amount).toBe(280);
  });

  it('GRN 0005 Hybrid: transitions Jan inward delivery to Jan-Feb + Mar-Dec Seasonal', () => {
    const rent = computeOutwardRentCharge({
      rentType: 'Monthly',
      bagCategory: 'Hybrid',
      quantity: 5,
      seasonalBagPrice: 100,
      monthlyBagPrice: 45,
      inwardDate,
      deliveryDate,
      rentMonths: 11,
      hasSeasonalRates: true,
    });
    // Jan-Feb = 5 * 45 * 2 = 450
    // Mar-Dec = 5 * 100 = 500
    // Total = 950 (NOT 5 * 45 * 11 = 2,475)
    expect(rent).toBe(950);
  });

  it('preserves agreed GRN Monthly rates over lower controller Monthly rates during Monthly -> Seasonal transition', () => {
    const agreedMonthlySmall = 55;
    const agreedMonthlyBig = 75;
    const rent = computeOutwardRentCharge({
      rentType: 'Monthly',
      bagCategory: 'Small & Big',
      smallBags: 2,
      bigBags: 2,
      smallBagPrice: seasonalRates.small,
      bigBagPrice: seasonalRates.big,
      monthlySmallBagPrice: agreedMonthlySmall,
      monthlyBigBagPrice: agreedMonthlyBig,
      inwardDate,
      deliveryDate,
      hamaliRate: 25,
      hasSeasonalRates: true,
    });
    // Jan (agreed inclusive): 2*55 + 2*75 = 260
    // Feb (net): 2*(55-25) + 2*(75-25) = 160
    // Mar-Dec (net): 2*(125-25) + 2*(205-25) = 560
    expect(rent).toBe(980);
  });
});
