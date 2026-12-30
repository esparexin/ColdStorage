import { z } from 'zod';
import { bagTypeSchema } from './bags.js';
import { chamberTextSchema, rentalAmountSchema } from './common.js';
import { grnStatusSchema, rentTypeSchema } from './grn.js';
import { rentReceiptNumberSchema } from './identifiers.js';
import { rentExtensionSchema } from './rent-extension.js';

export const paymentModeSchema = z.enum(['Cash', 'UPI']);
export type PaymentMode = z.infer<typeof paymentModeSchema>;

export const paymentStatusSchema = z.enum(['Settled', 'Not Settled']);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const rentStateSchema = z.enum(['SETTLED', 'PENDING', 'UNBILLED', 'PENDING_VERIFICATION']);
export type RentState = z.infer<typeof rentStateSchema>;

export const recordRentPaymentInputSchema = z
  .object({
    grnId: z.string().trim().min(1, 'GRN ID is required'),
    amountPaid: z.number({ invalid_type_error: 'Amount paid must be a number' }).min(0, 'Amount paid cannot be negative'),
    paymentMode: paymentModeSchema,
    // Keep an omitted date stable across retries. The server dates the first payment.
    paymentDate: z.coerce.date().optional(),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
    notes: z.string().trim().max(500, 'Notes cannot exceed 500 characters').nullish(),
    deliveryId: z.string().trim().min(1).nullish(),
    challanNumber: z.string().trim().min(1).nullish(),
    isConsolidated: z.boolean().optional(),
  })
  .refine(
    (data) => !data.paymentDate || data.paymentDate <= new Date(Date.now() + 5 * 60 * 1000), // 5-minute future tolerance for clock skew
    { message: 'Payment date cannot be in the future', path: ['paymentDate'] },
  );

export type RecordRentPaymentInput = z.infer<typeof recordRentPaymentInputSchema>;

export const rentPaymentSchema = z.object({
  id: z.string().min(1), facilityId: z.string().min(1), grnId: z.string().min(1), grnNumber: z.string().min(1),
  customerId: z.string().nullable().optional(), customerName: z.string().nullable().optional(),
  deliveryId: z.string().nullable().optional(), challanNumber: z.string().nullable().optional(),
  gpNumber: z.string().nullable().optional(), receiptNumber: rentReceiptNumberSchema, amountPaid: z.number().min(0),
  paymentMode: paymentModeSchema, paymentDate: z.coerce.date(), notes: z.string().nullable().optional(),
  createdBy: z.string().min(1), createdAt: z.coerce.date(),
});
export type RentPayment = z.infer<typeof rentPaymentSchema>;

export const rentDeliveryBillSchema = z.object({
  deliveryId: z.string().min(1), challanNumber: z.string().min(1), gpNumber: z.string().nullable().optional(),
  date: z.coerce.date(), totalBags: z.number().int().min(0), smallBags: z.number().int().min(0),
  bigBags: z.number().int().min(0), rentCharge: z.number().min(0), rentTotalPaid: z.number().min(0),
  rentRemainingBalance: z.number().min(0), rentPaymentStatus: paymentStatusSchema,
  movementId: z.string().nullable().optional(),
  billScope: z.enum(['PRIOR_STOCK', 'REPACK_NEW_BAGS', 'OUTWARD', 'MOVEMENT_SETTLEMENT']).nullable().optional(),
  hamaliGenerationMode: z.enum(['GENERATE', 'DEFER']).nullable().optional(),
  billedHamaliRate: z.number().min(0).nullable().optional(),
  billedHamaliBags: z.number().int().min(0).nullable().optional(),
  billedHamaliAmount: z.number().min(0).nullable().optional(),
});
export type RentDeliveryBill = z.infer<typeof rentDeliveryBillSchema>;

export * from './merged-consignment.js';
import { mergedConsignmentBreakdownSchema } from './merged-consignment.js';

