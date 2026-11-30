import { z } from 'zod';
import { bagTypeSchema } from './bags.js';
import { paymentModeSchema } from './rent.js';
import { outwardBagCategorySchema } from './delivery.js';
import { bagPriceSchema } from './pricing.js';
import { chamberTextSchema } from './common.js';

export const internalMovementTypeSchema = z.enum(['MERGE', 'TRANSFER_OWNERSHIP', 'REPACK']);
export type InternalMovementType = z.infer<typeof internalMovementTypeSchema>;

export const sourceBagConfirmationSchema = z.object({
  category: outwardBagCategorySchema.nullish(),
  bagType: bagTypeSchema.nullish(),
  smallBags: z.number().int().min(0).nullish(),
  bigBags: z.number().int().min(0).nullish(),
  quantity: z.number().int().min(0).max(100000).nullish(),
  bagPrice: bagPriceSchema.nullish(),
  seasonalBagPrice: bagPriceSchema.nullish(),
  monthlyBagPrice: bagPriceSchema.nullish(),
});
export type SourceBagConfirmation = z.infer<typeof sourceBagConfirmationSchema>;

export const mergeGrnInputSchema = z.object({
  targetGrnId: z.string().trim().min(1, 'Target GRN ID is required'),
  sourceGrnIds: z.array(z.string().trim().min(1)).min(1, 'At least one source GRN is required'),
  movementDate: z.coerce.date().default(() => new Date()),
  /**
   * Optional manual override for carried rent obligation. When omitted or 0,
   * the cumulative source pending rent is automatically calculated and carried forward.
   */
  additionalRentAmount: z.number().min(0).default(0),
  remarks: z.string().trim().min(3, 'Remarks must be at least 3 characters').max(500),
  destinationChamber: chamberTextSchema.nullish(),
  partyMark: z.string().trim().max(20, 'Party mark cannot exceed 20 characters').nullish(),
  storageMark: z.string().trim().max(20, 'Storage mark cannot exceed 20 characters').nullish(),
  isRepackSelected: z.boolean().optional(),
  repackedSmallBags: z.number().int().min(0).nullish(),
  repackedBigBags: z.number().int().min(0).nullish(),
  repackedBagCount: z.number().int().min(0).max(100000).nullish(),
  // Target bag type / category confirmation when target composition is unverified:
  targetBagType: bagTypeSchema.nullish(),
  targetBagCategory: outwardBagCategorySchema.nullish(),
  targetSmallBags: z.number().int().min(0).nullish(),
  targetBigBags: z.number().int().min(0).nullish(),
  targetQuantity: z.number().int().min(0).max(100000).nullish(),
  targetBagPrice: bagPriceSchema.nullish(),
  targetSeasonalBagPrice: bagPriceSchema.nullish(),
  targetMonthlyBagPrice: bagPriceSchema.nullish(),
  // Per-source bag type / category confirmations for multi-source merges:
  sourceConfirmations: z.record(z.string(), sourceBagConfirmationSchema).nullish(),
  // Source bag type / category confirmation: canonical bagType ('S', 'B', 'S+B', 'S/B', 'Hybrid')
  // or legacy category. Informational for rent — backend recomputes obligations.
  sourceBagType: bagTypeSchema.nullish(),
  sourceBagCategory: outwardBagCategorySchema.nullish(),
  sourceQuantity: z.number().int().min(0).max(100000).nullish(),
  sourceBagPrice: bagPriceSchema.nullish(),
  sourceSeasonalBagPrice: bagPriceSchema.nullish(),
  sourceMonthlyBagPrice: bagPriceSchema.nullish(),
  referenceWeight: z.number().positive('Reference weight must be greater than zero').max(1000000).nullish(),
  sourcePaymentAmount: z.number().min(0, 'Payment amount cannot be negative').nullish(),
  sourcePaymentMode: paymentModeSchema.nullish(),
  /** Optional explanation when physical repacked count diverges from consolidated source bags. */
  repackVarianceReason: z.string().trim().max(500).nullish(),
  /** Idempotency key for safe retries. Same key returns the existing movement result. */
  idempotencyKey: z.string().trim().min(1).max(100).nullish(),
});
export type MergeGrnInput = z.infer<typeof mergeGrnInputSchema>;

export const transferPaymentDecisionSchema = z.enum(['SETTLE_NOW', 'AGREED_PENDING']);
export type TransferPaymentDecision = z.infer<typeof transferPaymentDecisionSchema>;

