import { isHybridBagCategory, calculateHamaliAmount, type CorrectGrnInput, type Grn } from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import { assertCommodityActive, assertCustomerActiveInFacility } from '../grn-deps.helper.js';
import { auditService } from '../../audit/audit.service.js';
import { validateOperationalDate } from '../../common/operational-date.helper.js';
import { resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';
import { toGrnEntity } from '../grn.mappers.js';
import { resolveBagEdit, wantsBagsChange } from './grn-edit-bags.js';
import { resolveRentEdit, wantsRentChange } from './grn-edit-rent.js';
import {
  buildCorrectionAfter,
  buildCorrectionBefore,
  type CorrectionRecord,
} from './grn-edit-audit.js';
import { assertCorrectionAllowed, isStructuralEdit } from './grn-edit-guards.js';
import { applyDescriptiveEdits, persistCorrection } from './grn-edit-persist.js';
import { toEqId } from '../../../utils/query-sanitizer.js';

/**
 * Full edit of an inward receipt.
 *
 * The architecture lock forbids silently editing confirmed transactions; any edit must go
 * through this approved workflow that leaves an audit trail. Guardrails, bag/rent
 * resolution, persistence and audit snapshots live in sibling grn-edit-* modules so
 * this orchestrator stays within the line budget.
 */
export async function correctGrn(
  facilityId: string,
  grnId: string,
  input: CorrectGrnInput,
  userId: string,
): Promise<Grn> {
  const { corrected, record } = await runInTransaction(async (session) => {
      const grn = await GrnModel.findOneAndUpdate(
        { id: toEqId(grnId), facilityId: toEqId(facilityId) },
        { $set: { updatedAt: new Date() } },
        { session, new: true },
      )
        .lean()
        .exec();

      if (!grn) {
        throw new Error(`GRN '${grnId}' not found in facility '${facilityId}'`);
      }

      if (isHybridBagCategory(grn.bagType) && (input.bagPrice !== undefined || input.smallBagPrice !== undefined ||
          input.bigBagPrice !== undefined || (grn.hybridRenewals?.length && (input.date !== undefined ||
            input.commodityId !== undefined || input.rentType !== undefined || input.bagType !== undefined)))) {
        throw new Error('Confirmed Hybrid subscription terms cannot be edited');
      }
      const activeChallans = await DeliveryChallanModel.countDocuments(
        { facilityId, grnId, status: 'ISSUED' },
        { session },
      ).exec();
      const [challanCount, movementCount] = await Promise.all([
        DeliveryChallanModel.countDocuments({ facilityId, grnId }, { session }).exec(),
        InternalMovementModel.countDocuments(
          { facilityId, $or: [{ grnId }, { targetGrnId: grnId }, { sourceGrnIds: grnId }] },
          { session },
        ).exec(),
      ]);

      const bagsChanged = wantsBagsChange(input);
      assertCorrectionAllowed(grn, {
        hasMovement: challanCount + movementCount > 0 || Boolean(grn.isSorted),
        activeChallans,
        structural: isStructuralEdit(input, bagsChanged),
      });

      const before = buildCorrectionBefore(grn as unknown as Record<string, unknown>);
      const update: Record<string, unknown> = {};
      const inwardUpdate: Record<string, unknown> = {};

      if (input.customerId !== undefined) {
        const customer = await assertCustomerActiveInFacility(facilityId, input.customerId);
        update.customerId = customer.id;
        update.customerName = customer.name;
      }

      if (input.date !== undefined) {
        update.date = validateOperationalDate(input.date, { label: 'Inward' });
      }

      if (input.commodityId !== undefined) {
        const commodity = await assertCommodityActive(input.commodityId);
        update.commodityId = commodity.id;
        update.commodityName = commodity.name;
        inwardUpdate.commodityId = commodity.id;
      }

      const bagEdit = resolveBagEdit(input, {
        bagType: grn.bagType,
        bags: grn.bags,
        smallBags: grn.smallBags,
        bigBags: grn.bigBags,
        isCompositionVerified: (grn as unknown as Record<string, unknown>).isCompositionVerified as boolean | null ?? null,
      });
      Object.assign(update, bagEdit.update);
      Object.assign(inwardUpdate, bagEdit.inwardUpdate);

      if (input.smallBagWeight !== undefined) {
        update.smallBagWeight = input.smallBagWeight ?? null;
      }
      if (input.bigBagWeight !== undefined) {
        update.bigBagWeight = input.bigBagWeight ?? null;
      }
      if (input.totalBagsWeight !== undefined) {
        update.totalBagsWeight = input.totalBagsWeight ?? null;
      }

      let rate = grn.hamaliRate;
      if (input.commodityId !== undefined || bagEdit.wantsBagsChange) {
        const commId = input.commodityId ?? grn.commodityId;
        const comm = await CommodityModel.findOne({ id: toEqId(commId) }).lean().exec();
        const commodityChanged = input.commodityId !== undefined && input.commodityId !== grn.commodityId;
        rate = resolveEffectiveHamaliRate(commodityChanged ? null : grn.hamaliRate, comm);
        update.hamaliRate = rate;
        if (grn.activeHamaliRate != null && !grn.activeMovementId) update.activeHamaliRate = rate;
        update.hamaliAmount = grn.hamaliAmount === 0 ? 0 : calculateHamaliAmount(bagEdit.finalBags, rate);
      }

      // Rate enforcement lives inside resolveRentEdit, which validates touched
      // fields and agreement switches against final values with fail-closed omission.
      if (wantsRentChange(input, bagEdit.wantsBagsChange)) {
        Object.assign(
          update,
          await resolveRentEdit({
            facilityId,
            grnId: grn.id,
            grnNumber: grn.grnNumber,
            grn: {
              commodityId: grn.commodityId,
              rentType: grn.rentType,
              rentMonths: grn.rentMonths,
              rentAmount: grn.rentAmount,
              hamaliRate: rate,
              bagPrice: grn.bagPrice,
              smallBagPrice: grn.smallBagPrice,
              bigBagPrice: grn.bigBagPrice,
            },
            finalCommodityId: input.commodityId ?? grn.commodityId,
            input,
            finalBags: bagEdit.finalBags,
            finalBagType: bagEdit.finalBagType,
            finalSmallBags: bagEdit.finalSmallBags,
            finalBigBags: bagEdit.finalBigBags,
            bagsChanged: bagEdit.wantsBagsChange,
            session,
          }),
        );
      }

      applyDescriptiveEdits(input, update, inwardUpdate);

      const updated = await persistCorrection({
        session,
        facilityId,
        grn,
        update,
        inwardUpdate,
        finalBagType: bagEdit.finalBagType,
        finalSmallBags: bagEdit.finalSmallBags,
        finalBigBags: bagEdit.finalBigBags,
        input,
        userId,
      });

      const correctedEntity = toGrnEntity(updated!);
      const correctionRecord: CorrectionRecord = {
        grnId: grn.id,
        grnNumber: grn.grnNumber,
        before,
        after: buildCorrectionAfter(correctedEntity),
        reason: input.reason,
      };
      return { corrected: correctedEntity, record: correctionRecord };
  });

  await auditService.log({
    eventType: 'GRN_CORRECTED',
    severity: 'WARN',
    userId,
    facilityId,
    resource: 'grn',
    resourceId: record.grnId,
    details: {
      grnNumber: record.grnNumber,
      reason: record.reason,
      before: record.before,
      after: record.after,
    },
  });

  return corrected;
}
