import {
  calculateMonthlyOccupancy,
  calculateSeasonalOccupancy,
  deriveBagPrice,
  resolveEffectiveGrnRentType,
  shouldEvaluateSeasonalBreakdown,
  toKolkataDateParts,
  type GrnMovementHistory,
  type GrnOccupancyRentSummary,
  type MovementSnapshot,
  type RentType,
  type SeasonalOccupancySummary,
} from '@cold-storage/contracts';
import { GrnModel, type GrnDoc } from '../../database/models/grn.model.js';
import { getGrnMovementHistory } from './grn-movement-history.js';

function resolveOccupancyInputs(grn: GrnDoc, history: GrnMovementHistory) {
  const effectiveBagRate =
    grn.bagPrice ??
    deriveBagPrice({
      rentType: grn.rentType,
      bags: grn.bags,
      bagPrice: grn.bagPrice,
      smallBagPrice: grn.smallBagPrice,
      bigBagPrice: grn.bigBagPrice,
      rentMonths: grn.rentMonths,
      rentAmount: grn.rentAmount,
    }) ??
    0;
  const movementSnapshots: MovementSnapshot[] = [];
  for (const e of history.entries) {
    if (e.type !== 'INWARD') {
      movementSnapshots.push({
        date: e.date,
        type: e.type,
        deliveredBags: e.deliveredBags,
        closingBags: e.closingBags,
      });
    }
  }
  return { effectiveBagRate, movementSnapshots };
}

/** Pure monthly occupancy-rent derivation from an already-loaded GRN + movement history. */
export function computeMonthlyOccupancyFromHistory(
  grn: GrnDoc,
  history: GrnMovementHistory,
  options?: { asOfDate?: Date },
): GrnOccupancyRentSummary {
  const { effectiveBagRate, movementSnapshots } = resolveOccupancyInputs(grn, history);
  const targetAsOf = options?.asOfDate ?? new Date();
  const isTransitioned = shouldEvaluateSeasonalBreakdown({
    rentType: grn.rentType as RentType,
    inwardDate: grn.date,
    asOfDate: targetAsOf,
  });
  const inParts = toKolkataDateParts(grn.date);
  const marchFirst = inParts
    ? new Date(`${inParts.year}-03-01T00:00:00+05:30`)
    : new Date(new Date(grn.date).getFullYear(), 2, 1);
  const effectiveAsOf = isTransitioned && grn.rentType === 'Monthly'
    ? options?.asOfDate && options.asOfDate < marchFirst
      ? options.asOfDate
      : marchFirst
    : options?.asOfDate;

  const periods = calculateMonthlyOccupancy({
    grnId: grn.id,
    grnNumber: grn.grnNumber,
    inwardDate: grn.date,
    totalBags: grn.bags,
    bagRate: effectiveBagRate,
    movements: movementSnapshots,
    asOfDate: effectiveAsOf,
  });

  const totalOccupancyCharge = Number(
    periods.reduce((sum, p) => sum + p.calculatedCharge, 0).toFixed(2),
  );

  return {
    grnId: grn.id,
    facilityId: grn.facilityId,
    grnNumber: grn.grnNumber,
    rentType: resolveEffectiveGrnRentType({
      rentType: grn.rentType as RentType,
      inwardDate: grn.date,
      asOfDate: targetAsOf,
    }),
    totalInwardBags: grn.bags,
    currentRemainingBags: history.currentClosingBags,
    bagRate: effectiveBagRate,
    totalOccupancyCharge,
    periods,
  };
}

/** Pure seasonal occupancy-rent derivation from an already-loaded GRN + movement history. */
export function computeSeasonalOccupancyFromHistory(
  grn: GrnDoc,
  history: GrnMovementHistory,
  options?: { seasonName?: string; seasonStart?: Date; seasonEnd?: Date },
): SeasonalOccupancySummary {
  const { effectiveBagRate, movementSnapshots } = resolveOccupancyInputs(grn, history);
  return calculateSeasonalOccupancy({
    grnId: grn.id,
    facilityId: grn.facilityId,
    grnNumber: grn.grnNumber,
    inwardDate: grn.date,
    totalBags: grn.bags,
    bagRate: effectiveBagRate,
    movements: movementSnapshots,
    seasonName: options?.seasonName,
    seasonStart: options?.seasonStart,
    seasonEnd: options?.seasonEnd,
  });
}

const OCCUPANCY_GRN_FIELDS =
  'id facilityId grnNumber rentType date bags bagPrice smallBagPrice bigBagPrice rentMonths rentAmount';

/** Canonical service for calculating monthly occupancy-based rent. */
export async function calculateGrnMonthlyOccupancyRent(
  facilityId: string,
  grnId: string,
  options?: { asOfDate?: Date },
): Promise<GrnOccupancyRentSummary | null> {
  const [grn, history] = await Promise.all([
    GrnModel.findOne({ id: grnId, facilityId }).select(OCCUPANCY_GRN_FIELDS).lean<GrnDoc>().exec(),
    getGrnMovementHistory(facilityId, grnId),
  ]);
  if (!grn || !history) return null;
  return computeMonthlyOccupancyFromHistory(grn, history, options);
}

/** Canonical service for calculating seasonal occupancy-based rent. */
export async function calculateGrnSeasonalOccupancyRent(
  facilityId: string,
  grnId: string,
  options?: { seasonName?: string; seasonStart?: Date; seasonEnd?: Date },
): Promise<SeasonalOccupancySummary | null> {
  const [grn, history] = await Promise.all([
    GrnModel.findOne({ id: grnId, facilityId }).select(OCCUPANCY_GRN_FIELDS).lean<GrnDoc>().exec(),
    getGrnMovementHistory(facilityId, grnId),
  ]);
  if (!grn || !history) return null;
  return computeSeasonalOccupancyFromHistory(grn, history, options);
}

