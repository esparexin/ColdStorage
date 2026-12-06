import { describe, expect, it } from 'vitest';
import { grnQuerySchema } from '../grn-acknowledgement.js';

describe('grnQuerySchema centralized pagination, filters & sorting', () => {
  it('preserves backward-compatible defaults for existing GRN list callers', () => {
    const parsed = grnQuerySchema.parse({});
    expect(parsed).toEqual({ page: 1, limit: 20 });

    const withTabAndSearch = grnQuerySchema.parse({
      tab: 'active',
      search: '0042',
      page: '2',
      limit: '50',
    });
    expect(withTabAndSearch).toMatchObject({
      tab: 'ACTIVE',
      search: '0042',
      page: 2,
      limit: 50,
    });
  });

  it('coerces boolean flags and validates loanStatus, sortBy, and sortDir', () => {
    const parsed = grnQuerySchema.parse({
      isBondForLoan: 'true',
      includeStockMeta: 'true',
      loanStatus: 'TAKEN',
      status: 'OPEN',
      sortBy: 'closingBags',
      sortDir: 'asc',
      page: '1',
      limit: '20',
    });

    expect(parsed.isBondForLoan).toBe(true);
    expect(parsed.includeStockMeta).toBe(true);
    expect(parsed.loanStatus).toBe('TAKEN');
    expect(parsed.status).toBe('OPEN');
    expect(parsed.sortBy).toBe('closingBags');
    expect(parsed.sortDir).toBe('asc');

    expect(grnQuerySchema.parse({ isBondForLoan: 'false' }).isBondForLoan).toBe(false);
    expect(() => grnQuerySchema.parse({ sortBy: 'invalidField' })).toThrow();
    expect(() => grnQuerySchema.parse({ sortDir: 'sideways' })).toThrow();
  });
});