export const rentSummaryDtoSchema = z.object({
  grnId: z.string().min(1),
  grnNumber: z.string().min(1),
  facilityId: z.string().min(1),
  customerId: z.string().min(1),
  customerName: z.string().min(1),
  commodityId: z.string().min(1).optional(),
  commodityName: z.string().min(1),
  chamber: chamberTextSchema,
  inwardDate: z.coerce.date(),
  totalBags: z.number().int().min(1),
  bagType: bagTypeSchema.optional(),
  smallBags: z.number().int().min(0).nullish(),
  bigBags: z.number().int().min(0).nullish(),
  deliveredBags: z.number().int().min(0).optional(),
  remainingBags: z.number().int().min(0).optional(),
  bagPrice: z.number().nullish(),
  smallBagPrice: z.number().nullish(),
  bigBagPrice: z.number().nullish(),
  totalBagsWeight: z.number().nullish(),
  rentType: rentTypeSchema,
  rentAmount: rentalAmountSchema,
  outwardRentCharges: z.number().min(0).optional(),
  hamaliShare: z.number().min(0).optional(),
  rentMonths: z.number().int().nullable().optional(),
  totalPaid: z.number().min(0),
  remainingBalance: z.number().min(0),
  paymentStatus: paymentStatusSchema,
  rentState: rentStateSchema.default('UNBILLED'),
  verificationReason: z.string().nullable().optional(),
  payments: z.array(rentPaymentSchema),
  /**
   * Finalized January/February extensions (additive to rentAmount).
   * Defaults to [] so payloads produced before the extension model still parse.
   */
  extensions: z.array(rentExtensionSchema).default([]),
  /**
   * Total due = rentAmount + sum(finalized extensions). Equals rentAmount when
   * no extensions exist, so pre-extension balances are unchanged.
   */
  totalDue: rentalAmountSchema.default(0),
  remarks: z.string().nullable().optional(),
  rentGeneratedDate: z.coerce.date().nullable().optional(),
  mergedIntoGrnId: z.string().nullable().optional(),
  mergedIntoGrnNumber: z.string().nullable().optional(),
  mergedConsignment: mergedConsignmentBreakdownSchema.nullable().optional(),
  deliveryBills: z.array(rentDeliveryBillSchema).optional(),
});

export type RentSummaryDto = z.infer<typeof rentSummaryDtoSchema>;

export const recordRentPaymentResultSchema = z.object({
  payment: rentPaymentSchema,
  summary: rentSummaryDtoSchema,
});

export type RecordRentPaymentResult = z.infer<typeof recordRentPaymentResultSchema>;

export const rentSummariesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  billedOnly: z.preprocess((v) => v === 'true' || v === '1' || v === true, z.boolean()).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.enum(['UNPAID', 'PARTIALLY_PAID', 'SETTLED', 'PENDING_DUES', 'NO_DUES', 'MERGED', 'CLOSED_WITH_DUES']).optional(),
  rentType: rentTypeSchema.optional(),
});
export type RentSummariesQuery = z.infer<typeof rentSummariesQuerySchema>;

export const rentSummariesMetricsSchema = z.object({
  totalBilled: z.number(), totalCollected: z.number(), totalOutstanding: z.number(),
});
export const rentSummariesResponseSchema = z.object({
  summaries: z.array(rentSummaryDtoSchema),
  total: z.number().int().min(0).optional(), page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).optional(), totalPages: z.number().int().min(0).optional(),
  metrics: rentSummariesMetricsSchema.optional(),
});
export type RentSummariesResponse = z.infer<typeof rentSummariesResponseSchema>;

export const monthlyOccupancyPeriodSchema = z.object({
  grnId: z.string().min(1), grnNumber: z.string().min(1), inwardDate: z.coerce.date(),
  outwardDate: z.coerce.date().nullable().optional(), billingPeriod: z.string().min(1),
  applicableMonth: z.string().min(1), periodIndex: z.number().int().min(1),
  openingBags: z.number().int().min(0), deliveredBags: z.number().int().min(0),
  remainingBags: z.number().int().min(0), occupancyBags: z.number().int().min(0),
  bagRate: z.number().min(0), calculatedCharge: z.number().min(0),
});
export type MonthlyOccupancyPeriod = z.infer<typeof monthlyOccupancyPeriodSchema>;

