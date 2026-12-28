import { randomUUID } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import {
  calculateRentAmount,
  commodityRateSchema,
  resolveControllerRentType,
  validateSubscriptionRateAboveHamali,
  type BagType,
  type CommodityRate,
  type RentType,
  type UpsertCommodityRateInput,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../database/models/commodity.model.js';
import { CommodityRateModel, type CommodityRateDoc } from '../../database/models/commodity-rate.model.js';
import { runInTransaction } from '../common/mongo-retry.helper.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import {
  buildRateHistoryTransition, logCommodityAudit, resolveRateSnapshotAtDate, type CommodityAuditActor,
} from './commodity-rate-version.helper.js';

export interface SubmittedRateAgreement {
  bagType?: BagType | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  bagPrice?: number | null;
  rentAmount?: number | null;
  bags?: number | null;
  smallBags?: number | null;
  bigBags?: number | null;
  rentMonths?: number | null;
}

export interface RateValidationOptions {
  /**
   * Fail closed when true: a configured pair requires submitted rates (B4).
   * False preserves the legacy path (unconfigured commodities, CSV imports
   * pending an approved compatibility policy). Always explicit per caller.
   */
  requireRates: boolean;
}

const assertRateVersion = (commodityName: string, docs: Array<{ updatedAt?: Date }>, expected?: Date, required?: boolean) => {
  if (expected) {
    const maxTs = docs.reduce((m, d) => Math.max(m, d.updatedAt ? new Date(d.updatedAt).getTime() : 0), 0);
    if (docs.length === 0 || maxTs !== expected.getTime()) {
      throw new Error(`Rates for '${commodityName}' were modified concurrently. Reload and retry.`);
    }
  } else if (required && docs.length > 0) {
    throw new Error(`Rates for '${commodityName}' already exist or were modified concurrently. Reload and retry.`);
  }
};

const rateMismatch = (commodityId: string, rentType: RentType, detail: string): Error =>
  new Error(`Submitted rates do not match the active ${rentType} controller rate for commodity '${commodityId}': ${detail}`);

export class CommodityRateService {
  /**
   * Creates or replaces the authoritative rate row for one
   * (commodity, rent type) pair. Seasonal and monthly rows are independent:
   * updating one never touches the other. Never reprices history — stored
   * GRN obligations and payments are untouched; only future validations and
   * finalizations read the new row.
   */
  public async upsertRate(
    input: UpsertCommodityRateInput, actor?: CommodityAuditActor, opts?: { requireExpectedUpdatedAt?: boolean },
  ): Promise<CommodityRate> {
    const out = await runInTransaction(async (session) => {
      const commodity = await CommodityModel.findOne({ id: toEqId(input.commodityId) }, null, { session }).lean().exec();
      if (!commodity) throw new Error(`Commodity '${input.commodityId}' not found`);
      const hamaliRate = commodity.isHamaliApplicable ? (commodity.hamaliRate ?? 0) : 0;
      if (
        validateSubscriptionRateAboveHamali(input.smallRate, hamaliRate, `Submitted ${input.rentType} small rate`) ||
        validateSubscriptionRateAboveHamali(input.bigRate, hamaliRate, `Submitted ${input.rentType} big rate`)
      ) {
        throw new Error(`Submitted ${input.rentType} rates (Small ₹${input.smallRate}, Big ₹${input.bigRate}) must exceed the Hamali rate of ₹${hamaliRate}/bag for commodity '${commodity.name}'`);
      }
      return this.upsertRateInSession(input, commodity.name, hamaliRate, input.expectedUpdatedAt, session, opts?.requireExpectedUpdatedAt);
    });
    if (out.changed) {
      await logCommodityAudit({
        actor, resource: 'commodity-rate', resourceId: out.entity.id,
        details: { action: 'COMMODITY_RATE_UPSERTED', commodityId: input.commodityId, commodityName: out.commodityName, before: out.before, after: out.entity },
      });
    }
    return out.entity;
  }

