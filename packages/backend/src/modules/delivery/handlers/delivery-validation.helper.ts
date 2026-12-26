import type mongoose from 'mongoose';
import { allocateHybridSplit, isUnclassifiedCombinedPool, type BagComposition } from '@cold-storage/contracts';
import { readLedgerBalance, type LedgerBalance } from '../../inventory/ledger-balance.js';
import { validateOperationalDate } from '../../common/operational-date.helper.js';

export interface CompositionBalance extends BagComposition {
  total: number;
}

/**
 * Delivery withdrawal is validated against the ledger-derived balance for the GRN. Concurrency
 * is serialised by the caller bumping the GRN row inside the transaction.
 *
 * Final-delivery rule: only bags on final delivery challans (those bringing the
 * remaining balance to zero) determine the final delivered quantity for
 * delivery/settlement. GRN opening bags, intermediate/partial delivery bags,
 * rent months, and weight values are never treated as final delivery quantity.
 */
export async function validateStockAndBalances(
  facilityId: string,
  grn: { id: string; grnNumber: string; bagType?: string | null; isCompositionVerified?: boolean | null },
  withdrawal: BagComposition,
  session: mongoose.ClientSession,
  isHybrid?: boolean,
  requestedQuantity?: number | null,
  hasSpecificBags?: boolean,
  prefetchedBalance?: LedgerBalance,
): Promise<CompositionBalance> {
  const available = prefetchedBalance ?? (await readLedgerBalance(facilityId, grn.id, session));
  const remainingSmall = available.smallBags;
  const remainingBig = available.bigBags;
  const requestedTotal =
    isHybrid && typeof requestedQuantity === 'number' && requestedQuantity > 0 && !hasSpecificBags
      ? requestedQuantity
      : withdrawal.smallBags + withdrawal.bigBags;

  if (requestedTotal > available.total) {
    if (isHybrid) {
      throw new Error(
        `Requested ${requestedTotal} bags exceeds the available balance of ${available.total} bags for GRN '${grn.grnNumber}'`,
      );
    }
    throw new Error(
      `Requested ${requestedTotal} bags exceeds the available balance of ${remainingSmall} small and ${remainingBig} big bags for GRN '${grn.grnNumber}'`,
    );
  }

  if (isHybrid) {
    if (hasSpecificBags) {
      if (withdrawal.smallBags > remainingSmall || withdrawal.bigBags > remainingBig) {
        throw new Error(
          `Requested ${withdrawal.smallBags} small and ${withdrawal.bigBags} big bags exceeds the ` +
            `available balance of ${remainingSmall} small and ${remainingBig} big bags for GRN '${grn.grnNumber}'`,
        );
      }
    } else {
      const split = allocateHybridSplit(remainingSmall, remainingBig, requestedTotal);
      withdrawal.smallBags = split.smallBags;
      withdrawal.bigBags = split.bigBags;
    }
    return {
      smallBags: remainingSmall,
      bigBags: remainingBig,
      total: available.total,
    };
  }

  if (grn.bagType === 'S' && withdrawal.bigBags > 0) {
    throw new Error(
      `Requested ${withdrawal.bigBags} big bags exceeds available balance for single-type Small GRN '${grn.grnNumber}'`,
    );
  }

  if (grn.bagType === 'B' && withdrawal.smallBags > 0) {
    throw new Error(
      `Requested ${withdrawal.smallBags} small bags exceeds available balance for single-type Big GRN '${grn.grnNumber}'`,
    );
  }

  // When a lot has verified composition or segregated pools (both > 0), enforce per-type pool limits
  const hasUnclassifiedPool = (available.unclassifiedBags ?? 0) >= requestedTotal;
  const enforcesPerSideLimits = !hasUnclassifiedPool && !isUnclassifiedCombinedPool({
    bagType: grn.bagType,
    isCompositionVerified: grn.isCompositionVerified,
    availableSmallBags: remainingSmall,
    availableBigBags: remainingBig,
  });
  if (enforcesPerSideLimits) {
    if (withdrawal.smallBags > remainingSmall || withdrawal.bigBags > remainingBig) {
      throw new Error(
        `Requested ${withdrawal.smallBags} small and ${withdrawal.bigBags} big bags exceeds the ` +
          `available balance of ${remainingSmall} small and ${remainingBig} big bags for GRN '${grn.grnNumber}'`,
      );
    }
  }

  return {
    smallBags: remainingSmall,
    bigBags: remainingBig,
    total: available.total,
  };
}

