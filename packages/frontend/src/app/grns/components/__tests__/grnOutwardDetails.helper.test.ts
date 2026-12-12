import { describe, expect, it } from 'vitest';
import { formatOutwardCompositionText, isGrnOutwardDelivery } from '../grnOutwardDetails.helper';

describe('formatOutwardCompositionText', () => {
  it('formats S/B lot with Small and Big bag breakdown', () => {
    const text = formatOutwardCompositionText({
      totalBags: 21,
      smallBags: 5,
      bigBags: 16,
      bagType: 'S/B',
    });

    expect(text).toBe('Small - 5, Big - 16');
  });

  it('formats Hybrid lot with explicit Hybrid label and total count', () => {
    const text = formatOutwardCompositionText({
      totalBags: 21,
      smallBags: 0,
      bigBags: 0,
      bagType: 'Hybrid',
    });

    expect(text).toBe('Hybrid - 21 bags');
  });

  it('formats hybrid category correctly when bagCategory is Hybrid', () => {
    const text = formatOutwardCompositionText({
      totalBags: 50,
      smallBags: 0,
      bigBags: 0,
      bagCategory: 'Hybrid',
      bagType: 'S/B',
    });

    expect(text).toBe('Hybrid - 50 bags');
  });
});

it('excludes settlement challans from stock release history including legacy records', () => {
  for (const id of ['del-trf-1', 'del-mrg-2', 'del-rpk-old-3', 'del-srt-4']) {
    expect(isGrnOutwardDelivery({ id, billScope: null })).toBe(false);
  }
  expect(isGrnOutwardDelivery({ id: 'legacy', remarks: 'Transfer Settlement' })).toBe(false);
  expect(isGrnOutwardDelivery({ id: 'new', billScope: 'PRIOR_STOCK' })).toBe(false);
  expect(isGrnOutwardDelivery({ id: 'del-1', billScope: 'OUTWARD' })).toBe(true);
  expect(isGrnOutwardDelivery({ id: 'del-2' })).toBe(true);
});