  private async upsertRateInSession(
    input: UpsertCommodityRateInput, commodityName: string, hamaliRate: number,
    expectedUpdatedAt: Date | undefined, session: ClientSession, requireExpectedUpdatedAt?: boolean,
  ): Promise<{ entity: CommodityRate; changed: boolean; commodityName: string; before: CommodityRate | null }> {
    const existing = await CommodityRateModel.findOne(
      { commodityId: toEqId(input.commodityId), rentType: toEqId(input.rentType) }, null, { session },
    ).lean<CommodityRateDoc>().exec();
    assertRateVersion(commodityName, existing ? [existing] : [], expectedUpdatedAt, requireExpectedUpdatedAt);
    const res = buildRateHistoryTransition({
      existing, nextSmallRate: input.smallRate, nextBigRate: input.bigRate,
      nextHamaliSnapshot: hamaliRate, nextEffectiveFrom: input.effectiveFrom, nextIsActive: input.isActive,
    });
    if (res.unchanged && existing) {
      const entity = this.toEntity(existing);
      return { entity, changed: false, commodityName, before: entity };
    }
    const update: Partial<CommodityRateDoc> = {
      smallRate: res.smallRate, bigRate: res.bigRate, hamaliSnapshot: res.hamaliSnapshot,
      effectiveFrom: res.effectiveFrom, rateHistory: res.rateHistory, isActive: input.isActive ?? true,
    };
    if (input.hamaliRate !== undefined && input.hamaliRate !== null) update.hamaliRate = input.hamaliRate;
    const doc = await CommodityRateModel.findOneAndUpdate(
      { commodityId: toEqId(input.commodityId), rentType: toEqId(input.rentType) },
      { $set: update, $setOnInsert: { id: `crt-${randomUUID()}`, commodityId: input.commodityId, rentType: input.rentType } },
      { new: true, upsert: true, session },
    ).lean<CommodityRateDoc>().exec();
    return { entity: this.toEntity(doc!), changed: true, commodityName, before: existing ? this.toEntity(existing) : null };
  }

  /** Active authoritative row for one (commodity, rent type) pair, if any. */
  public async getRate(commodityId: string, rentType: RentType): Promise<CommodityRate | null> {
    const controllerType = resolveControllerRentType(rentType);
    const doc = await CommodityRateModel.findOne({ commodityId: toEqId(commodityId), rentType: toEqId(controllerType), isActive: true }).lean<CommodityRateDoc>().exec();
    return doc ? this.toEntity(doc) : null;
  }

  /** All rate rows (active and inactive) for one commodity. */
  public async listRates(commodityId: string): Promise<CommodityRate[]> {
    const docs = await CommodityRateModel.find({ commodityId })
      .sort({ rentType: 1 })
      .lean<CommodityRateDoc[]>()
      .exec();
    return docs.map((d) => this.toEntity(d));
  }

  /**
   * Period pair for finalization: the active controller row for the period
   * kind (SEASON → Seasonal, JANUARY/FEBRUARY → Monthly), else the legacy
   * single rate mapped to both sides when it is positive, else null.
   * Legacy fallback keeps unconfigured commodities billing exactly as before.
   */
  public async resolvePeriodPair(
    commodityId: string,
    period: 'SEASON' | 'JANUARY' | 'FEBRUARY',
    legacySingleRate: number | null,
    asOfDate?: Date,
  ): Promise<{ smallRate: number; bigRate: number; hamaliRate: number | null } | null> {
    const rentType: RentType = period === 'SEASON' ? 'Seasonal' : 'Monthly';
    const rate = asOfDate
      ? await resolveRateSnapshotAtDate(commodityId, rentType, asOfDate)
      : await this.getRate(commodityId, rentType);
    if (rate) {
      const hamali = 'hamaliSnapshot' in rate ? (rate.hamaliSnapshot ?? null) : ('hamaliRate' in rate ? (rate.hamaliRate ?? null) : null);
      return { smallRate: rate.smallRate, bigRate: rate.bigRate, hamaliRate: hamali };
    }
    if (typeof legacySingleRate === 'number' && legacySingleRate > 0) {
      return { smallRate: legacySingleRate, bigRate: legacySingleRate, hamaliRate: null };
    }
    return null;
  }

