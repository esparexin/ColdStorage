import { hybridRenewalSchema } from './hybrid-subscription.js';
import { z } from 'zod';
import {
  bagCompositionConsistent,
  isHybridBagCategory,
  bagCompositionIssueMessage,
  bagTypeSchema,
  perBagWeightSchema,
} from './bags.js';
import { chamberTextSchema, indianVehicleSchema, isOnOrAfterHistoricalFloor, MIN_HISTORICAL_DATE_YMD, rentalAmountSchema } from './common.js';
import {
  bondNumberSchema,
  gpNumberSchema,
  grnNumberInputSchema,
  grnNumberSchema,
  receiptNumberSchema,
} from './identifiers.js';
import { bagPriceSchema } from './pricing.js';
import {
  rentMonthsForType,
  rentMonthsInputSchema,
  rentTypeSchema,
  SEASONAL_RENT_MONTHS,
} from './grn-rent.js';

export { rentMonthsForType, rentMonthsInputSchema, rentTypeSchema, SEASONAL_RENT_MONTHS };
export type { RentType } from './grn-rent.js';
export { correctGrnSchema, type CorrectGrnInput } from './grn-correction.js';
import {
  loanPaymentModeSchema,
  updateGrnLoanStatusSchema,
  type UpdateGrnLoanStatusInput,
} from './loan.js';

export const grnStatusSchema = z.enum(['OPEN', 'CLOSED']);
export type GrnStatus = z.infer<typeof grnStatusSchema>;
export const loanStatusSchema = z.enum(['NONE', 'NOT_TAKEN', 'TAKEN', 'CLEARED']);
export type LoanStatus = z.infer<typeof loanStatusSchema>;

export { updateGrnLoanStatusSchema, type UpdateGrnLoanStatusInput };
export const inwardReceiptNumberSchema = receiptNumberSchema;
export type InwardReceiptNumber = z.infer<typeof inwardReceiptNumberSchema>;

/**
 * GR Number is entered manually as exactly four digits and is the sole business key for the
 * goods lifecycle; uniqueness within the facility is enforced server-side (see grnNumberInputSchema).
 */