export const grnOccupancyRentSummarySchema = z.object({
  grnId: z.string().min(1), facilityId: z.string().min(1), grnNumber: z.string().min(1),
  rentType: rentTypeSchema, totalInwardBags: z.number().int().positive(),
  currentRemainingBags: z.number().int().min(0), bagRate: z.number().min(0),
  totalOccupancyCharge: z.number().min(0), periods: z.array(monthlyOccupancyPeriodSchema),
});
export type GrnOccupancyRentSummary = z.infer<typeof grnOccupancyRentSummarySchema>;

export const seasonalOccupancySummarySchema = z.object({
  grnId: z.string().min(1), facilityId: z.string().min(1), grnNumber: z.string().min(1),
  seasonName: z.string().min(1), seasonStart: z.coerce.date(), seasonEnd: z.coerce.date(),
  inwardDate: z.coerce.date(), finalOutwardDate: z.coerce.date().nullable().optional(),
  totalInwardBags: z.number().int().positive(), netDeliveredBags: z.number().int().min(0),
  remainingBags: z.number().int().min(0), bagOccupancy: z.number().int().min(0),
  applicableRate: z.number().min(0), seasonMonths: z.number().int().min(1).default(10),
  calculatedCharge: z.number().min(0), status: grnStatusSchema,
});
export type SeasonalOccupancySummary = z.infer<typeof seasonalOccupancySummarySchema>;

export interface SeasonalOccupancyCalculationInput {
  grnId: string; facilityId: string; grnNumber: string; inwardDate: Date;
  totalBags: number; bagRate: number;
  movements: Array<{ date: Date; type: string; deliveredBags: number; closingBags: number }>;
  seasonName?: string; seasonStart?: Date; seasonEnd?: Date;
}

/**
 * Single Authoritative Seasonal Storage Rent Calculation.
 * Consumes the canonical movement history and derives seasonal occupancy, dates, and charges.
 */
export function calculateSeasonalOccupancy(input: SeasonalOccupancyCalculationInput): SeasonalOccupancySummary {
  const { grnId, facilityId, grnNumber, inwardDate, totalBags, bagRate, movements } = input;
  const inDate = new Date(inwardDate);
  let sStart = input.seasonStart;
  let sEnd = input.seasonEnd;
  let sName = input.seasonName;
  if (!sStart || !sEnd) {
    const yr = inDate.getFullYear();
    const startYear = inDate.getMonth() < 2 ? yr - 1 : yr;
    sStart = sStart ?? new Date(startYear, 2, 1);
    sEnd = sEnd ?? new Date(startYear, 11, 31);
    sName = sName ?? `Season ${startYear}`;
  }

  let netDelivered = 0;
  let remaining = totalBags;
  let lastFinalOutwardRaw: Date | null = null;
  for (const m of movements) {
    if (m.type === 'OUTWARD' || m.type === 'PARTIAL_OUTWARD' || m.type === 'FINAL_OUTWARD') {
      netDelivered += m.deliveredBags;
      remaining = Math.max(0, remaining - m.deliveredBags);
      if (remaining === 0) lastFinalOutwardRaw = m.date;
    }
  }
  const finalOutwardDate = lastFinalOutwardRaw ? new Date(lastFinalOutwardRaw) : null;
  const seasonMonths = 10; // Informational season length; charge is the whole-season total.
  const calculatedCharge = Number((totalBags * bagRate).toFixed(2));
  return {
    grnId, facilityId, grnNumber, seasonName: sName ?? 'Seasonal Term',
    seasonStart: sStart, seasonEnd: sEnd, inwardDate: inDate, finalOutwardDate,
    totalInwardBags: totalBags, netDeliveredBags: netDelivered, remainingBags: remaining,
    bagOccupancy: totalBags, applicableRate: bagRate, seasonMonths, calculatedCharge,
    status: remaining === 0 ? 'CLOSED' : 'OPEN',
  };
}
