import { describe, expect, it } from 'vitest';
import { rentObligationInputSchema, resolveTotalRentObligation } from '../rent-obligation.js';

describe('resolveTotalRentObligation: ownership-transfer challans (PR B1)', () => {
  it('uses transferCharges as base+Hamali floor without double-counting inward Hamali', () => {
    expect(
      resolveTotalRentObligation({
        rentType: 'Seasonal',
        rentAmount: 5000,
        outwardRentCharges: 0,
        transferCharges: 5400,
        hamaliShare: 400,
        remainingBags: 100,
        totalBags: 100,
      }),
    ).toBe(5400);
  });

  it('preserves Monthly zero-inward transferCharges liability and validates schema', () => {
    const input = {
      rentType: 'Monthly' as const,
      rentAmount: 0,
      outwardRentCharges: 0,
      transferCharges: 3000,
      hamaliShare: 0,
    };
    expect(resolveTotalRentObligation(input)).toBe(3000);
    expect(rentObligationInputSchema.safeParse(input).success).toBe(true);
  });

  it('does not double-count extensionAmounts already included inside transferCharges', () => {
    expect(
      resolveTotalRentObligation({
        rentType: 'Seasonal',
        rentAmount: 410,
        outwardRentCharges: 440,
        transferCharges: 950,
        extensionAmounts: [180, 180],
        hamaliShare: 250,
        remainingBags: 6,
        totalBags: 10,
      }),
    ).toBe(950);
  });

  it('uses mergeCharges as settlement floor for same-season zero-rent del-mrg- Hamali collection', () => {
    const input = {
      rentType: 'Seasonal' as const,
      rentAmount: 0,
      outwardRentCharges: 0,
      mergeCharges: 500,
      hamaliShare: 500,
      remainingBags: 0,
      totalBags: 100,
    };
    expect(resolveTotalRentObligation(input)).toBe(500);
    expect(rentObligationInputSchema.safeParse(input).success).toBe(true);
  });

  it('does not double-count inward Hamali when del-mrg- bill already covers base + Hamali', () => {
    expect(
      resolveTotalRentObligation({
        rentType: 'Monthly',
        rentAmount: 300,
        outwardRentCharges: 0,
        mergeCharges: 550,
        hamaliShare: 250,
        remainingBags: 0,
        totalBags: 10,
      }),
    ).toBe(550);
  });
});
