import { randomUUID } from 'node:crypto';
import {
  commoditySchema,
  validateSubscriptionRateAboveHamali,
  type Commodity,
  type CommodityRate,
  type CreateCommodityInput,
  type UpdateCommodityInput,
} from '@cold-storage/contracts';
import { CommodityRateModel, type CommodityRateDoc } from '../../database/models/commodity-rate.model.js';
import { runInTransaction } from '../common/mongo-retry.helper.js';
import { commodityRateService } from './commodity-rate.service.js';
import { logCommodityAudit, recordCommodityHamaliRevision, type CommodityAuditActor } from './commodity-rate-version.helper.js';
import { CommodityModel } from '../../database/models/commodity.model.js';

/**
 * Enforces the rent-vs-hamali invariant when updating a commodity's Hamali settings:
 * active Seasonal per-bag rent rates must strictly exceed positive Hamali rates.
 */
export function assertHamaliBelowSeasonal(
  commodityName: string,
  hamaliRate: number,
  seasonalRate: Pick<CommodityRate, 'smallRate' | 'bigRate'> | null | undefined,
  rentLabel = 'Seasonal',
): void {
  if (!(hamaliRate > 0) || !seasonalRate) return;
  if (
    validateSubscriptionRateAboveHamali(seasonalRate.smallRate, hamaliRate) ||
    validateSubscriptionRateAboveHamali(seasonalRate.bigRate, hamaliRate)
  ) {
    throw new Error(
      `Hamali rate ₹${hamaliRate}/bag must be strictly less than active ${rentLabel} rates (Small ₹${seasonalRate.smallRate}, Big ₹${seasonalRate.bigRate}) for commodity '${commodityName}'`,
    );
  }
}

export class CommodityService {
  public async createCommodity(input: CreateCommodityInput, actor?: CommodityAuditActor): Promise<Commodity> {
    const name = input.name.trim();
    const normalizedName = name.toLowerCase();

    const existing = await CommodityModel.findOne({ normalizedName }).lean().exec();
    if (existing) {
      throw new Error(`Commodity with name '${name}' already exists`);
    }

    const isHamaliApplicable = input.isHamaliApplicable ?? (input.hamaliRate !== undefined && input.hamaliRate > 0);
    const hamaliRate = isHamaliApplicable ? (input.hamaliRate ?? 0) : 0;

    const id = `cmd-${randomUUID()}`;
    const doc = await CommodityModel.create({
      id,
      name,
      normalizedName,
      seasonDuration: input.seasonDuration ?? 'Seasonal',
      isHamaliApplicable,
      hamaliRate,
      isActive: input.isActive ?? true,
    });

    const entity = this.toEntity(doc);
    await logCommodityAudit({ actor, resource: 'commodity', resourceId: entity.id, details: { action: 'COMMODITY_CREATED', after: entity } });
    return entity;
  }

