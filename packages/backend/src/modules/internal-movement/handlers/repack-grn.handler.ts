import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import {
  calculateHamaliAmount,
  isHybridBagCategory,
  toOperationalBagType,
  type Grn,
  type InternalMovementRecord,
  type RepackGrnInput,
  type RepackGrnResult,
} from '@cold-storage/contracts';
import { GrnModel } from '../../../database/models/grn.model.js';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import { counterService } from '../../common/counter.service.js';
import { auditService } from '../../audit/audit.service.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { readLedgerBalance } from '../../inventory/ledger-balance.js';
import { resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';
import { withMongoRetry } from '../../common/mongo-retry.helper.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { formatRepackAuditRemarks, snapshotRepackRentObligation, updateRepackProspectiveRent } from './repack-grn.rent.js';

export async function executeRepackGrn(
  facilityId: string,
  input: RepackGrnInput,
  userId: string,
): Promise<RepackGrnResult> {
  const session = await mongoose.startSession();
  let resultGrn!: Grn, resultMovement!: InternalMovementRecord;
  let repackVariance = 0, sortingLaborCharge = 0, bardanaCharge = 0, totalServiceCharge = 0, sortingInvoiceNumber = '';
  let previousStock = { total: 0, smallBags: 0, bigBags: 0 };

  try {
    await withMongoRetry(() =>
      session.withTransaction(async () => {
        if (input.idempotencyKey) {
          const existing = await InternalMovementModel.findOne({ facilityId: toEqId(facilityId), idempotencyKey: toEqId(input.idempotencyKey) }, null, { session }).lean().exec();
          if (existing) {
            const exGrn = await GrnModel.findOne({ id: existing.targetGrnId, facilityId }, null, { session }).lean().exec();
            if (exGrn) {
              resultGrn = toGrnEntity(exGrn);
              resultMovement = { ...existing, movementDate: new Date(existing.movementDate), createdAt: new Date(existing.createdAt) } as InternalMovementRecord;
              repackVariance = existing.repackVariance ?? 0;
              sortingLaborCharge = existing.sortingLaborCharge ?? existing.hamaliCharge ?? 0;
              totalServiceCharge = existing.totalServiceCharge ?? sortingLaborCharge;
              sortingInvoiceNumber = existing.sortingInvoiceNumber ?? '';
              return;
            }
          }
        }

        const grn = await GrnModel.findOne({ id: toEqId(input.grnId), facilityId: toEqId(facilityId) }, null, { session });
        if (!grn) throw new Error(`GRN '${input.grnId}' not found in facility '${facilityId}'`);
        if (grn.status === 'CLOSED') throw new Error(`Cannot repack CLOSED GRN '${grn.grnNumber}'`);
        if (grn.loanStatus === 'TAKEN') throw new Error(`Cannot repack: Active loan hold against GRN '${grn.grnNumber}'`);
        if (!grn.isSorted) throw new Error('PRECONDITION_FAILED: Sorting confirmation and rent bill generation must be completed before repacking');

        const bal = await readLedgerBalance(facilityId, grn.id, session);
        if (bal.total <= 0) throw new Error(`Cannot repack GRN '${grn.grnNumber}': No stock remaining`);
        previousStock = { total: bal.total, smallBags: bal.smallBags, bigBags: bal.bigBags };

        const expectedBagType = toOperationalBagType(grn.bagType);
        const isCustomerAgreed = input.isCustomerAgreed !== false;
        const isConfirmed = grn.isCompositionVerified === true;

        if (isConfirmed && isCustomerAgreed && input.resultingBagType && toOperationalBagType(input.resultingBagType) !== expectedBagType) {
          throw new Error(`EXACT_PRESERVATION_REQUIRED: Resulting bag type (${input.resultingBagType}) must match confirmed stock (${grn.bagType}). Bag type mutation is not permitted.`);
        }

        const isHybrid = expectedBagType === 'Hybrid';
        const splitOk = grn.smallBags != null && grn.bigBags != null && grn.smallBags + grn.bigBags === bal.total;
        const targetSmall = splitOk ? grn.smallBags! : bal.smallBags, targetBig = splitOk ? grn.bigBags! : bal.bigBags;
        const inSmall = isHybrid ? bal.total : (input.repackedSmallBags ?? targetSmall);
        const inBig = isHybrid ? 0 : (input.repackedBigBags ?? targetBig);
        const actualRepackedBags = isHybrid ? (input.repackedQuantity ?? bal.total) : inSmall + inBig;
        if (actualRepackedBags <= 0) throw new Error('Repacked bag count must be greater than zero');
        if (isConfirmed && isCustomerAgreed) {
          if (actualRepackedBags !== bal.total) {
            throw new Error(`EXACT_PRESERVATION_REQUIRED: Repacked total bags (${actualRepackedBags}) must equal available stock (${bal.total}). Exact 1:1 bag quantity preservation is required.`);
          }
          if (!isHybrid && (inSmall !== targetSmall || inBig !== targetBig)) {
            throw new Error(`EXACT_PRESERVATION_REQUIRED: Repacked bag composition (Small: ${inSmall}, Big: ${inBig}) must match confirmed stock (Small: ${targetSmall}, Big: ${targetBig}). Composition alteration is not permitted.`);
          }
        }
        repackVariance = actualRepackedBags - bal.total;

        // Service Invoicing: Labor & Bardana calculation
        const commodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
        const isApplicable = commodity?.isHamaliApplicable ?? ((commodity?.hamaliRate ?? 0) > 0);
        let sortingLaborRate = 0;
        let newBagsSupplied = 0;
        let newBagRate = 0;
        if (isCustomerAgreed) {
          sortingLaborRate = input.sortingLaborRatePerBag ?? (isApplicable ? (commodity?.hamaliRate ?? 0) : 0);
          sortingLaborCharge = input.totalSortingLaborCharge ?? (sortingLaborRate > 0 ? calculateHamaliAmount(actualRepackedBags, sortingLaborRate) : 0);
          newBagsSupplied = input.newBagsSupplied ?? 0;
          newBagRate = input.newBagRate ?? 0;
          bardanaCharge = input.totalBardanaCharge ?? (newBagsSupplied * newBagRate);
          totalServiceCharge = input.totalServiceCharge ?? (sortingLaborCharge + bardanaCharge);
        } else {
          sortingLaborCharge = 0;
          bardanaCharge = 0;
          totalServiceCharge = 0;
        }

        const movementDate = new Date();
        sortingInvoiceNumber = await counterService.generateSortingInvoiceNumber(facilityId, movementDate, session);

        // Weight Synchronization across established locations
        if (typeof input.referenceWeight === 'number' && input.referenceWeight > 0) {
          grn.totalBagsWeight = input.referenceWeight;
        } else if (grn.smallBagWeight != null && grn.bigBagWeight != null && !isHybrid) {
          grn.totalBagsWeight = inSmall * grn.smallBagWeight + inBig * grn.bigBagWeight;
        }

        const outSmall = bal.smallBags, outBig = bal.bigBags;
        const movementId = `mov-${randomUUID()}`;
        const destinationChamber = input.destinationChamber?.trim() || grn.chamber;
        if (!destinationChamber) throw new Error('Destination chamber is required for repacking putaway');

        const isSourceHybrid = grn.bagType === 'Hybrid' || isHybridBagCategory(grn.bagType);
        const outTxComp = isSourceHybrid
          ? `Hybrid -${bal.total}`
          : `Small -${outSmall}, Big -${outBig}`;
        const inTxComp = isHybrid
          ? `Hybrid -${actualRepackedBags}`
          : `Small -${inSmall}, Big -${inBig}`;

        // Ledger balance adjustment: outward old composition, inward repacked composition
        await InventoryTransactionModel.create([
          {
            id: `tx-out-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
            chamber: grn.chamber, commodityId: grn.commodityId, bagType: grn.bagType,
            transactionType: 'OUTWARD_DELIVERY', smallQuantity: outSmall, bigQuantity: outBig,
            referenceType: 'DELIVERY', referenceId: movementId,
            notes: `Stock adjustment for repacking out (Lot ${grn.grnNumber}, ${outTxComp})`, createdBy: userId, createdAt: movementDate,
          },
          {
            id: `tx-in-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
            chamber: destinationChamber, commodityId: grn.commodityId, bagType: input.resultingBagType,
            transactionType: 'INWARD_PUTAWAY', smallQuantity: inSmall, bigQuantity: inBig,
            referenceType: 'PUT_AWAY', referenceId: movementId,
            notes: `Repacked stock putaway (Lot ${grn.grnNumber}, ${inTxComp})`, createdBy: userId, createdAt: movementDate,
          },
        ], { session, ordered: true });

        // Update GRN document
        grn.chamber = destinationChamber;
        grn.bagType = input.resultingBagType;
        if (input.partyMark !== undefined) {
          grn.partyMark = input.partyMark?.trim() || null;
        }
        if (grn.hamaliAmount == null) {
          const effectiveIntakeRate = resolveEffectiveHamaliRate(grn.hamaliRate, commodity);
          grn.hamaliRate = effectiveIntakeRate;
          grn.hamaliAmount = calculateHamaliAmount(grn.bags, effectiveIntakeRate);
        }
        grn.bags = actualRepackedBags;
        grn.smallBags = inSmall;
        grn.bigBags = inBig;
        grn.isCompositionVerified = true;
        grn.isSorted = false;
        grn.updatedAt = movementDate;

        // Prospective subscription recalculation
        updateRepackProspectiveRent({ grn, previousTotalBags: bal.total, actualRepackedBags, inSmall, inBig, movementDate });
        await grn.save({ session });

        // Authoritative rent obligation & balance snapshot (SSOT)
        const rentBal = await snapshotRepackRentObligation(facilityId, grn, commodity, session);

        // Authoritative audit remarks with explicit composition and service invoice reference
        const dateStr = movementDate.toISOString().slice(0, 10);
        const authRemarks = formatRepackAuditRemarks({
          dateStr,
          previousBags: bal.total,
          previousSmall: outSmall,
          previousBig: outBig,
          previousBagType: grn.bagType,
          actualRepackedBags,
          repackedSmall: inSmall,
          repackedBig: inBig,
          resultingBagType: input.resultingBagType,
          repackVariance,
          repackVarianceReason: input.repackVarianceReason,
          sortingInvoiceNumber,
          totalServiceCharge,
          sortingLaborCharge,
          bardanaCharge,
          customRemarks: input.remarks,
        });
        grn.remarks = grn.remarks ? `${grn.remarks} | ${authRemarks}` : authRemarks;
        await grn.save({ session });

        // Record in InternalMovementModel for history and audit
        const movementDoc = await InternalMovementModel.create([{
          id: movementId, facilityId, movementType: 'REPACK', movementDate,
          targetGrnId: grn.id, targetGrnNumber: grn.grnNumber,
          sourceGrnIds: [grn.id], sourceGrnNumbers: [grn.grnNumber], totalBagsMoved: actualRepackedBags,
          smallBagsMoved: isHybrid ? 0 : (input.repackedSmallBags ?? 0),
          bigBagsMoved: isHybrid ? 0 : (input.repackedBigBags ?? 0),
          destinationChamber, resultingBagType: input.resultingBagType, sourceBagType: previousStock.total > 0 ? grn.bagType : undefined,
          hamaliBags: actualRepackedBags, hamaliRate: sortingLaborRate, hamaliCharge: sortingLaborCharge,
          repackVariance, repackSourceBags: bal.total, referenceWeight: grn.totalBagsWeight,
          sortingInvoiceNumber, sortingLaborCharge, bardanaCharge, newBagsSupplied, newBagRate, totalServiceCharge,
          financialSnapshot: {
            rentAmount: rentBal.rentAmount, totalPaid: rentBal.totalPaid,
            remainingBalance: rentBal.remainingBalance, paymentStatus: rentBal.paymentStatus,
            rentState: rentBal.rentState, hamaliAmount: sortingLaborCharge,
          },
          remarks: authRemarks,
          idempotencyKey: input.idempotencyKey ?? null, performedBy: userId,
        }], { session, ordered: true });

        resultGrn = toGrnEntity(grn.toObject());
        resultMovement = {
          ...movementDoc[0].toObject(), id: movementDoc[0].id,
          movementDate: new Date(movementDoc[0].movementDate), createdAt: new Date(movementDoc[0].createdAt),
        } as InternalMovementRecord;
      }),
    );
  } finally {
    await session.endSession();
  }

  await auditService.log({
    eventType: 'INTERNAL_MOVEMENT_REPACK', severity: 'INFO', userId, facilityId,
    resource: 'grn', resourceId: resultGrn.id,
    details: {
      grnNumber: resultGrn.grnNumber, transactionType: 'REPACK', previousStock,
      confirmedBagComposition: { resultingBagType: input.resultingBagType, repackedSmallBags: input.repackedSmallBags ?? null, repackedBigBags: input.repackedBigBags ?? null, repackedQuantity: input.repackedQuantity ?? null },
      newStockComposition: { totalBags: resultGrn.bags, smallBags: resultMovement.smallBagsMoved, bigBags: resultMovement.bigBagsMoved, bagType: input.resultingBagType },
      billReferences: { sortingInvoiceNumber, totalServiceCharge, sortingLaborCharge, bardanaCharge, movementId: resultMovement.id },
      destinationChamber: resultGrn.chamber, resultingBagType: input.resultingBagType, repackedBags: resultGrn.bags, repackVariance, repackVarianceReason: input.repackVarianceReason, totalBagsWeight: resultGrn.totalBagsWeight,
    },
  });

  return { grn: resultGrn, movement: resultMovement, repackVariance, hamaliCharge: sortingLaborCharge, sortingInvoiceNumber, totalServiceCharge };
}