export const transferSettlementDetailsSchema = z.object({
  amountPaid: z.number().positive('Payment amount must be greater than zero'),
  paymentMode: paymentModeSchema,
  paymentNotes: z.string().trim().max(500).nullish(),
});
export type TransferSettlementDetails = z.infer<typeof transferSettlementDetailsSchema>;

export const transferOwnershipInputSchema = z.object({
  grnId: z.string().trim().min(1, 'GRN ID is required'),
  newCustomerId: z.string().trim().min(1, 'New Customer ID is required'),
  movementDate: z.coerce.date().default(() => new Date()),
  remarks: z.string().trim().min(3, 'Remarks must be at least 3 characters').max(500),
  paymentDecision: transferPaymentDecisionSchema.optional(),
  settlementDetails: transferSettlementDetailsSchema.optional(),
  /** Explicit confirmation required when stored composition is unverified. */
  confirmedSmallBags: z.number().int().min(0).max(100000).nullish(),
  confirmedBigBags: z.number().int().min(0).max(100000).nullish(),
  sourceBagType: bagTypeSchema.nullish(),
  sourceBagCategory: outwardBagCategorySchema.nullish(),
  sourceQuantity: z.number().int().min(0).max(100000).nullish(),
  sourceBagPrice: bagPriceSchema.nullish(),
  sourceSeasonalBagPrice: bagPriceSchema.nullish(),
  sourceMonthlyBagPrice: bagPriceSchema.nullish(),
  destinationChamber: chamberTextSchema.nullish(),
  partyMark: z.string().trim().max(20, 'Party mark cannot exceed 20 characters').nullish(),
  /**
   * Repacking / Rebagging in Transfer Ownership:
   * While physical grading, sorting, and standalone bag conversions have their dedicated
   * workflow in `grn-sorting.ts` (`repackGrnInputSchema`), Transfer Ownership intentionally
   * supports simultaneous physical rebagging and chamber relocation as part of the transfer agreement.
   *
   * Example: A buyer (transferee) purchases a stored consignment and requests that it be repacked
   * into a different bag composition (e.g., S/B split or Hybrid) or relocated to a designated chamber
   * under their party mark upon transfer.
   *
   * When these optional fields are provided, the transfer transaction atomically applies the
   * resulting bag type, chamber, and repacked counts to the transferred GRN.
   */
  resultingBagType: bagTypeSchema.nullish(),
  repackedSmallBags: z.number().int().min(0).max(100000).nullish(),
  repackedBigBags: z.number().int().min(0).max(100000).nullish(),
  repackedQuantity: z.number().int().min(1).max(100000).nullish(),
  referenceWeight: z.number().positive('Total weight must be positive').max(1000000).nullish(),
  transferFeePerBag: z.number().min(0).nullish(),
  totalTransferFee: z.number().min(0).nullish(),
  feePaymentMode: paymentModeSchema.nullish(),
  feePaidBy: z.enum(['BUYER', 'SELLER']).nullish(),
});
export type TransferOwnershipInput = z.infer<typeof transferOwnershipInputSchema>;

