/**
 * Canonical Challan / Bill Kind Classifier (SSOT).
 *
 * All 5 bill-generating workflows persist into `DeliveryChallan` distinguished
 * by `id` prefix. Checking `del-rpk-old-` before `del-rpk-` prevents Old-Bags
 * Storage Rent Bills from being misclassified as Repacking Labor bills.
 */

export type ChallanBillKind =
  | 'OUTWARD'
  | 'REPACK_LABOR'
  | 'REPACK_OLD_BAGS'
  | 'SORTING'
  | 'MERGE'
  | 'TRANSFER';

export const CHALLAN_ID_PREFIXES = {
  repackOldBags: 'del-rpk-old-',
  repackLabor: 'del-rpk-',
  sorting: 'del-srt-',
  merge: 'del-mrg-',
  transfer: 'del-trf-',
} as const;

export const CHALLAN_ID_REGEX_PATTERNS = {
  repackFamily: '^del-rpk-',
  repackLabor: '^del-rpk-(?!old-)',
  repackOldBags: '^del-rpk-old-',
  sorting: '^del-srt-',
  merge: '^del-mrg-',
  transfer: '^del-trf-',
} as const;

export function classifyChallanBillKind(deliveryId?: string | null): ChallanBillKind {
  if (!deliveryId) return 'OUTWARD';
  if (deliveryId.startsWith(CHALLAN_ID_PREFIXES.repackOldBags)) return 'REPACK_OLD_BAGS';
  if (deliveryId.startsWith(CHALLAN_ID_PREFIXES.repackLabor)) return 'REPACK_LABOR';
  if (deliveryId.startsWith(CHALLAN_ID_PREFIXES.sorting)) return 'SORTING';
  if (deliveryId.startsWith(CHALLAN_ID_PREFIXES.merge)) return 'MERGE';
  if (deliveryId.startsWith(CHALLAN_ID_PREFIXES.transfer)) return 'TRANSFER';
  return 'OUTWARD';
}

export function isOldBagsBillId(deliveryId?: string | null): boolean {
  return classifyChallanBillKind(deliveryId) === 'REPACK_OLD_BAGS';
}

export function isRepackLaborBillId(deliveryId?: string | null): boolean {
  return classifyChallanBillKind(deliveryId) === 'REPACK_LABOR';
}

export function isRepackFamilyBillId(deliveryId?: string | null): boolean {
  const kind = classifyChallanBillKind(deliveryId);
  return kind === 'REPACK_LABOR' || kind === 'REPACK_OLD_BAGS';
}

export function isSortingBillId(deliveryId?: string | null): boolean {
  return classifyChallanBillKind(deliveryId) === 'SORTING';
}

export function isMergeBillId(deliveryId?: string | null): boolean {
  return classifyChallanBillKind(deliveryId) === 'MERGE';
}

export function isTransferBillId(deliveryId?: string | null): boolean {
  return classifyChallanBillKind(deliveryId) === 'TRANSFER';
}

export function isOutwardDeliveryBillId(deliveryId?: string | null): boolean {
  return classifyChallanBillKind(deliveryId) === 'OUTWARD';
}

export function isMovementSettlementBillId(deliveryId?: string | null): boolean {
  return classifyChallanBillKind(deliveryId) !== 'OUTWARD';
}

/** These bills are additional to the GRN's original stored obligation. */
export function isSeparateRentBill(bill: { id: string; billScope?: string | null }): boolean {
  return bill.billScope === 'PRIOR_STOCK' || isRepackLaborBillId(bill.id);
}

/** Resolves ChallanBillKind with intentional remarks fallback for legacy `del-` settlement rows. */
export function resolveChallanKindWithRemarks(delivery: {
  id?: string | null;
  remarks?: string | null;
}): ChallanBillKind {
  const byId = classifyChallanBillKind(delivery.id);
  if (byId !== 'OUTWARD') return byId;
  const remarks = delivery.remarks;
  if (remarks?.startsWith('Repacking') || remarks?.includes('Repack Settlement')) return 'REPACK_LABOR';
  if (remarks?.includes('Old-Bags')) return 'REPACK_OLD_BAGS';
  if (remarks?.includes('Sorting & Repack') || remarks?.includes('Sorting Settlement')) return 'SORTING';
  if (remarks?.includes('Merge Settlement')) return 'MERGE';
  if (remarks?.includes('Transfer Settlement')) return 'TRANSFER';
  return 'OUTWARD';
}

export function formatChallanBillTitle(delivery: {
  id?: string | null;
  challanNumber?: string | null;
  gpNumber?: string | null;
  remarks?: string | null;
}): string {
  const kind = resolveChallanKindWithRemarks(delivery);
  const num = delivery.challanNumber ?? '';
  if (kind === 'REPACK_LABOR') {
    const isLegacy = Boolean(delivery.remarks?.includes('Repack Settlement'));
    return `${isLegacy ? 'Repack Settlement' : 'Repacking ·'} ${num}`.replace('· ', '· ');
  }
  if (kind === 'REPACK_OLD_BAGS') return `Old-Bags Bill · ${num}`;
  if (kind === 'SORTING') {
    return delivery.remarks?.includes('Sorting & Repack')
      ? `Repack Settlement ${num}`
      : `Sorting Settlement · ${num}`;
  }
  if (kind === 'TRANSFER') return `Transfer Settlement ${num}`;
  if (kind === 'MERGE') return `Merge Settlement ${num}`;
  return `Gate Pass ${num}${delivery.gpNumber ? ` (${delivery.gpNumber})` : ''}`;
}

export function formatChallanTransactionReason(delivery: {
  id?: string | null;
  remarks?: string | null;
}): string {
  const kind = resolveChallanKindWithRemarks(delivery);
  if (kind === 'REPACK_OLD_BAGS') return 'Old-Bags Storage Settlement';
  if (kind === 'REPACK_LABOR') return 'Repacking Labor Charge';
  if (kind === 'SORTING') return 'Sorting Settlement';
  if (kind === 'MERGE') return 'Consignment Merge Settlement';
  if (kind === 'TRANSFER') return 'Ownership Transfer Settlement';
  return 'Physical Outward Delivery';
}

const CHALLAN_ROW_PREFIX: Record<Exclude<ChallanBillKind, 'OUTWARD'>, string> = {
  REPACK_OLD_BAGS: 'Old-Bags Bill',
  REPACK_LABOR: 'Repacking',
  SORTING: 'Sorting Settlement',
  MERGE: 'Merge Settlement',
  TRANSFER: 'Transfer Settlement',
};

export function formatChallanRowLabel(row: {
  deliveryId?: string | null;
  challanNumber?: string | null;
  gpNumber?: string | null;
}): string {
  const kind = classifyChallanBillKind(row.deliveryId);
  if (kind === 'OUTWARD') return `OutWard - ${row.challanNumber}${row.gpNumber ? ` (${row.gpNumber})` : ''}`;
  return `${CHALLAN_ROW_PREFIX[kind]} - ${row.challanNumber}`;
}
