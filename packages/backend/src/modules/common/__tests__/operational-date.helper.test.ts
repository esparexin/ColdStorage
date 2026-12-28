import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CLOCK_SKEW_TOLERANCE_MS,
  MAX_BACKDATE_DAYS,
  MAX_HISTORICAL_TESTING_DAYS,
  isHistoricalTestingAllowed,
  validateOperationalDate,
} from '../operational-date.helper.js';

describe('validateOperationalDate - Permanent Historical Date Support from 2022-01-01', () => {
  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  const referenceNow = new Date('2026-10-11T12:00:00.000Z');

  beforeEach(() => {
    delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
  });

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    } else {
      delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    }
  });

  it('accepts current date and historical dates from 2022-01-01 onward without env overrides', () => {
    expect(validateOperationalDate(referenceNow, { label: 'Inward', now: referenceNow }).toISOString()).toBe(referenceNow.toISOString());

    for (const ymd of ['2022-01-01', '2023-05-15', '2024-08-12', '2025-02-10']) {
      const dt = new Date(`${ymd}T00:00:00.000Z`);
      expect(validateOperationalDate(dt, { label: 'Inward', now: referenceNow }).toISOString()).toBe(dt.toISOString());
    }
    expect(MAX_BACKDATE_DAYS).toBe(30);
    expect(MAX_HISTORICAL_TESTING_DAYS).toBeGreaterThan(0);
    expect(isHistoricalTestingAllowed()).toBe(true);
  });

  it('rejects dates before 2022-01-01 in Asia/Kolkata timezone', () => {
    expect(() =>
      validateOperationalDate(new Date('2021-12-31T18:29:59.000Z'), { label: 'Inward', now: referenceNow }),
    ).toThrow('Inward date cannot be earlier than 2022-01-01');

    // 2021-12-31T18:30:00Z is 2022-01-01T00:00:00+05:30 (Asia/Kolkata), so it is accepted
    const istFloor = new Date('2021-12-31T18:30:00.000Z');
    expect(validateOperationalDate(istFloor, { label: 'Inward', now: referenceNow }).toISOString()).toBe(istFloor.toISOString());
  });

  it('rejects invalid dates and future dates beyond 5-minute clock skew', () => {
    expect(() => validateOperationalDate('not-a-date', { label: 'Delivery', now: referenceNow })).toThrow('Delivery date is not a valid date');

    const tolerant = new Date(referenceNow.getTime() + 2 * 60 * 1000);
    expect(validateOperationalDate(tolerant, { label: 'Delivery', now: referenceNow }).toISOString()).toBe(tolerant.toISOString());

    const futureDate = new Date(referenceNow.getTime() + CLOCK_SKEW_TOLERANCE_MS + 1000);
    expect(() => validateOperationalDate(futureDate, { label: 'Delivery', now: referenceNow })).toThrow('Delivery date cannot be in the future');
  });
});