export const internalMovementRecordSchema = z.object({
  id: z.string().min(1),
  facilityId: z.string().min(1),
  movementType: internalMovementTypeSchema,
  movementDate: z.coerce.date(),
  targetGrnId: z.string().nullable().optional(),
  targetGrnNumber: z.string().nullable().optional(),
  sourceGrnIds: z.array(z.string()).default([]),
  sourceGrnNumbers: z.array(z.string()).default([]),
  totalBagsMoved: z.number().min(0).default(0),
  smallBagsMoved: z.number().min(0).default(0),
  bigBagsMoved: z.number().min(0).default(0),
  destinationChamber: chamberTextSchema.nullish(),
  resultingBagType: bagTypeSchema.nullish(),
  // Informational confirmation echo (challan-column mirror): never billed,
  // read-optional so pre-change documents still parse.
  sourceBagType: bagTypeSchema.nullish(),
  sourceBagCategory: outwardBagCategorySchema.nullish(),
  sourceQuantity: z.number().int().min(0).nullish(),
  sourceBagPrice: bagPriceSchema.nullish(),
  sourceSeasonalBagPrice: bagPriceSchema.nullish(),
  sourceMonthlyBagPrice: bagPriceSchema.nullish(),
  // Internal-movement hamali: repacking labor (repackHamaliBags/Rate/Charge on movement
  // record, mirrored into financialSnapshot.hamaliAmount) is written when repacking
  // hamali applies (hamaliCharge > 0); legacy hamaliCarried is unwritten.
  hamaliBags: z.number().min(0).optional(),
  hamaliRate: z.number().min(0).nullish(),
  hamaliCharge: z.number().min(0).optional(),
  /** Net variance between repacked bag quantity and original consolidated source bag quantity. */
  repackVariance: z.number().int().optional(),
  /** Total consolidated source bags prior to repacking. */
  repackSourceBags: z.number().int().min(0).optional(),
  /** @deprecated Legacy column: retained for historical document reads; never written. */
  hamaliCarried: z.number().min(0).optional(),
  referenceWeight: z.number().positive().max(1000000).nullish(),
  idempotencyKey: z.string().trim().min(1).max(100).nullish(),
  grnId: z.string().nullable().optional(),
  grnNumber: z.string().nullable().optional(),
  fromCustomerId: z.string().nullable().optional(),
  fromCustomerName: z.string().nullable().optional(),
  toCustomerId: z.string().nullable().optional(),
  toCustomerName: z.string().nullable().optional(),
  transferFeeCharged: z.number().min(0).optional(),
  transferInvoiceNumber: z.string().nullable().optional(),
  feePayer: z.enum(['BUYER', 'SELLER']).nullable().optional(),
  sortingInvoiceNumber: z.string().nullable().optional(),
  sortingLaborCharge: z.number().min(0).optional(),
  bardanaCharge: z.number().min(0).optional(),
  newBagsSupplied: z.number().int().min(0).optional(),
  newBagRate: z.number().min(0).optional(),
  totalServiceCharge: z.number().min(0).optional(),
  mergeInvoiceNumber: z.string().nullable().optional(),
  shiftingFeeCharged: z.number().min(0).optional(),
  carriedRentAmount: z.number().min(0).optional(),
  financialSnapshot: z.object({
    rentAmount: z.number().min(0),
    totalPaid: z.number().min(0),
    remainingBalance: z.number().min(0),
    paymentStatus: z.string(),
    rentState: z.string().optional(),
    // Repacking hamali labor charge snapshot (written when hamaliCharge > 0).
    hamaliAmount: z.number().min(0).optional(),
  }),
  remarks: z.string().nullable().optional(),
  performedBy: z.string().min(1),
  createdAt: z.coerce.date(),
});
export type InternalMovementRecord = z.infer<typeof internalMovementRecordSchema>;

export const HYBRID_RATE_REQUIRED_MESSAGE =
  'Confirmed Hybrid lots require a per-bag rate (Each Bag Price, or Seasonal/Monthly rates).';

export interface HybridRateInputs {
  bagPrice?: number | null | '';
  seasonalBagPrice?: number | null | '';
  monthlyBagPrice?: number | null | '';
}

/** Pure helper to check if at least one positive Hybrid rate is configured. */
export function hasPositiveHybridRate(rates: HybridRateInputs): boolean {
  return (
    (typeof rates.bagPrice === 'number' && rates.bagPrice > 0) ||
    (typeof rates.seasonalBagPrice === 'number' && rates.seasonalBagPrice > 0) ||
    (typeof rates.monthlyBagPrice === 'number' && rates.monthlyBagPrice > 0)
  );
}

/** Pure helper to validate confirmed Hybrid quantity against available/moved stock. */
export function validateHybridQuantityInput(
  quantity: number | null | undefined | '',
  expectedTotal: number,
  stockNoun: 'total moved stock' | 'available stock' = 'available stock',
): string | null {
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) {
    return 'Confirmed Hybrid quantity must be a positive whole number.';
  }
  if (quantity !== expectedTotal) {
    return `Confirmed Hybrid quantity (${quantity}) must match ${stockNoun} of ${expectedTotal} bags.`;
  }
  return null;
}

/**
 * Appends an audit note to GRN remarks without exceeding the maximum length constraint.
 * Defaults to 4000 characters to safely preserve multi-event consignment merge and transfer
 * history without corrupting or truncating earlier structured [MERGE RECEIVED] audit notes.
 */
export function appendGrnRemarks(existing: string | null | undefined, newNote: string, maxLen = 4000): string {
  const note = newNote.trim();
  if (!existing?.trim()) return note.slice(0, maxLen);
  const combined = `${existing.trim()}\n${note}`;
  if (combined.length <= maxLen) return combined;
  if (note.length >= maxLen) return note.slice(0, maxLen);
  return combined.slice(combined.length - maxLen);
}

