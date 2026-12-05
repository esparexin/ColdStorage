import { z } from 'zod';

export const hamaliRateSchema = z
  .number({ invalid_type_error: 'Hamali rate must be a number' })
  .min(0, 'Hamali rate cannot be negative')
  .max(10000, 'Hamali rate cannot exceed ₹10,000');

export type HamaliRate = z.infer<typeof hamaliRateSchema>;

/** Single canonical validator enforcing `subscriptionRate > applicableHamaliRate` across all subscription and Hybrid rates. */
export function validateSubscriptionRateAboveHamali(
  subscriptionRate: number,
  hamaliRate?: number | null,
  label = 'Subscription rate',
): string | null {
  if (typeof hamaliRate === 'number' && Number.isFinite(hamaliRate) && hamaliRate > 0) {
    if (!(subscriptionRate > hamaliRate)) {
      return `${label} (₹${subscriptionRate}/bag) must exceed the Hamali rate of ₹${hamaliRate}/bag`;
    }
  }
  return null;
}

/**
 * Authoritative Hamali labor charge calculation & Lifecycle Invariant:
 * Total Bags × Hamali Rate per bag.
 * Bag-category agnostic: Small, Big, S+B, Hybrid, Mixed all calculate uniformly.
 *
 * Core Cold Storage Billing Lifecycle Invariant (4 Events Only):
 * Financial charges and invoices are ONLY assessed during four specific operational flows:
 * 1. Outward (Fully / Partially): Gate Pass / Outward Challan (CHL-YYYY-#### / GP-YYYY-####)
 * 2. Transfer Ownership: Transfer Out Invoice (TRN-INV-YYYY-####)
 * 3. Sorting & Repacking: Sorting Out Invoice (SRT-INV-YYYY-####)
 * 4. Merge into Existing GRN: GRN Merge Out Invoice (MRG-INV-YYYY-####)
 *
 * Inward Intake Hamali Accounting:
 * - Commodity-level `isHamaliApplicable` + `hamaliRate` is the master config.
 * - At inward intake, `hamaliRate` and `hamaliAmount` are snapshotted onto the GRN
 *   record to freeze the labor obligation against future master rate edits.
 * - Stock sitting in cold chamber storage NEVER incurs ongoing or recomputed hamali.
 * - When stock bag count changes after merge/repack (e.g., 2 bags -> 8 bags), the
 *   inward hamali snapshot remains anchored strictly to the original intake bags.
 * - Merging labor is billed under the Merge movement (MRG-INV), never as running GRN hamali.
 * - Outward delivery allocates a pro-rata share of this inward obligation.
 * - One-time charge: never multiplied by rent months or season duration.
 */
export function calculateHamaliAmount(bags: number, hamaliRate?: number | null): number {
  if (!Number.isFinite(bags) || bags <= 0) return 0;
  if (typeof hamaliRate !== 'number' || !Number.isFinite(hamaliRate) || hamaliRate <= 0) return 0;
  return Number((bags * hamaliRate).toFixed(2));
}

/**
 * Proportional first-season allocation for a partial outward withdrawal (R1):
 * the full one-time amount (derived from the original inward bag count) is
 * shared pro-rata, and the cumulative allocation can never exceed it.
 * Never recomputed against remaining bags.
 */
export function allocateHamaliShare(
  fullAmount: number,
  withdrawnBags: number,
  totalBags: number,
  priorAllocated: number,
): number {
  if (!Number.isFinite(fullAmount) || fullAmount <= 0) return 0;
  if (!Number.isFinite(withdrawnBags) || withdrawnBags <= 0) return 0;
  if (!Number.isFinite(totalBags) || totalBags <= 0) return 0;
  const prior = Number.isFinite(priorAllocated) && priorAllocated > 0 ? priorAllocated : 0;
  const share = Number((fullAmount * (withdrawnBags / totalBags)).toFixed(2));
  return Math.min(share, Math.max(0, Number((fullAmount - prior).toFixed(2))));
}

/**
 * Derives the Net Storage Rate by separating the included Hamali component
 * from an initial inclusive subscription rate (Option A Path 2).
 *
 * If hamaliRate is absent, non-positive, or if commodity does not have hamali applicable,
 * the net rate is simply the inclusive rate.
 * The derived net rate is guaranteed never to be negative.
 *
 * Examples:
 *   Small: inclusiveRate ₹110, hamaliRate ₹25 -> Net Storage Rate ₹85
 *   Big:   inclusiveRate ₹185, hamaliRate ₹25 -> Net Storage Rate ₹160
 *   Hybrid: inclusiveRate ₹210, hamaliRate ₹25 -> Net Storage Rate ₹185
 */
export function deriveNetStorageRate(inclusiveRate: number, hamaliRate?: number | null): number {
  if (!Number.isFinite(inclusiveRate) || inclusiveRate <= 0) return 0;
  const hamali = typeof hamaliRate === 'number' && Number.isFinite(hamaliRate) && hamaliRate > 0 ? hamaliRate : 0;
  return Number(Math.max(0, inclusiveRate - hamali).toFixed(2));
}

/**
 * Splits an initial inclusive subscription rate into its Net Storage Rate
 * and its carved-out inward Hamali component.
 *
 * Examples:
 *   splitInclusiveRate(110, 25) -> { netStorageRate: 85, hamaliComponent: 25 }
 *   splitInclusiveRate(185, 25) -> { netStorageRate: 160, hamaliComponent: 25 }
 *   splitInclusiveRate(210, 25) -> { netStorageRate: 185, hamaliComponent: 25 }
 */
