import { describe, expect, it } from 'vitest';
import { buildGrnStockMetaMap, grnQuerySchema, resolveGrnStockMovement } from '../grn-acknowledgement.js';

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
    expect(grnQuerySchema.parse({ includeCounts: 'false', grnNumber: '0042' })).toMatchObject({
      includeCounts: false,
      grnNumber: '0042',
    });
    expect(() => grnQuerySchema.parse({ sortBy: 'invalidField' })).toThrow();
    expect(() => grnQuerySchema.parse({ sortDir: 'sideways' })).toThrow();
  });
});

describe('buildGrnStockMetaMap & resolveGrnStockMovement SSOT', () => {
  it('resolves MergeOut, MERGE IN, Outward, Repack, Transfer, and untouched Inward with real movement dates', () => {
    const meta = buildGrnStockMetaMap({
      pageIds: ['g-out', 'g-mrg-src', 'g-mrg-tgt', 'g-rpk', 'g-trf'],
      sources: [],
      outwardRows: [{ _id: 'g-out', lastDate: '2026-04-02T00:00:00.000Z', lastCreated: '2026-04-02T10:00:00.000Z' }],
      movRows: [
        { movementType: 'MERGE', movementDate: '2026-04-06T00:00:00.000Z', targetGrnId: 'g-mrg-tgt', sourceGrnIds: ['g-mrg-src'], sourceGrnNumbers: ['0003'] },
        { movementType: 'REPACK', movementDate: '2026-04-07T00:00:00.000Z', targetGrnId: 'g-rpk', grnId: 'g-rpk' },
        { movementType: 'TRANSFER_OWNERSHIP', movementDate: '2026-04-08T00:00:00.000Z', grnId: 'g-trf' },
      ],
    });
    expect(resolveGrnStockMovement({ status: 'OPEN', netDeliveredBags: 2, updatedAt: '2026-12-05T00:00:00.000Z' }, meta['g-out'])).toEqual({
      kind: 'outward', label: 'Outward', date: '2026-04-02T00:00:00.000Z',
    });
    expect(resolveGrnStockMovement({ status: 'CLOSED', mergedIntoGrnId: 'g-mrg-tgt', mergedIntoGrnNumber: '0004' }, meta['g-mrg-src'])).toEqual({
      kind: 'merge-out', label: 'MergeOut', date: '2026-04-06T00:00:00.000Z',
    });
    expect(resolveGrnStockMovement({ status: 'OPEN' }, meta['g-mrg-tgt'])).toEqual({
      kind: 'merge-in', label: 'MERGE IN: 0003', date: '2026-04-06T00:00:00.000Z',
    });
    expect(resolveGrnStockMovement({ status: 'OPEN' }, meta['g-rpk'])).toEqual({
      kind: 'repack', label: 'Repack', date: '2026-04-07T00:00:00.000Z',
    });
    expect(resolveGrnStockMovement({ status: 'OPEN' }, meta['g-trf'])).toEqual({
      kind: 'transfer', label: 'Transfer', date: '2026-04-08T00:00:00.000Z',
    });
    expect(resolveGrnStockMovement({ status: 'OPEN', netDeliveredBags: 0 })).toEqual({
      kind: 'none', label: '', date: null,
    });
  });
});
