import { describe, expect, it } from 'vitest';
import { deliveryQuerySchema } from '../delivery.js';

describe('deliveryQuerySchema server filtering params', () => {
  it('parses defaults when query is empty', () => {
    const parsed = deliveryQuerySchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.page).toBe(1);
      expect(parsed.data.limit).toBe(20);
    }
  });

  it('normalizes tab and rentStatus case and trims search', () => {
    const parsed = deliveryQuerySchema.safeParse({
      tab: ' due ',
      rentStatus: 'settled',
      search: ' CHL-001 ',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.tab).toBe('DUE');
      expect(parsed.data.rentStatus).toBe('SETTLED');
      expect(parsed.data.search).toBe('CHL-001');
    }
  });

  it('rejects unsupported tab or rentStatus values', () => {
    expect(deliveryQuerySchema.safeParse({ tab: 'UNKNOWN' }).success).toBe(false);
    expect(deliveryQuerySchema.safeParse({ rentStatus: 'PENDING' }).success).toBe(false);
  });
});
