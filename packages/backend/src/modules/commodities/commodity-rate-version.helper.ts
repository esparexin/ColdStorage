import {
  deriveNetStorageRate,
  resolveCommodityRateAtDate,
  resolveControllerRentType,
  type ExtensionPeriod,
  type RentType,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../database/models/commodity.model.js';
import {
  CommodityRateModel,
  type CommodityRateDoc,
  type CommodityRateVersionEntry,
} from '../../database/models/commodity-rate.model.js';
import { toEqId } from '../../utils/query-sanitizer.js';

export interface HistoryTransitionInput {
  existing: CommodityRateDoc | null | undefined;
  nextSmallRate: number;
  nextBigRate: number;
  nextHamaliSnapshot: number;
  nextEffectiveFrom: Date;
}

/**
 * Appends the superseded active rate snapshot into `rateHistory` whenever rent
 * or hamali rates change, keeping historical renewal boundary lookups intact.
 */
export function buildRateHistoryTransition(input: HistoryTransitionInput): {
  effectiveFrom: Date;
  rateHistory: CommodityRateVersionEntry[];
} {
  const { existing, nextSmallRate, nextBigRate, nextHamaliSnapshot, nextEffectiveFrom } = input;
  if (!existing) {
    return { effectiveFrom: nextEffectiveFrom, rateHistory: [] };
  }
  const prevHistory = existing.rateHistory ? [...existing.rateHistory] : [];
  const prevHamali = existing.hamaliSnapshot ?? null;
  const changed =
    existing.smallRate !== nextSmallRate ||
    existing.bigRate !== nextBigRate ||
    (prevHamali !== null && prevHamali !== nextHamaliSnapshot);

  if (!changed) {
    return {
      effectiveFrom: existing.effectiveFrom ?? nextEffectiveFrom,
      rateHistory: prevHistory,
    };
  }

  const prevEffective = existing.effectiveFrom ?? existing.createdAt ?? nextEffectiveFrom;
  prevHistory.push({
    version: prevHistory.length + 1,
    smallRate: existing.smallRate,
    bigRate: existing.bigRate,
    hamaliRate: prevHamali ?? nextHamaliSnapshot,
    effectiveFrom: prevEffective,
    effectiveTo: nextEffectiveFrom,
  });

  return { effectiveFrom: nextEffectiveFrom, rateHistory: prevHistory };
}

/**
 * Synchronizes active CommodityRate documents when the commodity master's
 * applicable Hamali rate changes, archiving the prior Hamali rate into history.
 */
export async function recordCommodityHamaliRevision(
  commodityId: string,
  prevHamali: number,
  nextHamali: number,
  effectiveFrom: Date,
): Promise<void> {
  const docs = await CommodityRateModel.find({ commodityId: toEqId(commodityId), isActive: true }).exec();
  for (const doc of docs) {
    const prevHistory = doc.rateHistory ? [...doc.rateHistory] : [];
    const prevEffective = doc.effectiveFrom ?? doc.createdAt ?? effectiveFrom;
    const recordedPrevHamali = doc.hamaliSnapshot ?? prevHamali;
    prevHistory.push({
      version: prevHistory.length + 1,
      smallRate: doc.smallRate,
      bigRate: doc.bigRate,
      hamaliRate: recordedPrevHamali,
      effectiveFrom: prevEffective,
      effectiveTo: effectiveFrom,
    });
    doc.hamaliSnapshot = nextHamali;
    doc.effectiveFrom = effectiveFrom;
    doc.rateHistory = prevHistory;
    await doc.save();
  }
}

/**
 * Resolves the effective CommodityRate version (and boundary hamaliSnapshot) on
 * `asOfDate` for one `(commodityId, rentType)` pair.
 */
export async function resolveRateSnapshotAtDate(
  commodityId: string,
  rentType: RentType,
  asOfDate: Date,
): Promise<{ smallRate: number; bigRate: number; hamaliRate: number | null } | null> {
  const controllerType = resolveControllerRentType(rentType);
  const doc = await CommodityRateModel.findOne({
    commodityId: toEqId(commodityId),
    rentType: toEqId(controllerType),
    isActive: true,
  })
    .lean<CommodityRateDoc>()
    .exec();
  return resolveCommodityRateAtDate(doc, asOfDate);
}

/** Restores CommodityRate snapshots when a batch upsert fails mid-way. */
export async function rollbackRateBatchSnapshots(
  commodityId: string,
  snapshots: Array<Pick<CommodityRateDoc, 'rentType' | 'smallRate' | 'bigRate' | 'hamaliRate' | 'hamaliSnapshot' | 'effectiveFrom' | 'rateHistory' | 'isActive'>>,
  submittedRentTypes: string[],
): Promise<void> {
  for (const snap of snapshots) {
    await CommodityRateModel.findOneAndUpdate(
      { commodityId, rentType: snap.rentType },
      {
        $set: {
          smallRate: snap.smallRate,
          bigRate: snap.bigRate,
          hamaliRate: snap.hamaliRate ?? 0,
          hamaliSnapshot: snap.hamaliSnapshot ?? null,
          effectiveFrom: snap.effectiveFrom,
          rateHistory: snap.rateHistory ?? [],
          isActive: snap.isActive,
        },
      },
    ).exec();
  }
  for (const rentType of submittedRentTypes) {
    if (!snapshots.some((s) => (s.rentType as string) === rentType)) {
      await CommodityRateModel.deleteOne({ commodityId, rentType }).exec();
    }
  }
}

/**
 * Resolves the boundary-effective small/big rate pair for a RentExtension period
 * (`SEASON`, `JANUARY`, `FEBRUARY`) at `snapshotDate`, deducting boundary-effective
 * Hamali on renewal `SEASON`s when priced from a Hamali-inclusive controller rate.
 */
export async function resolveBoundaryExtensionPair(input: {
  commodityId: string;
  period: ExtensionPeriod;
  snapshotDate: Date;
  legacySingleRate: number | null;
  fallbackPair?: { smallRate: number; bigRate: number } | null;
  isRatesInclusiveOfHamali?: boolean;
  deductHamali?: boolean;
}): Promise<{ smallRate: number; bigRate: number } | null> {
  const rentType: RentType = input.period === 'SEASON' ? 'Seasonal' : 'Monthly';
  const [rateDoc, seasonalDoc, commodity] = await Promise.all([
    CommodityRateModel.findOne({ commodityId: toEqId(input.commodityId), rentType, isActive: true })
      .lean<CommodityRateDoc>()
      .exec(),
    rentType === 'Monthly'
      ? CommodityRateModel.findOne({ commodityId: toEqId(input.commodityId), rentType: 'Seasonal', isActive: true })
          .lean<CommodityRateDoc>()
          .exec()
      : Promise.resolve(null),
    CommodityModel.findOne({ id: toEqId(input.commodityId) }).lean().exec(),
  ]);
  const resolved = resolveCommodityRateAtDate(rateDoc, input.snapshotDate);
  if (rateDoc && !resolved) return null;
  const seasonalResolved = seasonalDoc ? resolveCommodityRateAtDate(seasonalDoc, input.snapshotDate) : null;
  const boundaryHamali = (input.deductHamali ?? true) && (input.isRatesInclusiveOfHamali ?? true) && commodity?.isHamaliApplicable
    ? (resolved?.hamaliRate ?? seasonalResolved?.hamaliRate ?? commodity.hamaliRate ?? 0)
    : 0;
  const applyNet = (s: number, b: number) => boundaryHamali > 0
    ? { smallRate: deriveNetStorageRate(s, boundaryHamali), bigRate: deriveNetStorageRate(b, boundaryHamali) }
    : { smallRate: s, bigRate: b };

  if (resolved) return applyNet(resolved.smallRate, resolved.bigRate);
  if (typeof input.legacySingleRate === 'number' && input.legacySingleRate > 0) {
    return applyNet(input.legacySingleRate, input.legacySingleRate);
  }
  if (input.fallbackPair && (input.fallbackPair.smallRate > 0 || input.fallbackPair.bigRate > 0)) {
    return applyNet(input.fallbackPair.smallRate, input.fallbackPair.bigRate);
  }
  return null;
}
