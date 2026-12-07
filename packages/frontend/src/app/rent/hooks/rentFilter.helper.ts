import { isMovementSettlementBillId, type RentSummaryDto, type RentType } from '@cold-storage/contracts';

export type RentStatusFilter =
  | ''
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'SETTLED'
  | 'PENDING_DUES'
  | 'NO_DUES'
  | 'MERGED'
  | 'CLOSED_WITH_DUES';
export type RentTypeFilter = '' | RentType;

export interface RentFilterOptions {
  searchTerm: string;
  statusFilter: RentStatusFilter;
  typeFilter: RentTypeFilter;
}

export type RentAccountCategory = 'UNPAID' | 'PARTIALLY_PAID' | 'SETTLED' | 'NO_DUES';

export type RentStatusCategoryLike = Pick<RentSummaryDto, 'totalPaid' | 'remainingBalance' | 'paymentStatus'> & {
  rentAmount?: number | null;
  totalDue?: number | null;
  rentState?: string | null;
  deliveryId?: string | null;
  deliveryBills?: Array<{ deliveryId?: string }>;
};

export function hasSettlementChallan(
  item: Pick<RentStatusCategoryLike, 'deliveryId' | 'deliveryBills'>,
): boolean {
  return Boolean(
    (item.deliveryId && isMovementSettlementBillId(item.deliveryId)) ||
      item.deliveryBills?.some((b) => isMovementSettlementBillId(b.deliveryId)),
  );
}

/**
 * Determines the mutually exclusive rent status category for an account.
 * - 'NO_DUES': Unbilled / zero-dues account (totalPaid === 0 with 0 rent or 0 due and no settlement challan).
 * - 'SETTLED': Settled account (payments made with remainingBalance === 0, or ₹0 settlement bill).
 * - 'PARTIALLY_PAID': Payments have been made (totalPaid > 0) with an outstanding balance (remainingBalance > 0).
 * - 'UNPAID': No payment collected (totalPaid === 0) with an outstanding balance.
 */
export function getRentStatusCategory(acc: RentStatusCategoryLike): RentAccountCategory {
  const isSettledOrZero = acc.remainingBalance === 0 || acc.paymentStatus === 'Settled';
  const isNoDues =
    acc.totalPaid === 0 &&
    !hasSettlementChallan(acc) &&
    isSettledOrZero &&
    ((acc.rentAmount ?? 0) === 0 || (acc.totalDue ?? 0) === 0 || acc.rentState === 'UNBILLED');

  if (isNoDues) {
    return 'NO_DUES';
  }
  if (isSettledOrZero) {
    return 'SETTLED';
  }
  if (acc.totalPaid > 0 && acc.remainingBalance > 0) {
    return 'PARTIALLY_PAID';
  }
  return 'UNPAID';
}

/**
 * Returns true if the account has an active bill generated, pending dues, or a payment record.
 * Unbilled active stock lots awaiting outward dispatch return false.
 */
export function isBilledRentAccount(acc: RentStatusCategoryLike): boolean {
  return getRentStatusCategory(acc) !== 'NO_DUES';
}

export function isMergedRentAccount(
  acc: Pick<RentSummaryDto, 'mergedIntoGrnNumber' | 'mergedIntoGrnId' | 'remarks'> & {
    mergedConsignment?: { isMergedTarget?: boolean } | null;
  },
): boolean {
  return Boolean(
    acc.mergedIntoGrnNumber ||
      acc.mergedIntoGrnId ||
      acc.mergedConsignment?.isMergedTarget ||
      (acc.remarks && acc.remarks.includes('[MERGE')),
  );
}

export function isClosedWithDuesRentAccount(
  acc: Pick<RentSummaryDto, 'remainingBags' | 'remainingBalance' | 'mergedIntoGrnNumber' | 'mergedIntoGrnId'>,
): boolean {
  const hasRemainingBalance = (acc.remainingBalance ?? 0) > 0;
  const isZeroStock = (acc.remainingBags ?? 0) === 0;
  const isMergedSource = Boolean(acc.mergedIntoGrnNumber || acc.mergedIntoGrnId);
  return hasRemainingBalance && (isZeroStock || isMergedSource);
}

/**
 * Pure filter helper for rent accounts ledger.
 * Matches search terms across GRN #, Customer, Commodity, Chamber, and Receipt numbers.
 * Supports mutually exclusive status filtering (Unpaid, Partially Paid, Settled) and Rent Structure types.
 */
export function filterRentAccounts(
  accounts: RentSummaryDto[],
  options: RentFilterOptions,
): RentSummaryDto[] {
  const term = options.searchTerm.trim().toLowerCase();
  const { statusFilter, typeFilter } = options;

  return accounts.filter((acc) => {
    if (term) {
      const matchGrn = acc.grnNumber.toLowerCase().includes(term);
      const matchCustomer = acc.customerName.toLowerCase().includes(term);
      const matchCommodity = acc.commodityName.toLowerCase().includes(term);
      const matchChamber = acc.chamber.toLowerCase().includes(term);
      const matchReceipt = acc.payments.some((p) =>
        p.receiptNumber.toLowerCase().includes(term),
      );

      if (!matchGrn && !matchCustomer && !matchCommodity && !matchChamber && !matchReceipt) {
        return false;
      }
    }

    if (typeFilter && acc.rentType !== typeFilter) {
      return false;
    }

    if (statusFilter) {
      if (statusFilter === 'MERGED') {
        if (!isMergedRentAccount(acc)) return false;
      } else if (statusFilter === 'CLOSED_WITH_DUES') {
        if (!isClosedWithDuesRentAccount(acc)) return false;
      } else if (
        statusFilter === 'UNPAID' ||
        statusFilter === 'PARTIALLY_PAID' ||
        statusFilter === 'SETTLED' ||
        statusFilter === 'NO_DUES'
      ) {
        if (getRentStatusCategory(acc) !== statusFilter) return false;
      } else if (statusFilter === 'PENDING_DUES') {
        const hasDues = acc.paymentStatus === 'Not Settled' || acc.remainingBalance > 0;
        if (!hasDues) return false;
      }
    }

    return true;
  });
}

export interface RentTabCounts {
  all: number;
  unpaid: number;
  partiallyPaid: number;
  settled: number;
}

/**
 * Computes summary tab counts for the rent ledger status tabs.
 */
export function computeRentTabCounts(
  rows: ReadonlyArray<Pick<RentSummaryDto, 'remainingBalance' | 'totalPaid'> & { deliveryId?: string | null; deliveryBills?: Array<{ deliveryId?: string }> }>,
): RentTabCounts {
  let unpaid = 0;
  let partiallyPaid = 0;
  let settled = 0;

  for (const r of rows) {
    if (r.remainingBalance === 0 && (r.totalPaid > 0 || hasSettlementChallan(r))) settled++;
    else if (r.remainingBalance > 0 && r.totalPaid > 0) partiallyPaid++;
    else if (r.totalPaid === 0 && r.remainingBalance > 0) unpaid++;
  }

  return {
    all: rows.length,
    unpaid,
    partiallyPaid,
    settled,
  };
}
