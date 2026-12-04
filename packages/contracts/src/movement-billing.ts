import { z } from 'zod';

export const lotClassificationSchema = z.enum(['TYPE_1_UNVERIFIED', 'TYPE_2_VERIFIED']);
export type LotClassification = z.infer<typeof lotClassificationSchema>;

export const threeStateBillingSchema = z.enum([
  'GENERATED_PAID',
  'GENERATED_UNPAID',
  'BILL_NOT_GENERATED',
  'EXEMPT',
]);
export type ThreeStateBillingStatus = z.infer<typeof threeStateBillingSchema>;

export interface MovementBillingClassificationInput {
  isCompositionVerified?: boolean | null;
  bagType?: string | null;
  hamaliSnapshotAmount?: number | null;
  computedHamaliAmount: number;
  totalBillAmount: number;
  totalPaid?: number;
  isLivePreserved?: boolean;
  isTargetRole?: boolean;
}

export interface MovementBillingClassification {
  lotClassification: LotClassification;
  lotBadgeLabel: string;
  lotBadgeVariant: 'success' | 'warning';
  hamaliState: ThreeStateBillingStatus;
  hamaliBadgeLabel: string;
  hamaliBadgeVariant: 'success' | 'warning' | 'neutral';
  rentState: ThreeStateBillingStatus | 'ACTIVE_PRESERVED';
  rentBadgeLabel: string;
  rentBadgeVariant: 'success' | 'warning' | 'neutral';
}

/**
 * Single centralized SSOT deriving Type 1 (unverified inward) vs Type 2 (verified/pre-billed)
 * and 3-State billing statuses (`Generated & Paid` | `Generated & Unpaid` | `Bill Not Generated`).
 */
export function resolveMovementBillingClassification(
  input: MovementBillingClassificationInput,
): MovementBillingClassification {
  const isHybrid = input.bagType === 'Hybrid';
  const isType2 = input.isCompositionVerified === true || isHybrid;
  const lotClassification: LotClassification = isType2 ? 'TYPE_2_VERIFIED' : 'TYPE_1_UNVERIFIED';
  const lotBadgeLabel = isType2 ? 'Type 2 (Verified)' : 'Type 1 (Awaiting Verification)';
  const lotBadgeVariant: 'success' | 'warning' = isType2 ? 'success' : 'warning';

  const paid = Number(input.totalPaid ?? 0);
  const due = Number(input.totalBillAmount ?? 0);
  const hamaliAmt = Number(input.computedHamaliAmount ?? 0);
  const hasHamaliSnapshot = input.hamaliSnapshotAmount != null;

  let hamaliState: ThreeStateBillingStatus;
  let hamaliBadgeLabel: string;
  let hamaliBadgeVariant: 'success' | 'warning' | 'neutral';

  if (hamaliAmt <= 0 && (!hasHamaliSnapshot || Number(input.hamaliSnapshotAmount) === 0)) {
    hamaliState = 'EXEMPT';
    hamaliBadgeLabel = 'Inward Hamali: Exempt';
    hamaliBadgeVariant = 'neutral';
  } else if (due > 0 && paid >= due) {
    hamaliState = 'GENERATED_PAID';
    hamaliBadgeLabel = `Inward Hamali: Paid (₹${hamaliAmt})`;
    hamaliBadgeVariant = 'success';
  } else if (hasHamaliSnapshot) {
    hamaliState = 'GENERATED_UNPAID';
    hamaliBadgeLabel = `Inward Hamali: Generated Unpaid (₹${hamaliAmt})`;
    hamaliBadgeVariant = 'warning';
  } else {
    hamaliState = 'BILL_NOT_GENERATED';
    hamaliBadgeLabel = input.isTargetRole
      ? `Inward Hamali: Will Lock (₹${hamaliAmt})`
      : `Inward Hamali: Billed on Merge (₹${hamaliAmt})`;
    hamaliBadgeVariant = 'warning';
  }

  if (input.isLivePreserved && due <= 0) {
    return {
      lotClassification,
      lotBadgeLabel,
      lotBadgeVariant,
      hamaliState,
      hamaliBadgeLabel,
      hamaliBadgeVariant,
      rentState: 'ACTIVE_PRESERVED',
      rentBadgeLabel: 'Preserved Active Subscription (₹0 Merge Dues)',
      rentBadgeVariant: 'success',
    };
  }

  if (due <= 0) {
    return {
      lotClassification,
      lotBadgeLabel,
      lotBadgeVariant,
      hamaliState,
      hamaliBadgeLabel,
      hamaliBadgeVariant,
      rentState: 'EXEMPT',
      rentBadgeLabel: 'Settled (₹0 Due)',
      rentBadgeVariant: 'success',
    };
  }

  if (paid >= due) {
    return {
      lotClassification,
      lotBadgeLabel,
      lotBadgeVariant,
      hamaliState,
      hamaliBadgeLabel,
      hamaliBadgeVariant,
      rentState: 'GENERATED_PAID',
      rentBadgeLabel: 'Paid (₹0 Due)',
      rentBadgeVariant: 'success',
    };
  }

  if (hasHamaliSnapshot || isType2) {
    return {
      lotClassification,
      lotBadgeLabel,
      lotBadgeVariant,
      hamaliState,
      hamaliBadgeLabel,
      hamaliBadgeVariant,
      rentState: 'GENERATED_UNPAID',
      rentBadgeLabel: input.isTargetRole ? 'Pending Settlement' : 'Generated / Pending Bill',
      rentBadgeVariant: 'warning',
    };
  }

  return {
    lotClassification,
    lotBadgeLabel,
    lotBadgeVariant,
    hamaliState,
    hamaliBadgeLabel,
    hamaliBadgeVariant,
    rentState: 'BILL_NOT_GENERATED',
    rentBadgeLabel: 'Bill Not Generated (Assessed Now)',
    rentBadgeVariant: 'warning',
  };
}
