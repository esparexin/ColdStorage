import { describe, expect, it } from 'vitest';
import { assertHamaliBelowSeasonal } from '../modules/commodities/commodity.service.js';

describe('PR19 assertHamaliBelowSeasonal guard', () => {
  it('rejects raising hamaliRate to or above active Seasonal small/big rates', () => {
    expect(() =>
      assertHamaliBelowSeasonal('Potato Jyoti', 20, { smallRate: 20, bigRate: 30 }),
    ).toThrow('strictly less than active Seasonal rates');

    expect(() =>
      assertHamaliBelowSeasonal('Potato Jyoti', 25, { smallRate: 30, bigRate: 25 }),
    ).toThrow('strictly less than active Seasonal rates');
  });

  it('permits hamaliRate strictly below both Seasonal rates or when disabled/unconfigured', () => {
    expect(() =>
      assertHamaliBelowSeasonal('Potato Jyoti', 15, { smallRate: 20, bigRate: 25 }),
    ).not.toThrow();
    expect(() => assertHamaliBelowSeasonal('Potato Jyoti', 0, { smallRate: 5, bigRate: 5 })).not.toThrow();
    expect(() => assertHamaliBelowSeasonal('Potato Jyoti', 20, null)).not.toThrow();
  });
});
