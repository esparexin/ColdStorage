import type mongoose from 'mongoose';
import {
  resolveTotalRentObligation,
  type RentExtension,
  type RentObligationInput,
} from '@cold-storage/contracts';
import { RentExtensionModel, type RentExtensionDoc } from '../../database/models/rent-extension.model.js';

export function toExtensionEntity(doc: RentExtensionDoc): RentExtension {
  return {
    id: doc.id,
    facilityId: doc.facilityId,
    grnId: doc.grnId,
    grnNumber: doc.grnNumber,
    seasonYear: doc.seasonYear,
    period: doc.period,
    snapshotDate: doc.snapshotDate,
    snapshotBags: doc.snapshotBags,
    bagRate: doc.bagRate,
    calculatedAmount: doc.calculatedAmount,
    manualAmount: doc.manualAmount,
    finalAmount: doc.finalAmount,
    overrideReason: doc.overrideReason,
    overriddenBy: doc.overriddenBy,
    overriddenAt: doc.overriddenAt,
    finalizedBy: doc.finalizedBy,
    finalizedAt: doc.finalizedAt,
    createdAt: doc.createdAt,
  };
}

export class RentExtensionRepository {
  public async findExtensionsByGrn(
    facilityId: string,
    grnId: string,
    session?: mongoose.ClientSession,
  ): Promise<RentExtension[]> {
    const docs = await RentExtensionModel.find({ facilityId, grnId }, null, { session })
      .sort({ seasonYear: 1, period: 1 })
      .lean<RentExtensionDoc[]>()
      .exec();
    return docs.map(toExtensionEntity);
  }

  /** Extensions for a specific set of GRNs. Scoped counterpart of the facility-wide query. */
  public async findExtensionsByGrnIdsGrouped(
    facilityId: string,
    grnIds: string[],
  ): Promise<Map<string, RentExtension[]>> {
    const docs = await RentExtensionModel.find({ facilityId, grnId: { $in: grnIds } })
      .sort({ seasonYear: 1, period: 1 })
      .lean<RentExtensionDoc[]>()
      .exec();
    const grouped = new Map<string, RentExtension[]>();
    for (const doc of docs) {
      const entity = toExtensionEntity(doc);
      const existing = grouped.get(entity.grnId);
      if (existing) existing.push(entity);
      else grouped.set(entity.grnId, [entity]);
    }
    return grouped;
  }

  /** Batched finalized extension sums per GRN in one aggregation pass. */
  public async getExtensionTotalsByGrnIds(
    facilityId: string,
    grnIds: string[],
  ): Promise<Map<string, number>> {
    if (grnIds.length === 0) return new Map();
    const agg = await RentExtensionModel.aggregate<{ _id: string; total: number }>([
      { $match: { facilityId, grnId: { $in: grnIds } } },
      { $group: { _id: '$grnId', total: { $sum: '$finalAmount' } } },
    ]);
    return new Map(agg.map((row) => [String(row._id), Number(row.total ?? 0)]));
  }

  public async findExtensionsByFacilityGrouped(
    facilityId: string,
  ): Promise<Map<string, RentExtension[]>> {
    const docs = await RentExtensionModel.find({ facilityId })
      .sort({ seasonYear: 1, period: 1 })
      .lean<RentExtensionDoc[]>()
      .exec();
    const grouped = new Map<string, RentExtension[]>();
    for (const doc of docs) {
      const entity = toExtensionEntity(doc);
      const existing = grouped.get(entity.grnId);
      if (existing) {
        existing.push(entity);
      } else {
        grouped.set(entity.grnId, [entity]);
      }
    }
    return grouped;
  }

  /**
   * Total rent due for a GRN, as a sum of its finalized extensions.
   * The arithmetic itself is delegated to the rent-obligation SSOT so this
   * repository cannot drift from it; this method only owns the extensions query.
   *
   * Callers MUST pass the full obligation input (rentType, outward rent
   * charges, Hamali share) rather than a bare rentAmount. Before W2 the base
   * was `rentAmount` alone, so every caller of this method reported a 0
   * obligation for a GRN whose rent was carried on its outward challans - a
   * 4.22 lakh phantom overpayment on production GRN 0015.
   */
  public async resolveTotalDue(
    facilityId: string,
    grn: {
      id: string;
      rentAmount: number | null;
      rentType: RentObligationInput['rentType'];
      settlementHamali?: number;
      outwardHamali?: number;
      outwardRentCharges?: number | null;
      transferCharges?: number | null;
      sortCharges?: number | null;
      mergeCharges?: number | null;
      repackCharges?: number | null;
      hamaliShare?: number | null;
      remainingBags?: number | null;
      totalBags?: number | null;
    },
    session?: mongoose.ClientSession,
  ): Promise<number> {
    const agg = await RentExtensionModel.aggregate<{ _id: null; total: number }>([
      { $match: { facilityId, grnId: grn.id } },
      { $group: { _id: null, total: { $sum: '$finalAmount' } } },
    ]).session(session ?? null);
    return resolveTotalRentObligation({
      rentType: grn.rentType,
      rentAmount: grn.rentAmount,
      settlementHamali: grn.settlementHamali,
      outwardHamali: grn.outwardHamali,
      outwardRentCharges: grn.outwardRentCharges,
      transferCharges: grn.transferCharges,
      sortCharges: grn.sortCharges,
      mergeCharges: grn.mergeCharges,
      repackCharges: grn.repackCharges,
      hamaliShare: grn.hamaliShare,
      extensionAmounts: [Number(agg[0]?.total ?? 0)],
      remainingBags: grn.remainingBags,
      totalBags: grn.totalBags,
    });
  }
}

export const rentExtensionRepository = new RentExtensionRepository();
