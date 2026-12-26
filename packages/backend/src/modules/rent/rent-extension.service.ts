import { randomUUID } from 'node:crypto';
import {
  canCalculateAuthoritativeRent,
  hybridSubscriptions, isHybridBagCategory,
  extensionPeriodKey,
  extensionSnapshotDate,
  resolveExtensionFinalAmount,
  resolvePeriodEffectiveRate,
  resolveSeasonalElapsedPeriods,
  seasonYearForInwardDate, settledStoragePeriods,
  type BagType,
  type ExtensionPeriod,
  type FinalizeExtensionInput,
  type OverrideExtensionInput,
  type RentExtension,
} from '@cold-storage/contracts';
import { GrnModel } from '../../database/models/grn.model.js';
import { RentExtensionModel, type RentExtensionDoc } from '../../database/models/rent-extension.model.js';
import { auditService } from '../audit/audit.service.js';
import { readLedgerBalanceAsOf } from '../inventory/ledger-balance-asof.js';
import { resolveBoundaryExtensionPair } from '../commodities/commodity-rate-version.helper.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { runInTransaction } from '../common/mongo-retry.helper.js';
import { toExtensionEntity, rentExtensionRepository } from './rent-extension.repository.js';

export class RentExtensionService {
  /**
   * Finalize one recurring billing period (SEASON renewal or JANUARY/FEBRUARY
   * monthly) under the same Seasonal GRN.
   *
   * Idempotent per (facility, GRN, season year, period): the unique index bills
   * each period exactly once. The charge uses the period-start snapshot, so
   * later dispatches never change it. The original Grn.rentAmount is untouched.
   */
  public async finalizeExtension(
    facilityId: string,
    input: FinalizeExtensionInput,
    userId: string,
  ): Promise<RentExtension> {
    const grn = await GrnModel.findOne({ id: toEqId(input.grnId), facilityId: toEqId(facilityId) }).lean().exec();
    if (!grn) {
      throw new Error(`GRN '${input.grnId}' not found in facility '${facilityId}'`);
    }
    if (grn.rentType !== 'Seasonal') {
      // Seasonal_3M is intentionally excluded: months beyond the first three are
      // billed automatically at each outward delivery (calculate3MAdditionalMonths
      // in delivery-rent.helper), so no extension record is ever needed for 3M lots.
      throw new Error(
        `Seasonal extensions apply only to Seasonal GRNs (GRN '${grn.grnNumber}' is '${grn.rentType}'). ` +
          `Seasonal_3M lots bill extra months automatically at outward delivery; no extension applies.`,
      );
    }
    // Same GRN spans successive seasons: later season years are valid, earlier ones are not.
    // The origin season's seasonal rent already lives on Grn.rentAmount, so a
    // SEASON period is only valid for a subsequent season (no double-billing).
    const originSeason = seasonYearForInwardDate(grn.date);
    if (input.seasonYear < originSeason) {
      throw new Error(
        `GRN '${grn.grnNumber}' belongs to season ${originSeason}, not ${input.seasonYear}`,
      );
    }
    if (input.period === 'SEASON' && input.seasonYear === originSeason) {
      throw new Error(
        `Season ${originSeason} for GRN '${grn.grnNumber}' is already covered by its original seasonal rent`,
      );
    }

    const snapshotDate = extensionSnapshotDate(input.seasonYear, input.period);
    if (snapshotDate.getTime() > Date.now()) {
      throw new Error(
        `Cannot finalize ${input.period} for season ${input.seasonYear} before it begins`,
      );
    }

    try {
      const created = await runInTransaction<RentExtensionDoc>(async (session) => {
        const existing = await RentExtensionModel.findOne(
          { facilityId: toEqId(facilityId), grnId: grn.id, seasonYear: { $eq: Number(input.seasonYear) }, period: toEqId(input.period) },
          null,
          { session },
        )
          .lean<RentExtensionDoc>()
          .exec();
        if (existing) {
          return existing;
        }

        if (settledStoragePeriods(grn.date, grn.completedRentThrough).includes(extensionPeriodKey(input.seasonYear, input.period))) {
          throw new Error('Rent for this period was already billed on prior stock');
        }
        const snapshot = await readLedgerBalanceAsOf(facilityId, grn.id, snapshotDate, session);
        if (snapshot.total <= 0) {
          throw new Error(
            `No bags remained on ${input.period} snapshot for GRN '${grn.grnNumber}': no extension due`,
          );
        }

        // Period pair: controller rate for the period kind, else the legacy
        // single rate on both sides. S+B snapshots keep their split via SSOT.
        const firstEligibleKey = resolveSeasonalElapsedPeriods(grn.date, snapshotDate)[0]?.key;
        const periodKey = extensionPeriodKey(input.seasonYear, input.period);
        const isFirstEligible = (grn.hamaliAmount ?? 1) !== 0 && firstEligibleKey != null && periodKey === firstEligibleKey;
        const hybrid = isHybridBagCategory(grn.bagType) ? hybridSubscriptions(grn, snapshotDate) : null;
        const net = hybrid?.active?.net;
        if (hybrid && !net) throw new Error(hybrid.error);
        const pair = net ? { smallRate: net, bigRate: net } : await resolveBoundaryExtensionPair({
          commodityId: grn.commodityId, period: input.period, snapshotDate,
          legacySingleRate: grn.bagPrice ?? null, deductHamali: !isFirstEligible,
        });
        if (!pair) throw new Error(`Cannot price the ${input.period} extension for GRN '${grn.grnNumber}': no bag rate`);
        const authCheck = canCalculateAuthoritativeRent({
          bagType: grn.bagType as BagType, bags: snapshot.total,
          smallBags: snapshot.smallBags, bigBags: snapshot.bigBags, isCompositionVerified: grn.isCompositionVerified,
          bagPrice: grn.bagPrice ?? null, smallBagPrice: grn.smallBagPrice ?? pair.smallRate, bigBagPrice: grn.bigBagPrice ?? pair.bigRate,
        });
        if (!authCheck.canCalculate) throw new Error(authCheck.reason ?? `Cannot finalize ${input.period} extension for GRN '${grn.grnNumber}': unverified bag composition`);

        const { calculatedAmount, bagRate } = resolvePeriodEffectiveRate({
          period: input.period,
          bagType: grn.bagType,
          snapshotSmallBags: snapshot.smallBags,
          snapshotBigBags: snapshot.bigBags,
          snapshotTotalBags: snapshot.total,
          smallRate: pair.smallRate,
          bigRate: pair.bigRate,
        });
        const now = new Date();
        const docs = await RentExtensionModel.create(
          [
            {
              id: `re-${randomUUID()}`,
              facilityId,
              grnId: grn.id,
              grnNumber: grn.grnNumber,
              seasonYear: input.seasonYear,
              period: input.period as ExtensionPeriod,
              snapshotDate,
              snapshotBags: snapshot.total,
              bagRate,
              calculatedAmount,
              manualAmount: null,
              finalAmount: calculatedAmount,
              overrideReason: null,
              overriddenBy: null,
              overriddenAt: null,
              finalizedBy: userId,
              finalizedAt: now,
            },
          ],
          { session },
        );
        return docs[0];
      });

      const entity = toExtensionEntity(created);
      await auditService.log({
        eventType: 'RENT_EXTENSION_FINALIZED',
        severity: 'INFO',
        userId,
        facilityId,
        resource: 'rent-extension',
        resourceId: entity.id,
        details: {
          grnId: grn.id,
          grnNumber: grn.grnNumber,
          seasonYear: entity.seasonYear,
          period: entity.period,
          snapshotBags: entity.snapshotBags,
          bagRate: entity.bagRate,
          finalAmount: entity.finalAmount,
        },
      });
      return entity;
    } catch (err: unknown) {
      // Lost a creation race: the month already exists, so return it instead
      // of billing twice. The unique index is the backstop, this is the read.
      if (err instanceof Error && err.message.includes('duplicate key')) {
        const existing = await RentExtensionModel.findOne({
          facilityId: toEqId(facilityId),
          grnId: grn.id,
          seasonYear: { $eq: Number(input.seasonYear) },
          period: toEqId(input.period),
        }).lean<RentExtensionDoc>();
        if (existing) return toExtensionEntity(existing);
      }
      throw err;
    }
  }