  public async getCommodityById(id: string): Promise<Commodity | null> {
    const doc = await CommodityModel.findOne({ id }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  /**
   * Lists commodities WITH their rate rows.
   *
   * The rates are included so a client rendering the commodities table needs a
   * single request. The previous contract had the screen issue one extra
   * `GET /api/commodities/:id/rates` per commodity in a Promise.all, turning one
   * page into 1 + N requests; every one of those also had to pass through the
   * 401-refresh path independently.
   */
  public async listCommodities(): Promise<Commodity[]> {
    const [docs, allRates] = await Promise.all([
      CommodityModel.find().sort({ name: 1 }).lean().exec(),
      CommodityRateModel.find().sort({ rentType: 1 }).lean<CommodityRateDoc[]>().exec(),
    ]);
    const ratesByCommodity = new Map<string, CommodityRate[]>();
    for (const doc of allRates) {
      const entity = commodityRateService.toEntity(doc);
      const existing = ratesByCommodity.get(entity.commodityId);
      if (existing) existing.push(entity);
      else ratesByCommodity.set(entity.commodityId, [entity]);
    }
    return docs.map((d) => commoditySchema.parse({ ...this.toEntity(d), rates: ratesByCommodity.get(d.id) ?? [] }));
  }

  public async updateCommodity(id: string, input: UpdateCommodityInput, actor?: CommodityAuditActor): Promise<Commodity | null> {
    const out = await runInTransaction(async (session) => {
      const existing = await CommodityModel.findOne({ id }, null, { session }).exec();
      if (!existing) return null;
      const before = this.toEntity(existing);
      const nextName = input.name ? input.name.trim() : existing.name;
      const nextNorm = nextName.toLowerCase();
      if (input.name && nextNorm !== existing.normalizedName) {
        const duplicate = await CommodityModel.findOne({ normalizedName: nextNorm, id: { $ne: id } }, null, { session }).lean().exec();
        if (duplicate) throw new Error(`Commodity with name '${nextName}' already exists`);
        existing.name = nextName;
        existing.normalizedName = nextNorm;
      }
      if (input.seasonDuration !== undefined) existing.seasonDuration = input.seasonDuration;
      const prevHamali = existing.isHamaliApplicable === false ? 0 : (existing.hamaliRate ?? 0);
      if (input.isHamaliApplicable !== undefined) {
        existing.isHamaliApplicable = input.isHamaliApplicable;
        if (!input.isHamaliApplicable) existing.hamaliRate = 0;
      }
      if (input.hamaliRate !== undefined && existing.isHamaliApplicable !== false) existing.hamaliRate = input.hamaliRate;
      const nextHamali = existing.isHamaliApplicable === false ? 0 : (existing.hamaliRate ?? 0);
      if ((input.isHamaliApplicable !== undefined || input.hamaliRate !== undefined) && nextHamali > 0) {
        const activeRates = await CommodityRateModel.find({ commodityId: id, isActive: true }, null, { session }).lean().exec();
        for (const r of activeRates) assertHamaliBelowSeasonal(existing.name, nextHamali, r, r.rentType);
      }
      if (input.isActive !== undefined) existing.isActive = input.isActive;

      const changed = before.name !== existing.name || before.seasonDuration !== (existing.seasonDuration ?? 'Seasonal') ||
        before.isHamaliApplicable !== (existing.isHamaliApplicable ?? false) || prevHamali !== nextHamali ||
        before.isActive !== existing.isActive;
      if (!changed) return { entity: before, changed: false, before };

      await existing.save({ session });
      if (nextHamali !== prevHamali) {
        await recordCommodityHamaliRevision(id, prevHamali, nextHamali, input.effectiveFrom ?? new Date(), session);
      }
      return { entity: this.toEntity(existing), changed: true, before };
    });

    if (!out) return null;
    if (out.changed) {
      await logCommodityAudit({ actor, resource: 'commodity', resourceId: id, details: { action: 'COMMODITY_UPDATED', before: out.before, after: out.entity } });
    }
    return out.entity;
  }

  private toEntity(doc: {
    id: string;
    name: string;
    seasonDuration?: 'Seasonal' | 'Seasonal_3M';
    isHamaliApplicable?: boolean;
    hamaliRate?: number;
    isActive: boolean;
    createdAt?: Date | null;
    updatedAt?: Date | null;
  }): Commodity {
    const isHamaliApplicable = doc.isHamaliApplicable ?? ((doc.hamaliRate ?? 0) > 0);
    return commoditySchema.parse({
      id: doc.id,
      name: doc.name,
      seasonDuration: doc.seasonDuration ?? 'Seasonal',
      isHamaliApplicable,
      hamaliRate: isHamaliApplicable ? (doc.hamaliRate ?? 0) : 0,
      isActive: doc.isActive,
      createdAt: doc.createdAt ? new Date(doc.createdAt) : undefined,
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt) : undefined,
    });
  }
}

export const commodityService = new CommodityService();
