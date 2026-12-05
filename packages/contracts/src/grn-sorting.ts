import { z } from 'zod';
import { operationalBagTypeSchema } from './bags.js';
import { paymentModeSchema, rentPaymentSchema } from './rent.js';
import { grnSchema } from './grn.js';
import { internalMovementRecordSchema } from './internal-movement.js';
import { chamberTextSchema } from './common.js';
import { transferPaymentDecisionSchema } from './internal-movement.js';
import { bagPriceSchema } from './pricing.js';

/**
 * Step 1: Confirmation and Rent/Bill Generation Input for Sorting.
 * Confirms existing lot identity, recalculates rent, and generates bill before repacking.
 */
export const sortGrnInputSchema = z
  .object({
    grnId: z.string().trim().min(1, 'GRN ID is required'),
    confirmedBagType: operationalBagTypeSchema,
    confirmedBags: z.number().int().positive('Confirmed bags must be greater than zero'),
    /** Optional confirmed small bags count for S/B composition. */
    confirmedSmallBags: z.number().int().min(0).nullish(),
    /** Optional confirmed big bags count for S/B composition. */
    confirmedBigBags: z.number().int().min(0).nullish(),
    /** Optional confirmed Hybrid rates when unverified lot is confirmed as Hybrid. */
    bagPrice: bagPriceSchema.nullish(),
    seasonalBagPrice: bagPriceSchema.nullish(),
    monthlyBagPrice: bagPriceSchema.nullish(),
    /** Optional confirmed total bags weight (kg). */
    totalBagsWeight: z.number().positive('Total bags weight must be positive').nullish(),
    paymentDecision: transferPaymentDecisionSchema.default('SETTLE_NOW'),
    paymentMode: paymentModeSchema.default('Cash'),
    paymentNotes: z.string().trim().max(250).nullish(),
    idempotencyKey: z.string().trim().min(1).max(100).nullish(),
  })
  .refine(
    (data) => {
      if (
        data.confirmedBagType === 'S/B' &&
        (data.confirmedSmallBags != null || data.confirmedBigBags != null)
      ) {
        const small = data.confirmedSmallBags ?? 0;
        const big = data.confirmedBigBags ?? 0;
        return small + big === data.confirmedBags;
      }
      return true;
    },
    {
      message: 'Sum of confirmed small and big bags must match confirmed total bags',
      path: ['confirmedBags'],
    },
  );
export type SortGrnInput = z.infer<typeof sortGrnInputSchema>;

export const sortGrnResultSchema = z.object({
  grn: grnSchema,
  payment: rentPaymentSchema.optional(),
  deliveryId: z.string().optional(),
  challanNumber: z.string().optional(),
  receiptNumber: z.string().optional(),
  billedAmount: z.number(),
  isSortingComplete: z.boolean(),
});
export type SortGrnResult = z.infer<typeof sortGrnResultSchema>;

/**
 * Step 2: Physical Bag-Conversion Input for Repacking/Rebagging.
 * Unlocked only after successful sorting and rent bill generation.
 */
export const repackGrnInputSchema = z.object({
  grnId: z.string().trim().min(1, 'GRN ID is required'),
  isCustomerAgreed: z.boolean().default(true),
  resultingBagType: operationalBagTypeSchema,
  destinationChamber: chamberTextSchema.nullish(),
  partyMark: z.string().trim().max(20, 'Party mark cannot exceed 20 characters').nullish(),
  repackedSmallBags: z.number().int().min(0).nullish(),
  repackedBigBags: z.number().int().min(0).nullish(),
  repackedQuantity: z.number().int().min(0).nullish(),
  repackBagPrice: bagPriceSchema.nullish(),
  repackSeasonalBagPrice: bagPriceSchema.nullish(),
  repackMonthlyBagPrice: bagPriceSchema.nullish(),
  referenceWeight: z.number().positive('Reference weight must be greater than zero').nullish(),
  remarks: z.string().trim().min(3, 'Remarks must be at least 3 characters').max(500),
  sortingLaborRatePerBag: z.number().min(0).nullish(),
  totalSortingLaborCharge: z.number().min(0).nullish(),
  totalServiceCharge: z.number().min(0).nullish(),
  hamaliGenerationMode: z.enum(['GENERATE', 'DEFER']).nullish(),
  idempotencyKey: z.string().trim().min(1).max(100).nullish(),
});
export type RepackGrnInput = z.infer<typeof repackGrnInputSchema>;

export const repackGrnResultSchema = z.object({
  grn: grnSchema,
  movement: internalMovementRecordSchema,
  repackVariance: z.number().int(),
  hamaliCharge: z.number(),
  repackDeliveryId: z.string().optional(),
  repackChallanNumber: z.string().optional(),
  sortingInvoiceNumber: z.string().optional(),
  totalServiceCharge: z.number().optional(),
});
export type RepackGrnResult = z.infer<typeof repackGrnResultSchema>;
