import { describe, expect, it } from 'vitest';
import type { CommodityRate } from '@cold-storage/contracts';
import {
  buildRatePayloads,
  EMPTY_RATES_FORM,
  formatCommodityRateValue,
  formatRateChangeSummary,
  getActiveEffectiveYmd,
  getCommodityRateValue,
  getLatestRateUpdatedAt,
  getRateMatrixRows,
  hasRatesChanged,
  hydrateRatesDraft,
  hydrateRatesForm,
  parseRateInput,
  sanitizeRateDraftInput,
  toRatesFormState,
  validateEffectiveFromYmd,
  validateRatesForm,
} from '../commodityRates.helper';

describe('commodityRates.helper', () => {
  it('parses numeric rate input and rejects non-numeric text', () => {
    expect(parseRateInput('12')).toBe(12);
    expect(parseRateInput('12.50')).toBe(12.5);
    expect(parseRateInput('')).toBe('');
    expect(parseRateInput('  ')).toBe('');
    expect(parseRateInput('abc')).toBe('');
    expect(parseRateInput('.')).toBe('');
  });

  it('accepts a fully populated seasonal/monthly form', () => {
    const errors = validateRatesForm({
      seasonalSmall: 12,
      seasonalBig: 18,
      monthlySmall: 10,
      monthlyBig: 15,
    });
    expect(errors).toEqual({});
  });

  it('rejects non-positive and excessive rates per field', () => {
    const errors = validateRatesForm({ ...EMPTY_RATES_FORM, seasonalSmall: 0, monthlyBig: 100001 });
    expect(errors.seasonalSmall).toContain('greater than zero');
    expect(errors.seasonalBig).toContain('greater than zero');
    expect(errors.monthlySmall).toContain('greater than zero');
    expect(errors.monthlyBig).toContain('cannot exceed');
  });

  it('hydrates the form from stored rows and reports unconfigured commodities', () => {
    expect(hydrateRatesForm([])).toBeNull();
    expect(
      hydrateRatesForm([
        { rentType: 'Seasonal', smallRate: 12, bigRate: 18 },
        { rentType: 'Monthly', smallRate: 10, bigRate: 15 },
      ]),
    ).toEqual({ seasonalSmall: 12, seasonalBig: 18, monthlySmall: 10, monthlyBig: 15 });
    expect(hydrateRatesForm([{ rentType: 'Monthly', smallRate: 10, bigRate: 15 }])).toEqual({
      ...EMPTY_RATES_FORM,
      monthlySmall: 10,
      monthlyBig: 15,
    });
  });

  it('enforces hamaliRate on both seasonal and monthly rates', () => {
    const errors = validateRatesForm(
      {
        seasonalSmall: 10,
        seasonalBig: 15,
        monthlySmall: 10,
        monthlyBig: 15,
      },
      20,
    );
    expect(errors.seasonalSmall).toContain('must exceed the Hamali rate');
    expect(errors.seasonalBig).toContain('must exceed the Hamali rate');
    expect(errors.monthlySmall).toContain('must exceed the Hamali rate');
    expect(errors.monthlyBig).toContain('must exceed the Hamali rate');
  });

  it('builds synchronized seasonal and monthly upsert payloads with optional effectiveFrom', () => {
    expect(
      buildRatePayloads({ seasonalSmall: 12, seasonalBig: 18, monthlySmall: 10, monthlyBig: 15 }),
    ).toEqual([
      { rentType: 'Seasonal', smallRate: 12, bigRate: 18 },
      { rentType: 'Monthly', smallRate: 10, bigRate: 15 },
    ]);
    expect(
      buildRatePayloads({ seasonalSmall: 12, seasonalBig: 18, monthlySmall: 10, monthlyBig: 15 }, '2022-01-01'),
    ).toEqual([
      { rentType: 'Seasonal', smallRate: 12, bigRate: 18, effectiveFrom: new Date('2022-01-01T00:00:00+05:30') },
      { rentType: 'Monthly', smallRate: 10, bigRate: 15, effectiveFrom: new Date('2022-01-01T00:00:00+05:30') },
    ]);
  });

  it('preserves trailing decimal point and fractional zeros mid-typing', () => {
    expect(sanitizeRateDraftInput('10.', '10')).toBe('10.');
    expect(sanitizeRateDraftInput('10.0', '10.')).toBe('10.0');
    expect(sanitizeRateDraftInput('10.05', '10.0')).toBe('10.05');
    expect(sanitizeRateDraftInput('10..', '10.')).toBe('10.');
    expect(sanitizeRateDraftInput('10a', '10')).toBe('10');

    expect(
      toRatesFormState({
        seasonalSmall: '10.05',
        seasonalBig: '12.',
        monthlySmall: '8.5',
        monthlyBig: '',
      }),
    ).toEqual({
      seasonalSmall: 10.05,
      seasonalBig: 12,
      monthlySmall: 8.5,
      monthlyBig: '',
    });

    expect(hydrateRatesDraft([{ rentType: 'Seasonal', smallRate: 12.5, bigRate: 18 }])).toEqual({
      seasonalSmall: '12.5',
      seasonalBig: '18',
      monthlySmall: '',
      monthlyBig: '',
    });
  });

  it('builds matrix rows for 10-month and 3-month seasonal commodities', () => {
    const full = getRateMatrixRows({ seasonDuration: 'Seasonal' });
    expect(full[0].subtitle).toBe('March–December (₹/bag)');
    expect(full[0].smallId).toBe('rate-seasonal-small');
    expect(full[1].bigId).toBe('rate-monthly-big');

    const short = getRateMatrixRows({ seasonDuration: 'Seasonal_3M' });
    expect(short[0].subtitle).toBe('3 Months (₹/bag)');
  });

  it('looks up and formats commodity rate cells', () => {
    const ratesMap = {
      c1: [
        { rentType: 'Seasonal', smallRate: 120, bigRate: 150.5 },
        { rentType: 'Monthly', smallRate: 15, bigRate: 20 },
      ] as CommodityRate[],
    };
    expect(getCommodityRateValue(ratesMap, 'c1', 'seasonalSmall')).toBe(120);
    expect(getCommodityRateValue(ratesMap, 'c1', 'seasonalBig')).toBe(150.5);
    expect(getCommodityRateValue(ratesMap, 'missing', 'seasonalSmall')).toBe('');
    expect(formatCommodityRateValue(120)).toBe('₹120');
    expect(formatCommodityRateValue(150.5)).toBe('₹150.50');
  });

  it('detects unchanged rates (no-op), historical effectiveFrom changes, and validates date bounds', () => {
    const stored = [
      { rentType: 'Seasonal' as const, smallRate: 135, bigRate: 225, effectiveFrom: new Date('2025-03-01T00:00:00+05:30'), updatedAt: new Date('2026-06-01T10:00:00Z') },
      { rentType: 'Monthly' as const, smallRate: 40, bigRate: 60, effectiveFrom: new Date('2025-03-01T00:00:00+05:30'), updatedAt: new Date('2026-06-02T12:00:00Z') },
    ];
    expect(getActiveEffectiveYmd(stored)).toBe('2025-03-01');
    expect(hasRatesChanged(stored, { seasonalSmall: 135, seasonalBig: 225, monthlySmall: 40, monthlyBig: 60 })).toBe(false);
    expect(hasRatesChanged(stored, { seasonalSmall: 135, seasonalBig: 225, monthlySmall: 40, monthlyBig: 60 }, '2022-01-01', true)).toBe(true);
    expect(hasRatesChanged(stored, { seasonalSmall: 140, seasonalBig: 225, monthlySmall: 40, monthlyBig: 60 })).toBe(true);
    expect(formatRateChangeSummary(stored, { seasonalSmall: 140, seasonalBig: 225, monthlySmall: 45, monthlyBig: 60 }, '2022-01-01')).toEqual([
      'Effective From: 2022-01-01 (historical version; current rates preserved)',
      'Seasonal Small: ₹135 → ₹140',
      'Monthly Small: ₹40 → ₹45',
    ]);
    expect(getLatestRateUpdatedAt(stored)).toBe('2026-06-02T12:00:00.000Z');
    expect(getLatestRateUpdatedAt([])).toBeUndefined();
    const now = new Date('2026-12-28T10:00:00Z');
    expect(validateEffectiveFromYmd('2021-12-31', now)).toContain('2022-01-01');
    expect(validateEffectiveFromYmd('2026-12-29', now)).toContain('future');
    expect(validateEffectiveFromYmd('2022-01-01', now)).toBeNull();
  });
});
