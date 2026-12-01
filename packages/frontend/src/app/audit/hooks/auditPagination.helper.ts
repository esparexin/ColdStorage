/**
 * Pure helper for audit log display pagination when client-side text search is active.
 */

export function resolveAuditDisplayPagination(
  searchTerm: string,
  filteredCount: number,
  serverTotal: number,
  serverPages: number,
  pageSize: number = 50,
): { totalLogs: number; totalPages: number } {
  if (searchTerm.trim() !== '') {
    return {
      totalLogs: filteredCount,
      totalPages: Math.max(1, Math.ceil(filteredCount / pageSize)),
    };
  }
  return {
    totalLogs: serverTotal,
    totalPages: serverPages,
  };
}
