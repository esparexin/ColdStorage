import {
  formatDisplayBagType, resolveGrnStockMovement, type Grn, type GrnMergeInInfo, type GrnStatus,
} from '@cold-storage/contracts';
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

export type MergeInInfo = GrnMergeInInfo;

export type MovementTypeResult =
  | { kind: 'merge-out'; label: 'MergeOut' }
  | { kind: 'merge-in'; label: string }
  | { kind: 'outward'; label: 'Outward' }
  | { kind: 'repack'; label: 'Repack' }
  | { kind: 'transfer'; label: 'Transfer' }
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

function getStockMeta(row: Grn, mergeInMap?: Map<string, MergeInInfo>): MergeInInfo | undefined {
  return (row.id ? mergeInMap?.get(row.id) : undefined) || mergeInMap?.get(row.grnNumber);
}

export function resolveMovementType(
  row: Grn,
  mergeInMap?: Map<string, MergeInInfo>,
): MovementTypeResult {
  const { kind, label } = resolveGrnStockMovement(row, getStockMeta(row, mergeInMap));
  return { kind, label } as MovementTypeResult;
}

export function resolveMovementDate(
  row: Grn,
  mergeInMap?: Map<string, MergeInInfo>,
): string | Date | null {
  return resolveGrnStockMovement(row, getStockMeta(row, mergeInMap)).date;
}
