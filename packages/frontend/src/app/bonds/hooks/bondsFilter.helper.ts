import type { Grn, GrnStatus } from '@cold-storage/contracts';

export type BondStatusFilter = '' | GrnStatus | 'LOAN_ACTIVE' | 'LOAN_CLEARED';

export const BOND_STATUS_OPTIONS: Array<{ value: BondStatusFilter; label: string }> = [
  { value: '', label: 'All Bonds' },
  { value: 'LOAN_ACTIVE', label: 'Loan Active (Hold)' },
  { value: 'LOAN_CLEARED', label: 'Loan Cleared' },
  { value: 'OPEN', label: 'GRN Open' },
  { value: 'CLOSED', label: 'GRN Closed' },
];

/**
 * Filters bonded GRNs by loan/GRN status and case-insensitive search across
 * GRN number, customer name, lien bank name, and loan reference number.
 */
export function filterBondGrns(
  grns: Grn[],
  searchTerm: string,
  statusFilter: BondStatusFilter,
): Grn[] {
  const term = searchTerm.trim().toLowerCase();
  return grns.filter((g) => {
    if (statusFilter === 'LOAN_ACTIVE' && g.loanStatus !== 'TAKEN') return false;
    if (statusFilter === 'LOAN_CLEARED' && g.loanStatus !== 'CLEARED') return false;
    if (statusFilter === 'OPEN' && g.status !== 'OPEN') return false;
    if (statusFilter === 'CLOSED' && g.status !== 'CLOSED') return false;
    if (!term) return true;
    // grnNumber is the sole business key, so it leads the search. Bond # is
    // reference-only and deliberately excluded as a search key.
    return (
      g.grnNumber.toLowerCase().includes(term) ||
      g.customerName.toLowerCase().includes(term) ||
      (Boolean(g.loanBankName) && g.loanBankName!.toLowerCase().includes(term)) ||
      (Boolean(g.loanReferenceNumber) && g.loanReferenceNumber!.toLowerCase().includes(term))
    );
  });
}
