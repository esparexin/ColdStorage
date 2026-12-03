import type { Grn } from '@cold-storage/contracts';

export interface GrnRowActionState {
  isClosed: boolean;
  editTitle: string;
  hasRemainingStock: boolean;
  isLoanHold: boolean;
  isPrintingGrn: boolean;
  isPrintingReceipt: boolean;
  sortLabel: string;
}

export function getGrnRowActionState(
  row: Grn,
  printingId: string | null,
): GrnRowActionState {
  const isClosed = row.status === 'CLOSED';
  const hasMovedHint = (row.netDeliveredBags ?? 0) > 0;
  return {
    isClosed,
    editTitle: hasMovedHint
      ? 'Stock has moved — core identity is locked; chamber, marks and logistics may be edited'
      : 'Edit GRN',
    hasRemainingStock: (row.closingBags ?? row.bags) > 0,
    isLoanHold: row.loanStatus === 'TAKEN',
    isPrintingGrn: printingId === `grn-${row.id}`,
    isPrintingReceipt: printingId === `receipt-${row.id}`,
    sortLabel: row.isSorted ? 'Repack / Rebag' : 'Sort & Repack',
  };
}
