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