export function splitInclusiveRate(
  inclusiveRate: number,
  hamaliRate?: number | null,
): { netStorageRate: number; hamaliComponent: number } {
  const net = deriveNetStorageRate(inclusiveRate, hamaliRate);
  const hamali = typeof hamaliRate === 'number' && Number.isFinite(hamaliRate) && hamaliRate > 0 ? hamaliRate : 0;
  return {
    netStorageRate: net,
    hamaliComponent: Number(Math.min(inclusiveRate, hamali).toFixed(2)),
  };
}

export interface CommodityHamaliConfig {
  isHamaliApplicable?: boolean | null;
  hamaliRate?: number | null;
}

/**
 * Resolves the effective per-bag Hamali rate from commodity master config,
 * falling back to an optional legacy/GRN snapshot when commodity rate is missing.
 */
export function resolveCommodityHamaliRate(
  commodity?: CommodityHamaliConfig | null,
  fallbackRate?: number | null,
): number {
  const configuredRate = (commodity?.hamaliRate ?? 0) > 0 ? (commodity?.hamaliRate ?? 0) : (fallbackRate ?? 0);
  const isApplicable =
    commodity?.isHamaliApplicable !== undefined && commodity?.isHamaliApplicable !== null
      ? commodity.isHamaliApplicable
      : configuredRate > 0;
  return isApplicable && configuredRate > 0 ? Number(configuredRate.toFixed(2)) : 0;
}

/**
 * Resolves the effective Hamali rate for an existing GRN transaction:
 * prioritizes the agreed inward snapshot on the GRN when present, falling back
 * to live Commodity master config when no snapshot exists.
 */
export function resolveEffectiveHamaliRate(
  agreedSnapshotRate: number | null | undefined,
  commodity?: CommodityHamaliConfig | null,
): number {
  if (agreedSnapshotRate !== null && agreedSnapshotRate !== undefined) {
    return agreedSnapshotRate;
  }
  return resolveCommodityHamaliRate(commodity);
}

/**
 * Formats a concise notice when an existing GRN uses its agreed inward hamali rate
 * rather than an updated current commodity master rate.
 */
export function formatInwardAgreedHamaliNotice(
  appliedRate?: number | null,
  currentCommodityRate?: number | null,
): string | null {
  if (
    typeof appliedRate !== 'number' ||
    typeof currentCommodityRate !== 'number' ||
    !Number.isFinite(appliedRate) ||
    !Number.isFinite(currentCommodityRate) ||
    appliedRate <= 0 ||
    currentCommodityRate <= 0 ||
    Math.abs(appliedRate - currentCommodityRate) <= 0.001
  ) {
    return null;
  }
  return `Using inward agreed hamali rate (₹${appliedRate}/bag), not current commodity rate (₹${currentCommodityRate}/bag).`;
}

export interface InclusiveBillingSummaryInput {
  grossRentTotal: number;
  bags: number;
  hamaliRate?: number | null;
  /** True when grossRentTotal already includes a billed seasonal/monthly storage period under inclusive pricing. */
  hasBilledStoragePeriod: boolean;
  /** True when rates already include one-time inward hamali (defaults true when hamaliRate > 0). */
  isRatesInclusiveOfHamali?: boolean;
  /** True when the initial period covering inward hamali was already excluded/settled in prior periods. */
  inwardHamaliAlreadySettled?: boolean;
}

export interface InclusiveBillingSummary {
  netStorageRent: number;
  inwardHamaliAmount: number;
  additionalHamaliAmount: number;
  totalAmount: number;
}

/**
 * Single SSOT deriving net storage rent, one-time inward hamali, and final payable total
 * without double-charging hamali across Outward, Merge, Sorting, and Ownership Transfer.
 */
export function resolveInclusiveBillingBreakdown(
  input: InclusiveBillingSummaryInput,
): InclusiveBillingSummary {
  const gross = Number.isFinite(input.grossRentTotal) ? Number(input.grossRentTotal.toFixed(2)) : 0;
  if (input.inwardHamaliAlreadySettled) {
    return { netStorageRent: gross, inwardHamaliAmount: 0, additionalHamaliAmount: 0, totalAmount: gross };
  }
  const totalHamali = calculateHamaliAmount(input.bags, input.hamaliRate);
  if (totalHamali <= 0) {
    return { netStorageRent: gross, inwardHamaliAmount: 0, additionalHamaliAmount: 0, totalAmount: gross };
  }
  const isInclusive = input.isRatesInclusiveOfHamali ?? true;
  if (isInclusive && input.hasBilledStoragePeriod && gross > 0) {
    const embedded = Number(Math.min(gross, totalHamali).toFixed(2));
    return {
      netStorageRent: Number((gross - embedded).toFixed(2)),
      inwardHamaliAmount: embedded,
      additionalHamaliAmount: 0,
      totalAmount: gross,
    };
  }
  return {
    netStorageRent: gross,
    inwardHamaliAmount: totalHamali,
    additionalHamaliAmount: totalHamali,
    totalAmount: Number((gross + totalHamali).toFixed(2)),
  };
}

/**
 * Separates a pre-multiplied inward Hamali share from a gross storage charge
 * when storage rates already include one-time inward Hamali.
 */
export function resolveInclusiveNetStorageRent(
  grossRentTotal: number,
  hamaliShare: number,
  isHamaliIncluded: boolean,
): number {
  const gross = Number.isFinite(grossRentTotal) ? Number(grossRentTotal.toFixed(2)) : 0;
  const share = Number.isFinite(hamaliShare) && hamaliShare > 0 ? Number(hamaliShare.toFixed(2)) : 0;
  if (!isHamaliIncluded || gross <= 0 || share <= 0) {
    return gross;
  }
  return Number(Math.max(0, gross - Math.min(gross, share)).toFixed(2));
}
