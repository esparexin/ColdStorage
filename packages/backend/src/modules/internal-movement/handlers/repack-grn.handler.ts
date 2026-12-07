import { randomUUID } from 'node:crypto';
import {
  appendGrnRemarks,
  calculateHamaliAmount,
  calculateRepackHamaliSummary,
  resolveCommodityHamaliRate,
  toOperationalBagType,
  type InternalMovementRecord,
  type RepackGrnInput,
  type RepackGrnResult,
} from '@cold-storage/contracts';
import { GrnModel } from '../../../database/models/grn.model.js';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import { counterService } from '../../common/counter.service.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { readLedgerBalance } from '../../inventory/ledger-balance.js';
import { resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { insertInternalMovementChallanBill } from '../movement-challan.helper.js';
import { applySortRepackTwoBillUpdates } from '../target-prior-stock-bill.helper.js';
import {
  createRepackLedgerTransactions,
  findIdempotentRepack,
  formatRepackAuditRemarks,
  logRepackAuditEvent,
  resolveAndValidateRepackComposition,
  snapshotRepackRentObligation,
} from './repack-grn.rent.js';

export async function executeRepackGrn(
  facilityId: string,
  input: RepackGrnInput,
  userId: string,
): Promise<RepackGrnResult> {
  const txOut = await runInTransaction(
    async (session) => {
      if (input.idempotencyKey) {
        const hit = await findIdempotentRepack(facilityId, input.idempotencyKey, session);
        if (hit) {
          return {
            ...hit,
            repackDeliveryId: undefined as string | undefined,
            repackChallanNumber: undefined as string | undefined,
            previousStock: { total: 0, smallBags: 0, bigBags: 0 },
            wasReplayed: true,
          };
        }
      }

      const grn = await GrnModel.findOneAndUpdate(
        { id: toEqId(input.grnId), facilityId: toEqId(facilityId) },
        { $set: { updatedAt: new Date() } },
        { session, new: true },
      );
      if (!grn) throw new Error(`GRN '${input.grnId}' not found in facility '${facilityId}'`);
      if (grn.status === 'CLOSED') throw new Error(`Cannot repack CLOSED GRN '${grn.grnNumber}'`);
      if (grn.loanStatus === 'TAKEN') throw new Error(`Cannot repack: Active loan hold against GRN '${grn.grnNumber}'`);
      if (!grn.isSorted) throw new Error('PRECONDITION_FAILED: Sorting confirmation and rent bill generation must be completed before repacking');

      const bal = await readLedgerBalance(facilityId, grn.id, session);
      if (bal.total <= 0) throw new Error(`Cannot repack GRN '${grn.grnNumber}': No stock remaining`);
      const prevStock = { total: bal.total, smallBags: bal.smallBags, bigBags: bal.bigBags };

      const originalBagType = grn.bagType;
      const originalIntakeBags = grn.bags;
      const resultingBagType = toOperationalBagType(input.resultingBagType ?? grn.bagType);
      const destinationChamber = input.destinationChamber?.trim() || grn.chamber;
      if (!destinationChamber) throw new Error('Destination chamber is required for repacking putaway');

      const movementDate = new Date();
      const {
        isHybrid, inSmall, inBig, actualRepackedBags, resolvedHybridRates,
      } = await resolveAndValidateRepackComposition({ grn, bal, resultingBagType, input, destinationChamber, asOfDate: movementDate });
      const repackVariance = actualRepackedBags - bal.total;

      const commodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
      const hamaliGenerationMode = input.hamaliGenerationMode ?? (input.isCustomerAgreed === false ? 'DEFER' : 'GENERATE');
      const isCustomerAgreed = hamaliGenerationMode === 'GENERATE';
      const centralizedRate = resolveCommodityHamaliRate(commodity, grn.hamaliRate);
      if (commodity?.isHamaliApplicable && centralizedRate <= 0) {
        throw new Error(`Applicable commodity Hamali rate is not configured for '${commodity.name || grn.commodityName || grn.commodityId}'`);
      }
      const summary = calculateRepackHamaliSummary({
        isRepackSelected: true, bagType: resultingBagType,
        smallBags: isHybrid ? null : inSmall, bigBags: isHybrid ? null : inBig,
        quantity: isHybrid ? actualRepackedBags : null, hamaliRate: centralizedRate,
      });
      const sortingLaborRate = summary.hamaliRate;
      const sortingLaborCharge = isCustomerAgreed ? summary.hamaliCharge : 0;
      const totalServiceCharge = sortingLaborCharge;

      const sortingInvoiceNumber = await counterService.generateSortingInvoiceNumber(facilityId, movementDate, session);
      if (typeof input.referenceWeight === 'number' && input.referenceWeight > 0) {
        grn.totalBagsWeight = input.referenceWeight;
      } else if (grn.smallBagWeight != null && grn.bigBagWeight != null && !isHybrid) {
        grn.totalBagsWeight = inSmall * grn.smallBagWeight + inBig * grn.bigBagWeight;
      }

      const movementId = `mov-${randomUUID()}`;
      await createRepackLedgerTransactions({
        facilityId, grn, movementId, destinationChamber, resultingBagType, isHybrid, balTotal: bal.total,
        outSmall: bal.smallBags, outBig: bal.bigBags, inSmall, inBig, actualRepackedBags, userId, movementDate, session,
      });

      const effectiveIntakeRate = resolveEffectiveHamaliRate(grn.hamaliRate, commodity);
      if (grn.hamaliAmount == null) {
        grn.hamaliRate = effectiveIntakeRate;
        grn.hamaliAmount = calculateHamaliAmount(grn.bags, effectiveIntakeRate);
      }
      grn.chamber = destinationChamber;
      if (input.partyMark !== undefined) grn.partyMark = input.partyMark?.trim() || null;
      await applySortRepackTwoBillUpdates({
        facilityId, grn, prevStock, originalBagType, originalIntakeBags, resultingBagType,
        isHybrid, inSmall, inBig, actualRepackedBags,
        effectiveIntakeHamaliRate: effectiveIntakeRate, newRepackHamaliRate: sortingLaborRate,
        hamaliGenerationMode, resolvedHybridRates, movementId, movementDate, input, userId, session,
      });
      grn.bags = actualRepackedBags; grn.smallBags = isHybrid ? 0 : inSmall; grn.bigBags = isHybrid ? 0 : inBig;
      grn.isCompositionVerified = true; grn.isSorted = false; grn.updatedAt = movementDate;
      await grn.save({ session });

      let repackDeliveryId: string | undefined;
      let repackChallanNumber: string | undefined;
      if (isCustomerAgreed && sortingLaborCharge > 0) {
        const rpkBill = await insertInternalMovementChallanBill({
          idPrefix: 'del-rpk', facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
          customerId: grn.customerId, customerName: grn.customerName,
          commodityId: grn.commodityId, commodityName: grn.commodityName,
          chamber: destinationChamber, bagType: resultingBagType,
          smallBags: inSmall, bigBags: inBig,
          marks: grn.partyMark ?? grn.storageMark ?? null,
          rentCharge: sortingLaborCharge,
          remarks: `Repacking (${actualRepackedBags} bags @ ₹${sortingLaborRate}/bag, Inv #${sortingInvoiceNumber})`,
          date: movementDate, userId, session,
          movementId, billScope: 'REPACK_NEW_BAGS', hamaliGenerationMode,
          billedHamaliRate: sortingLaborRate, billedHamaliBags: actualRepackedBags,
          billedNetRentAmount: 0, billedHamaliAmount: sortingLaborCharge,
        });
        repackDeliveryId = rpkBill.deliveryId;
        repackChallanNumber = rpkBill.challanNumber;
      }

      const rentBal = await snapshotRepackRentObligation(facilityId, grn, commodity, session);
      const dateStr = movementDate.toISOString().slice(0, 10);
      const authRemarks = formatRepackAuditRemarks({
        dateStr, previousBags: bal.total, previousSmall: bal.smallBags, previousBig: bal.bigBags, previousBagType: originalBagType,
        actualRepackedBags, repackedSmall: inSmall, repackedBig: inBig, resultingBagType, repackVariance,
        sortingInvoiceNumber, repackChallanNumber, totalServiceCharge, sortingLaborCharge, customRemarks: input.remarks,
      });
      grn.remarks = appendGrnRemarks(grn.remarks, authRemarks);
      await grn.save({ session });

      const movementDoc = await InternalMovementModel.create([{
        id: movementId, facilityId, movementType: 'REPACK', movementDate,
        targetGrnId: grn.id, targetGrnNumber: grn.grnNumber,
        sourceGrnIds: [grn.id], sourceGrnNumbers: [grn.grnNumber], totalBagsMoved: actualRepackedBags,
        smallBagsMoved: isHybrid ? 0 : inSmall, bigBagsMoved: isHybrid ? 0 : inBig,
        destinationChamber, resultingBagType, sourceBagType: prevStock.total > 0 ? originalBagType : undefined,
        hamaliBags: actualRepackedBags, hamaliRate: sortingLaborRate, hamaliCharge: sortingLaborCharge, hamaliGenerationMode,
        repackVariance, repackSourceBags: bal.total, referenceWeight: grn.totalBagsWeight,
        sortingInvoiceNumber, sortingLaborCharge, totalServiceCharge,
        financialSnapshot: {
          rentAmount: rentBal.rentAmount, totalPaid: rentBal.totalPaid,
          remainingBalance: rentBal.remainingBalance, paymentStatus: rentBal.paymentStatus,
          rentState: rentBal.rentState, hamaliAmount: sortingLaborCharge,
        },
        remarks: authRemarks, idempotencyKey: input.idempotencyKey ?? null, performedBy: userId,
      }], { session, ordered: true });

      return {
        grn: toGrnEntity(grn.toObject()),
        movement: { ...movementDoc[0].toObject(), id: movementDoc[0].id, movementDate: new Date(movementDoc[0].movementDate), createdAt: new Date(movementDoc[0].createdAt) } as InternalMovementRecord,
        repackVariance, sortingLaborCharge, totalServiceCharge, sortingInvoiceNumber,
        repackDeliveryId, repackChallanNumber, previousStock: prevStock, wasReplayed: false,
      };
    },
    { retry: true },
  );

  if (!txOut.wasReplayed) {
    await logRepackAuditEvent({
      userId, facilityId, resultGrn: txOut.grn, resultMovement: txOut.movement, previousStock: txOut.previousStock, input,
      sortingInvoiceNumber: txOut.sortingInvoiceNumber, repackDeliveryId: txOut.repackDeliveryId,
      repackChallanNumber: txOut.repackChallanNumber, totalServiceCharge: txOut.totalServiceCharge,
      sortingLaborCharge: txOut.sortingLaborCharge, repackVariance: txOut.repackVariance,
    });
  }

  return {
    grn: txOut.grn, movement: txOut.movement, repackVariance: txOut.repackVariance,
    hamaliCharge: txOut.sortingLaborCharge, repackDeliveryId: txOut.repackDeliveryId,
    repackChallanNumber: txOut.repackChallanNumber, sortingInvoiceNumber: txOut.sortingInvoiceNumber,
    totalServiceCharge: txOut.totalServiceCharge,
  };
}
