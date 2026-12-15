import { describe, expect, it } from 'vitest';
import { hybridRepackTerms, hybridReleaseAmount, resolveHybridPrice } from '../index.js';

describe('Hybrid release price', () => {
  it.each([undefined, null, 0, -1, 4, 5, 5.111, Number.NaN, Infinity])('rejects invalid repack price %s', price => {
    expect(() => hybridRepackTerms(price, 5)).toThrow();
  });

  it('isolates release prices from stock and does not reuse a missing price', () => {
    const lot = { bagType: 'S/B', bagPrice: 99 };
    expect([30, 35, 28].map(price => hybridReleaseAmount(20, resolveHybridPrice(lot, price).price!)))
      .toEqual([600, 700, 560]);
    expect(resolveHybridPrice(lot).price).toBeUndefined();
  });

  it('retains one price per repacked lot, including after a new physical repack', () => {
    const stock = { activeMovementId: 'first', bagType: 'Hybrid', ...hybridRepackTerms(40, 5) };
    expect(stock).toMatchObject({ smallBagPrice: null, bigBagPrice: null });
    expect([20, 30, 40].map(bags => hybridReleaseAmount(bags, resolveHybridPrice(stock, 999).price!)))
      .toEqual([800, 1200, 1600]);
    const next = { ...stock, activeMovementId: 'second', ...hybridRepackTerms(50, 8) };
    expect(resolveHybridPrice(next).price).toBe(50);
    expect(hybridReleaseAmount(10, next.bagPrice, 8)).toBe(420);
  });
});
