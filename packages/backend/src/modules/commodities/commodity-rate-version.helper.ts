import type { ClientSession } from 'mongoose';
import {
  deriveNetStorageRate,
  resolveCommodityRateAtDate,
  resolveControllerRentType,
  toKolkataDateParts,
  type ExtensionPeriod,
  type RentType,
  type Role,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../database/models/commodity.model.js';
import {
  CommodityRateModel,
  type CommodityRateDoc,
  type CommodityRateVersionEntry,
} from '../../database/models/commodity-rate.model.js';
import { auditService } from '../audit/audit.service.js';
import { toEqId } from '../../utils/query-sanitizer.js';

export interface CommodityAuditActor {
  userId?: string;
  username?: string;
  userRole?: Role | 'SYSTEM';
  ipAddress?: string;
  userAgent?: string;
}

export async function logCommodityAudit(params: {
  actor?: CommodityAuditActor;
  resource: 'commodity' | 'commodity-rate';
  resourceId: string;
  details: Record<string, unknown>;
}): Promise<void> {
  await auditService.log({
    eventType: 'SETTINGS_UPDATED',
    severity: 'INFO',
    userId: params.actor?.userId ?? 'system',
    username: params.actor?.username,
    userRole: params.actor?.userRole ?? 'SYSTEM',
    ipAddress: params.actor?.ipAddress,
    userAgent: params.actor?.userAgent,
    resource: params.resource,
    resourceId: params.resourceId,
    details: params.details,
  });
}

export interface HistoryTransitionInput {
  existing: CommodityRateDoc | null | undefined;
  nextSmallRate: number;
  nextBigRate: number;
  nextHamaliSnapshot: number;
  nextEffectiveFrom?: Date;
  nextIsActive?: boolean;
  forceHamaliRevision?: boolean;
}

export interface HistoryTransitionResult {
  unchanged: boolean; smallRate: number; bigRate: number; hamaliSnapshot: number | null;
  effectiveFrom?: Date; rateHistory: CommodityRateVersionEntry[];
}

export function isRateUpdateUnchanged(input: HistoryTransitionInput): boolean {
  const { existing, nextSmallRate, nextBigRate, nextHamaliSnapshot, nextEffectiveFrom, nextIsActive, forceHamaliRevision } = input;
  if (!existing) return false;
  const activeMatch = (nextIsActive ?? true) === existing.isActive;
  const hamaliMatch = forceHamaliRevision
    ? existing.hamaliSnapshot === nextHamaliSnapshot
    : (existing.hamaliSnapshot == null || existing.hamaliSnapshot === nextHamaliSnapshot);
  const ratesMatch = existing.smallRate === nextSmallRate && existing.bigRate === nextBigRate;
  if (!ratesMatch || !activeMatch || !hamaliMatch) return false;
  if (!nextEffectiveFrom) return true;
  if (!existing.effectiveFrom) return false;
  return new Date(existing.effectiveFrom).getTime() === nextEffectiveFrom.getTime();
}

/**
 * Resolves a rate mutation with genuine no-op preservation, immutable `version` IDs,
 * and chronological interval ordering without inventing `createdAt` or `Date.now()` fallbacks.
 */
export function buildRateHistoryTransition(input: HistoryTransitionInput): HistoryTransitionResult {
  const { existing, nextSmallRate, nextBigRate, nextHamaliSnapshot, nextEffectiveFrom } = input;
  if (!existing) {
    return {
      unchanged: false, smallRate: nextSmallRate, bigRate: nextBigRate,
      hamaliSnapshot: nextHamaliSnapshot, effectiveFrom: nextEffectiveFrom ?? new Date(), rateHistory: [],
    };
  }
  const prevHistory = (existing.rateHistory ?? []).map((h) => ({
    version: h.version, smallRate: h.smallRate, bigRate: h.bigRate,
    hamaliRate: h.hamaliRate ?? null, effectiveFrom: new Date(h.effectiveFrom),
    effectiveTo: h.effectiveTo ? new Date(h.effectiveTo) : null,
  }));
  if (isRateUpdateUnchanged(input)) {
    return {
      unchanged: true, smallRate: existing.smallRate, bigRate: existing.bigRate,
      hamaliSnapshot: existing.hamaliSnapshot ?? null,
      effectiveFrom: existing.effectiveFrom ? new Date(existing.effectiveFrom) : undefined, rateHistory: prevHistory,
    };
  }
  const targetFrom = nextEffectiveFrom ?? new Date();
  if (Number.isNaN(targetFrom.getTime())) throw new Error('Invalid rate effectiveFrom date');
  for (const h of prevHistory) {
    if (h.effectiveFrom.getTime() === targetFrom.getTime()) {
      throw new Error(`Duplicate commodity rate version for effective date '${toKolkataDateParts(targetFrom)?.ymd}'`);
    }
    if (h.effectiveTo && h.effectiveFrom.getTime() >= h.effectiveTo.getTime()) {
      throw new Error('Inverted rate interval detected in rateHistory');
    }
  }
  // Amending the currently active boundary keeps its interval clean without creating a 0-length duplicate.
  if (existing.effectiveFrom && new Date(existing.effectiveFrom).getTime() === targetFrom.getTime()) {
    return {
      unchanged: false, smallRate: nextSmallRate, bigRate: nextBigRate,
      hamaliSnapshot: nextHamaliSnapshot, effectiveFrom: targetFrom, rateHistory: prevHistory,
    };
  }
  const nextVer = prevHistory.reduce((m, e) => Math.max(m, e.version ?? 0), 0) + 1;
  const slots = prevHistory.map((h) => ({
    version: h.version, smallRate: h.smallRate, bigRate: h.bigRate, hamaliRate: h.hamaliRate, effectiveFrom: h.effectiveFrom,
  }));
  if (existing.effectiveFrom) {
    slots.push({
      version: nextVer, smallRate: existing.smallRate, bigRate: existing.bigRate,
      hamaliRate: existing.hamaliSnapshot ?? null, effectiveFrom: new Date(existing.effectiveFrom),
    });
  }
  slots.push({
    version: existing.effectiveFrom ? nextVer + 1 : nextVer,
    smallRate: nextSmallRate, bigRate: nextBigRate, hamaliRate: nextHamaliSnapshot, effectiveFrom: targetFrom,
  });
  slots.sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
  const head = slots[slots.length - 1];
  const historyOut: CommodityRateVersionEntry[] = slots.slice(0, -1).map((s, idx) => ({
    version: s.version, smallRate: s.smallRate, bigRate: s.bigRate,
    hamaliRate: s.hamaliRate, effectiveFrom: s.effectiveFrom, effectiveTo: slots[idx + 1].effectiveFrom,
  }));
  return {
    unchanged: false, smallRate: head.smallRate, bigRate: head.bigRate,
    hamaliSnapshot: head.hamaliRate, effectiveFrom: head.effectiveFrom, rateHistory: historyOut,
  };
}

/**
 * Synchronizes active CommodityRate snapshots atomically inside the caller session
 * when commodity master Hamali changes, without fabricating missing effectiveFrom dates.
 */
export async function recordCommodityHamaliRevision(
  commodityId: string,
  prevHamali: number,
  nextHamali: number,
  effectiveFrom: Date,
  session?: ClientSession,
): Promise<void> {
  if (prevHamali === nextHamali) return;
  const docs = await CommodityRateModel.find({ commodityId: toEqId(commodityId), isActive: true }, null, { session }).lean<CommodityRateDoc[]>().exec();
  for (const doc of docs) {
    if (doc.hamaliSnapshot === nextHamali) continue;
    const res = buildRateHistoryTransition({
      existing: doc,
      nextSmallRate: doc.smallRate,
      nextBigRate: doc.bigRate,
      nextHamaliSnapshot: nextHamali,
      nextEffectiveFrom: effectiveFrom,
      forceHamaliRevision: true,
    });
    if (!res.unchanged) {
      await CommodityRateModel.updateOne(
        { id: doc.id },
        {
          $set: {
            smallRate: res.smallRate,
            bigRate: res.bigRate,
            hamaliSnapshot: res.hamaliSnapshot,
            effectiveFrom: res.effectiveFrom,
            rateHistory: res.rateHistory,
          },
        },
        { session },
      ).exec();
    }
  }
}

/** Resolves the effective CommodityRate version (and boundary hamaliSnapshot) on `asOfDate`. */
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