  /** Enforces controller authority on submitted GRN agreed rates when active row exists. */
  public async validateSubmittedRates(
    commodityId: string,
    rentType: RentType,
    submitted: SubmittedRateAgreement,
    opts: RateValidationOptions,
  ): Promise<void> {
    const rate = await this.getRate(commodityId, rentType);
    if (!rate) return;
    const norm = (n: number) => Number(n.toFixed(2));
    const useSplit = submitted.bagType === 'S+B' || submitted.bagType === 'S/B';
    const singleSide = submitted.bagType === 'B' ? rate.bigRate : rate.smallRate;
    const hasAnyRate =
      submitted.smallBagPrice != null || submitted.bigBagPrice != null || submitted.bagPrice != null;
    if (!opts.requireRates && !hasAnyRate) return;
    if (opts.requireRates && !hasAnyRate) {
      throw rateMismatch(commodityId, rentType, `no bag rates submitted (Small ₹${rate.smallRate}, Big ₹${rate.bigRate} required)`);
    }
    if (useSplit && (submitted.smallBagPrice == null || submitted.bigBagPrice == null)) {
      throw rateMismatch(commodityId, rentType, `${submitted.bagType} requires both Small and Big bag rates`);
    }
    const mismatch =
      (submitted.smallBagPrice != null && norm(submitted.smallBagPrice) !== norm(rate.smallRate)) ||
      (submitted.bigBagPrice != null && norm(submitted.bigBagPrice) !== norm(rate.bigRate)) ||
      (submitted.bagPrice != null && !useSplit && norm(submitted.bagPrice) !== norm(singleSide));
    if (mismatch) throw rateMismatch(commodityId, rentType, `Small ₹${rate.smallRate}, Big ₹${rate.bigRate} required`);
    if (
      submitted.rentAmount != null && submitted.rentAmount > 0 && submitted.bags != null && submitted.bags > 0 &&
      (!useSplit || (submitted.smallBags != null && submitted.bigBags != null))
    ) {
      const expected = calculateRentAmount({
        rentType, bags: submitted.bags, bagType: submitted.bagType ?? undefined,
        smallBags: submitted.smallBags, bigBags: submitted.bigBags,
        smallBagPrice: useSplit ? rate.smallRate : undefined, bigBagPrice: useSplit ? rate.bigRate : undefined,
        bagPrice: useSplit ? undefined : singleSide, rentMonths: submitted.rentMonths,
      });
      if (Math.abs(norm(submitted.rentAmount) - expected) > 0.01) {
        throw rateMismatch(commodityId, rentType, `rent amount ₹${submitted.rentAmount} contradicts the derived ₹${expected}`);
      }
    }
  }

  public toEntity(doc: CommodityRateDoc | CommodityRate): CommodityRate {
    return commodityRateSchema.parse({
      id: doc.id, commodityId: doc.commodityId, rentType: doc.rentType,
      smallRate: doc.smallRate, bigRate: doc.bigRate, hamaliRate: doc.hamaliRate ?? 0,
      hamaliSnapshot: doc.hamaliSnapshot ?? null, isActive: doc.isActive,
      effectiveFrom: doc.effectiveFrom ? new Date(doc.effectiveFrom) : undefined,
      rateHistory: doc.rateHistory?.map((h) => ({ ...h, effectiveTo: h.effectiveTo ?? undefined })),
      createdAt: doc.createdAt ? new Date(doc.createdAt) : undefined,
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt) : undefined,
    });
  }

  /** Atomic transactional batch upsert (F2): genuine no-op when unchanged; rejects concurrent stale writes. */
  public async upsertRateBatch(
    commodityId: string, rows: UpsertCommodityRateInput[], actor?: CommodityAuditActor,
    expectedUpdatedAt?: Date, opts?: { requireExpectedUpdatedAt?: boolean },
  ): Promise<CommodityRate[]> {
    const out = await runInTransaction(async (session) => {
      const commodity = await CommodityModel.findOne({ id: toEqId(commodityId) }, null, { session }).lean().exec();
      if (!commodity) throw new Error(`Commodity '${commodityId}' not found`);
      const hamaliRate = commodity.isHamaliApplicable ? (commodity.hamaliRate ?? 0) : 0;
      for (const r of rows) {
        if (validateSubscriptionRateAboveHamali(r.smallRate, hamaliRate) || validateSubscriptionRateAboveHamali(r.bigRate, hamaliRate)) {
          throw new Error(`Submitted ${r.rentType} rates must exceed Hamali ₹${hamaliRate}/bag`);
        }
      }
      const docs = await CommodityRateModel.find({ commodityId: toEqId(commodityId) }, { updatedAt: 1 }, { session }).lean().exec();
      assertRateVersion(commodity.name, docs, expectedUpdatedAt, opts?.requireExpectedUpdatedAt);
      const results = [];
      for (const r of rows) {
        results.push(await this.upsertRateInSession({ ...r, commodityId }, commodity.name, hamaliRate, r.expectedUpdatedAt, session));
      }
      return results;
    });
    const changed = out.filter((r) => r.changed);
    if (changed.length > 0) {
      await logCommodityAudit({
        actor, resource: 'commodity-rate', resourceId: commodityId,
        details: {
          action: 'COMMODITY_RATE_BATCH_UPDATED', commodityId, commodityName: changed[0].commodityName,
          changes: changed.map((c) => ({ rentType: c.entity.rentType, before: c.before, after: c.entity })),
        },
      });
    }
    return out.map((r) => r.entity);
  }
}

export const commodityRateService = new CommodityRateService();
