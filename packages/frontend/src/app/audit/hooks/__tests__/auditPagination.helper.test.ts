import { describe, expect, it } from 'vitest';
import { resolveAuditDisplayPagination } from '../auditPagination.helper';

describe('resolveAuditDisplayPagination', () => {
  it('uses server totals when searchTerm is empty or whitespace', () => {
    expect(resolveAuditDisplayPagination('', 50, 180, 4, 50)).toEqual({
      totalLogs: 180,
      totalPages: 4,
    });
    expect(resolveAuditDisplayPagination('   ', 50, 180, 4, 50)).toEqual({
      totalLogs: 180,
      totalPages: 4,
    });
  });

  it('uses filtered count when client searchTerm is active', () => {
    expect(resolveAuditDisplayPagination('admin', 7, 180, 4, 50)).toEqual({
      totalLogs: 7,
      totalPages: 1,
    });
    expect(resolveAuditDisplayPagination('login', 0, 180, 4, 50)).toEqual({
      totalLogs: 0,
      totalPages: 1,
    });
  });
});