export const createGrnSchema = z
  .object({
    grnNumber: grnNumberInputSchema,
    date: z.coerce.date().default(() => new Date()),
    customerId: z.string().trim().min(1),
    commodityId: z.string().trim().min(1),
    chamber: chamberTextSchema,
    bags: z.number().int().positive().max(100000),
    bagType: bagTypeSchema.nullish(),
    /** Per-bag weight only (kg per individual bag); optional. No nominal/weighbridge/total. */
    smallBagWeight: perBagWeightSchema.nullish(),
    bigBagWeight: perBagWeightSchema.nullish(),
    totalBagsWeight: z.number({ invalid_type_error: 'Total bags weight must be a number' }).positive('Total bags weight must be positive').nullish(),
    rentType: rentTypeSchema,
    /**
     * Rent Months is informational only. It does not determine, modify, or finalize
     * the monthly subscription/payment logic, which is finalized independently per
     * the applicable subscription/rent rules (see pricing.calculateRentAmount).
     */
    rentMonths: rentMonthsInputSchema.nullish(),
    rentAmount: rentalAmountSchema.nullish(),
    bagPrice: bagPriceSchema.nullish(),
    smallBags: z.number().int().min(0).nullish(),
    bigBags: z.number().int().min(0).nullish(),
    smallBagPrice: bagPriceSchema.nullish(),
    bigBagPrice: bagPriceSchema.nullish(),
    gpNumber: gpNumberSchema,
    storageMark: z.string().trim().max(20, 'Storage mark cannot exceed 20 characters').nullish(),
    partyMark: z.string().trim().max(20, 'Party mark cannot exceed 20 characters').nullish(),
    marks: z.string().trim().max(100).nullish(),
    vehicleNumber: indianVehicleSchema.nullish(),
    remarks: z.string().trim().max(500).nullish(),
    bondNumber: bondNumberSchema.nullish(),
    isBondForLoan: z.boolean().nullish(),
    loanStatus: loanStatusSchema.nullish(),
    loanBankName: z.string().trim().max(100).nullish(),
    loanReferenceNumber: z.string().trim().max(50).nullish(),
    loanRemarks: z.string().trim().max(500).nullish(),
  })
  .refine(
    (data) => {
      if (data.rentType === 'Seasonal' || data.rentType === 'Seasonal_3M') {
        return data.rentMonths === null || data.rentMonths === undefined;
      }
      return (
        data.rentMonths === null ||
        data.rentMonths === undefined ||
        (typeof data.rentMonths === 'number' && data.rentMonths >= 1)
      );
    },
    {
      message: "rentMonths must be omitted for 'Seasonal' rent",
      path: ['rentMonths'],
    },
  )
  .refine(
    (data) => {
      // Per-bag weight is optional: the Inward form captures Total Bags and a single Bag Price.
      // When a weight is supplied it must still be a positive number.
      if (data.smallBagWeight != null && data.smallBagWeight <= 0) return false;
      if (data.bigBagWeight != null && data.bigBagWeight <= 0) return false;
      return true;
    },
    { message: 'Per-bag weight must be a positive number when provided', path: ['smallBagWeight'] },
  )
  .refine(
    (data) =>
      // The stored composition and the stored total are the same fact. A receipt either declares
      // an explicit split (legacy CSV import) or none at all, in which case the split is derived
      // from the bag type and the total. Rejecting an inconsistent declaration is what stops
      // `bags` and its parts from drifting apart in the database.
      bagCompositionConsistent({
        bagType: data.bagType || 'S/B',
        bags: data.bags,
        smallBags: data.smallBags,
        bigBags: data.bigBags,
      }),
    {
      message: bagCompositionIssueMessage,
      path: ['smallBags'],
    },
  )
  .refine(data => !isHybridBagCategory(data.bagType) || data.bagPrice == null, {
    message: 'Enter the Hybrid price at physical repacking or outward', path: ['bagPrice'],
  })
  .refine(
    (data) => {
      // Future date check with 5 min tolerance
      const maxAllowed = new Date(Date.now() + 5 * 60 * 1000);
      return data.date <= maxAllowed;
    },
    {
      message: 'Inward date cannot be in the future',
      path: ['date'],
    },
  )
  .refine((data) => isOnOrAfterHistoricalFloor(data.date), {
    message: `Inward date cannot be earlier than ${MIN_HISTORICAL_DATE_YMD}`,
    path: ['date'],
  });

export type CreateGrnInput = z.infer<typeof createGrnSchema>;