/**
 * Resolves ledger transaction quantities for S/B lots. Exact reconciliation:
 * each requested side must fit its own available pool — cross-pool
 * reallocation is rejected so the challan and the ledger can never disagree.
 */
export interface LedgerDrawdownBuckets {
  smallQuantity: number; bigQuantity: number; hybridQuantity: number; unclassifiedQuantity: number;
}

const toBuckets = (smallQuantity: number, bigQuantity: number, hybridQuantity = 0, unclassifiedQuantity = 0): LedgerDrawdownBuckets =>
  ({ smallQuantity, bigQuantity, hybridQuantity, unclassifiedQuantity });

/** Resolves 4-bucket ledger transaction quantities for outward deliveries without mutating unclassified remaining stock. */
export function resolveSafeLedgerDrawdown(
  isHybrid: boolean, bagType: string | undefined | null, finalSmall: number, finalBig: number,
  available: { smallBags: number; bigBags: number; hybridBags?: number; unclassifiedBags?: number },
  hasUnclassifiedGenesis = false, requestedTotalOverride?: number, dispatchSection?: 'unclassified' | 'confirmed',
): LedgerDrawdownBuckets {
  const availSmall = Math.max(0, available.smallBags);
  const availBig = Math.max(0, available.bigBags);
  const availHybrid = Math.max(0, available.hybridBags ?? 0);
  const availUnclassified = Math.max(0, available.unclassifiedBags ?? 0);
  const requestedTotal = requestedTotalOverride ?? finalSmall + finalBig;
  const availableTotal = availSmall + availBig + availHybrid + availUnclassified;

  if (requestedTotal > availableTotal) throw new Error(`Requested ${requestedTotal} bags exceeds available stock of ${availableTotal} bags`);
  if (dispatchSection === 'unclassified' && availUnclassified >= requestedTotal) return toBuckets(0, 0, 0, requestedTotal);
  if (isHybrid) {
    return availHybrid >= requestedTotal && dispatchSection !== 'unclassified' ? toBuckets(0, 0, requestedTotal, 0) : toBuckets(finalSmall, finalBig);
  }
  if (availUnclassified >= requestedTotal && dispatchSection !== 'confirmed') return toBuckets(0, 0, 0, requestedTotal);
  if (bagType !== 'S/B' && bagType !== 'S+B') return toBuckets(finalSmall, finalBig);
  if (hasUnclassifiedGenesis) {
    if (finalSmall <= availSmall && finalBig <= availBig) return toBuckets(finalSmall, finalBig);
    let drawSmall = Math.min(availSmall, finalSmall);
    let drawBig = Math.min(availBig, finalBig);
    const deficit = requestedTotal - (drawSmall + drawBig);
    if (deficit > 0) {
      const extraSmall = Math.min(availSmall - drawSmall, deficit);
      drawSmall += extraSmall;
      drawBig += Math.min(availBig - drawBig, deficit - extraSmall);
    }
    return toBuckets(drawSmall, drawBig);
  }
  if (availSmall > 0 && availBig > 0 && (finalSmall > availSmall || finalBig > availBig)) {
    throw new Error(`Requested ${finalSmall} small and ${finalBig} big bags exceeds the available pools of ${availSmall} small and ${availBig} big bags; small and big counts must reconcile exactly`);
  }
  if (availSmall > 0 && availBig > 0) return toBuckets(finalSmall, finalBig);
  const drawSmall = Math.min(availSmall, requestedTotal);
  return toBuckets(drawSmall, requestedTotal - drawSmall);
}

export function validateDeliveryDate(
  inputDate?: string | Date,
  inwardDate?: string | Date,
): Date {
  const deliveryDate = validateOperationalDate(inputDate, { label: 'Delivery' });
  if (inwardDate) {
    const inDate = new Date(inwardDate);
    if (!Number.isNaN(inDate.getTime()) && deliveryDate.getTime() < inDate.getTime()) {
      throw new Error('Delivery date cannot be earlier than Inward date');
    }
  }
  return deliveryDate;
}


/** Stock currently on hand for a GRN inside a transaction, read from the ledger. */
export async function readAvailableBags(
  facilityId: string,
  grnId: string,
  session: mongoose.ClientSession,
): Promise<number> {
  const balance = await readLedgerBalance(facilityId, grnId, session);
  return balance.total;
}