import { formatDisplayBagType, type Grn, type GrnStatus } from '@cold-storage/contracts';
import { getGrnRowActionState } from '../../grns/components/grnRowActions.helper';

export function resolveGrnStockStatus(row: { status: GrnStatus; bags: number; closingBags?: number | null }): GrnStatus {
  if (row.status === 'CLOSED') return 'CLOSED';
  return (row.closingBags ?? row.bags) <= 0 ? 'CLOSED' : 'OPEN';
}

export function canShowGrnStockMerge(row: Grn, canMerge?: boolean): boolean {
  if (!canMerge) return false;
  const { isClosed, hasRemainingStock, isLoanHold } = getGrnRowActionState(row, null);
  return !isClosed && hasRemainingStock && !isLoanHold;
}

export interface MergeInInfo {
  sourceNumbers: string[];
  date: string | Date | null;
}

export type MovementTypeResult =
  | { kind: 'merge'; label: 'Merge' }
  | { kind: 'merge-in'; label: string }
  | { kind: 'outward'; label: 'Outward' }
  | { kind: 'none'; label: '' };

export function formatReceivedSubtext(row: Grn): string | null {
  const dType = formatDisplayBagType(row);
  if (dType === 'Hybrid') return 'Hybrid';
  if (
    row.isCompositionVerified &&
    row.smallBags != null &&
    row.bigBags != null &&
    (row.smallBags > 0 || row.bigBags > 0)
  ) {
    return `S: ${row.smallBags.toLocaleString('en-IN')} • B: ${row.bigBags.toLocaleString('en-IN')}`;
  }
  return null;
}

export function resolveMovementType(
  row: Grn,
  mergeInMap?: Map<string, MergeInInfo>,
): MovementTypeResult {
  if (row.status === 'CLOSED') {
    const isMerged = Boolean(row.mergedIntoGrnId || row.mergedIntoGrnNumber);
    return isMerged
      ? { kind: 'merge', label: 'Merge' }
      : { kind: 'outward', label: 'Outward' };
  }

  const mergeIn = mergeInMap?.get(row.grnNumber) || (row.id ? mergeInMap?.get(row.id) : undefined);
  if (mergeIn && mergeIn.sourceNumbers.length > 0) {
    return {
      kind: 'merge-in',
      label: `MERGE IN: ${mergeIn.sourceNumbers.join(', ')}`,
    };
  }

  if ((row.netDeliveredBags ?? 0) > 0) {
    return { kind: 'outward', label: 'Outward' };
  }

  return { kind: 'none', label: '' };
}

export function resolveMovementDate(
  row: Grn,
  mergeInMap?: Map<string, MergeInInfo>,
): string | Date | null {
  if (row.status === 'CLOSED') {
    const isMerged = Boolean(row.mergedIntoGrnId || row.mergedIntoGrnNumber);
    const match = isMerged && row.remarks ? row.remarks.match(/on\s+(\d{4}-\d{2}-\d{2})/) : null;
    return match?.[1] ?? row.updatedAt ?? null;
  }

  const mergeIn = mergeInMap?.get(row.grnNumber) || (row.id ? mergeInMap?.get(row.id) : undefined);
  if (mergeIn?.date) {
    return mergeIn.date;
  }

  if ((row.netDeliveredBags ?? 0) > 0) {
    return row.updatedAt ?? null;
  }

  return null;
}