export const grnSchema = z.object({
  id: z.string().min(1),
  facilityId: z.string().min(1),
  grnNumber: grnNumberSchema,
  inwardReceiptNumber: inwardReceiptNumberSchema,
  billNumber: z.string().nullable().optional(),
  date: z.date(),
  customerId: z.string().min(1),
  customerName: z.string().min(1),
  commodityId: z.string().min(1),
  commodityName: z.string().min(1),
  chamber: chamberTextSchema,
  bags: z.number().int().positive(),
  bagType: bagTypeSchema,
  smallBagWeight: z.number().positive().nullable().optional(),
  bigBagWeight: z.number().positive().nullable().optional(),
  totalBagsWeight: z.number().positive().nullable().optional(),
  rentType: rentTypeSchema,
  /** Informational only; monthly subscription/rent is finalized per subscription/rent rules. */
  rentMonths: z.number().int().nullable().optional(),
  rentAmount: rentalAmountSchema,
  hybridRenewals: z.array(hybridRenewalSchema).optional(),
  activeNetRent: rentalAmountSchema.nullish(),
  completedRentThrough: z.coerce.date().nullish(),
  bagPrice: z.number().nullable().optional(),
  smallBagPrice: bagPriceSchema.nullish(),
  bigBagPrice: bagPriceSchema.nullish(),
  /** Inward Hamali rate snapshot (₹/bag) captured at intake; null/omitted for legacy unsnapshotted GRNs. */
  hamaliRate: z.number().min(0).nullable().optional(),
  /** Inward Hamali amount snapshot (bags × rate) captured at intake; null/omitted for legacy unsnapshotted GRNs. */
  hamaliAmount: z.number().min(0).nullable().optional(),
  /** Latest physical repacking InternalMovement ID anchoring active bag lifecycle billing; null for initial intake. */
  activeMovementId: z.string().nullable().optional(),
  /** Applicable Hamali rate (₹/bag) for the active repacked bags lifecycle while preserving agreed `hamaliRate`. */
  activeHamaliRate: z.number().min(0).nullable().optional(),
  /** Always present: a single-type receipt stores zero on the unused side rather than null. */
  smallBags: z.number().int().min(0),
  bigBags: z.number().int().min(0),
  /** Explicit verification: false = total-only S/B placeholder, not a verified all-small lot. */
  isCompositionVerified: z.boolean().nullable().optional(),
  /** Sorting gate: true when lot confirmation and rent billing have succeeded. */
  isSorted: z.boolean().optional(),
  sortedAt: z.coerce.date().nullable().optional(),
  gpNumber: z.string().nullable().optional(),
  storageMark: z.string().nullable().optional(),
  partyMark: z.string().nullable().optional(),
  marks: z.string().nullable().optional(),
  vehicleNumber: z.string().nullable().optional(),
  remarks: z.string().nullable().optional(),
  status: grnStatusSchema,
  bondNumber: z.string().nullable().optional().default(null),
  isBondForLoan: z.boolean().default(false),
  loanStatus: loanStatusSchema.default('NONE'),
  loanBankName: z.string().nullable().optional(),
  loanReferenceNumber: z.string().nullable().optional(),
  loanRemarks: z.string().nullable().optional(),
  loanTakenAt: z.date().nullable().optional(),
  loanClearedAt: z.date().nullable().optional(),
  /** Set when this GRN was merged into a surviving target; lifecycle status stays CLOSED. */
  mergedIntoGrnId: z.string().nullable().optional(),
  mergedIntoGrnNumber: z.string().nullable().optional(),
  /** Surviving target of a merge: audit timestamp when merge occurred. */
  mergedAt: z.coerce.date().nullable().optional(),
  loanSettlementAmount: z.number().nullable().optional(),
  loanSettlementMode: loanPaymentModeSchema.nullable().optional(),
  loanSettlementUtr: z.string().nullable().optional(),
  loanSettlementBankName: z.string().nullable().optional(),
  loanSettlementAccountNumber: z.string().nullable().optional(),
  loanSettlementIfsc: z.string().nullable().optional(),
  loanSettlementReceiverName: z.string().nullable().optional(),
  loanSettlementReceiverAadhaar: z.string().nullable().optional(),
  netDeliveredBags: z.number().int().min(0).optional(),
  closingBags: z.number().int().min(0).optional(),
  rentPaymentStatus: z.enum(['Settled', 'Not Settled']).optional(),
  rentRemainingBalance: z.number().min(0).optional(),
  groupId: z.string().nullable().optional(),
  groupName: z.string().nullable().optional(),
  createdBy: z.string().min(1),
  createdAt: z.date().optional(),
  updatedAt: z.date().optional(),
});

export type Grn = z.infer<typeof grnSchema>;

export const grnListResponseSchema = z.object({
  items: z.array(grnSchema),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
  counts: z.object({ all: z.number().int().min(0), active: z.number().int().min(0), partial: z.number().int().min(0), pendingPayment: z.number().int().min(0), closed: z.number().int().min(0), merged: z.number().int().min(0) }),
  statusCounts: z.object({ all: z.number().int().min(0), open: z.number().int().min(0), closed: z.number().int().min(0) }).optional(),
  mergeInMap: z.record(z.string(), z.object({ sourceNumbers: z.array(z.string()), date: z.string().nullable(), lastActivityType: z.enum(['OUTWARD', 'REPACK', 'TRANSFER_OWNERSHIP', 'MERGE_OUT', 'MERGE_IN']).nullable().optional(), lastActivityDate: z.string().nullable().optional() })).optional(),
});
export type GrnListResponse = z.infer<typeof grnListResponseSchema>;