  /**
   * Authorized manual override of a finalized extension. Records calculated,
   * manual and final amounts plus reason/actor/timestamp; the original
   * Seasonal rent and the snapshot are never altered.
   */
  public async overrideExtension(
    facilityId: string,
    extensionId: string,
    input: OverrideExtensionInput,
    userId: string,
  ): Promise<RentExtension> {
    const existing = await RentExtensionModel.findOne({ id: toEqId(extensionId), facilityId: toEqId(facilityId) }).exec();
    if (!existing) {
      throw new Error(`Rent extension '${extensionId}' not found in facility '${facilityId}'`);
    }

    const finalAmount = resolveExtensionFinalAmount(existing.calculatedAmount, input.manualAmount);
    const now = new Date();
    existing.manualAmount = input.manualAmount;
    existing.finalAmount = finalAmount;
    existing.overrideReason = input.reason.trim();
    existing.overriddenBy = userId;
    existing.overriddenAt = now;
    await existing.save();

    await auditService.log({
      eventType: 'RENT_EXTENSION_OVERRIDDEN',
      severity: 'INFO',
      userId,
      facilityId,
      resource: 'rent-extension',
      resourceId: existing.id,
      details: {
        grnId: existing.grnId,
        grnNumber: existing.grnNumber,
        seasonYear: existing.seasonYear,
        period: existing.period,
        calculatedAmount: existing.calculatedAmount,
        manualAmount: input.manualAmount,
        finalAmount,
        reason: input.reason.trim(),
      },
    });

    return toExtensionEntity(existing);
  }
  public async getExtensionsForGrn(facilityId: string, grnId: string): Promise<RentExtension[]> {
    return rentExtensionRepository.findExtensionsByGrn(facilityId, grnId);
  }
}

export const rentExtensionService = new RentExtensionService();
