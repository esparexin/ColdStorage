import { randomUUID } from 'node:crypto';
import {
  appendGrnRemarks, isHybridBagCategory, resolveStoredCompositionVerified,
  type TransferOwnershipInput, type Grn, type InternalMovementRecord, type RentPayment,
} from '@cold-storage/contracts';
import { GrnModel } from '../../../database/models/grn.model.js';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import { readLedgerBalance } from '../../inventory/ledger-balance.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';
import { validateOperationalDate } from '../../common/operational-date.helper.js';
import { counterService } from '../../common/counter.service.js';
import { resolveMergeRepackHamali } from './merge-repack-hamali.helper.js';
import { createTargetRepackingBill } from './merge-source-settlement-bill.helper.js';
import {
  alignTransferLedger, applyTransferRepackTwoBillUpdates, buildTransferGrnUpdateFields, calculateTransferDues,
  createTransferMovement, formatTransferAuditNote, refreshTransferRepackRentBalance, settleTransferRent,
} from './transfer-ownership.helper.js';
import { validateTransferBagConfirmation, validateTransferRepack } from './transfer-ownership-validation.helper.js';
import { loadTransferGrnAndCustomer, logTransferAuditEvent } from '../transfer-audit.helper.js';
import { sanitizeId, toEqId } from '../../../utils/query-sanitizer.js';

export async function transferOwnership(
  facilityId: string,
  input: TransferOwnershipInput,
  userId: string,
): Promise<{ grn: Grn; movement: InternalMovementRecord; payment?: RentPayment }> {
  const { resultGrnDoc, resultMovementDoc, resultPayment, repackChallanNumber, previousStock, idempotentHit } = await runInTransaction(
    async (session) => {
      const idempotencyKey = sanitizeId(input.idempotencyKey);
      if (idempotencyKey) {
        const existingMovement = await InternalMovementModel.findOne(
          { facilityId: toEqId(facilityId), idempotencyKey: toEqId(idempotencyKey), movementType: 'TRANSFER_OWNERSHIP' }, null, { session },
        ).lean().exec();
        if (existingMovement) {
          const existingGrn = await GrnModel.findOne({ id: toEqId(existingMovement.grnId ?? input.grnId), facilityId: toEqId(facilityId) }, null, { session }).lean().exec();
          if (existingGrn) {
            return {
              resultGrnDoc: existingGrn as unknown, resultMovementDoc: existingMovement as unknown,
              resultPayment: undefined, repackChallanNumber: null as string | null,
              previousStock: { total: 0, smallBags: 0, bigBags: 0 }, idempotentHit: true,
            };
          }
        }
      }

      const { grn, newCustomer } = await loadTransferGrnAndCustomer(facilityId, input, session);
      const movementDate = validateOperationalDate(input.movementDate, { label: 'Ownership transfer' });
      if (movementDate.toISOString().slice(0, 10) < new Date(grn.date).toISOString().slice(0, 10)) {
        throw new Error(`Ownership transfer date cannot predate GRN '${grn.grnNumber}' receipt date`);
      }

      const bal = await readLedgerBalance(facilityId, grn.id, session);
      if (bal.total <= 0) throw new Error(`Cannot transfer ownership: No stock remaining in GRN '${grn.grnNumber}'`);
      const prevStock = { total: bal.total, smallBags: bal.smallBags, bigBags: bal.bigBags };

      const isVerified = resolveStoredCompositionVerified({
        isCompositionVerified: grn.isCompositionVerified ?? null,
        bagType: grn.bagType, bags: grn.bags, smallBags: grn.smallBags, bigBags: grn.bigBags,
      });
      validateTransferBagConfirmation(input, bal.total, grn.grnNumber, isVerified);
      validateTransferRepack(input, bal.total, grn.grnNumber);

      const isHybrid = input.sourceBagType === 'Hybrid' || grn.bagType === 'Hybrid' || isHybridBagCategory(input.sourceBagCategory);
      const confSmall = isHybrid ? bal.total : (typeof input.confirmedSmallBags === 'number' ? input.confirmedSmallBags : bal.smallBags);
      const confBig = isHybrid ? 0 : (typeof input.confirmedBigBags === 'number' ? input.confirmedBigBags : bal.bigBags);

      const movementId = `mov-${randomUUID()}`;
      const isExplicitRepack = input.isRepackSelected !== undefined
        ? Boolean(input.isRepackSelected)
        : (typeof input.repackedSmallBags === 'number' || typeof input.repackedBigBags === 'number' || typeof input.repackedQuantity === 'number');
      const isRepackedHybrid = isExplicitRepack
        ? input.resultingBagType === 'Hybrid' || (!input.resultingBagType && isHybrid)
        : isHybrid;
      const resultingBagType = isExplicitRepack
        ? (input.resultingBagType ?? (isHybrid ? 'Hybrid' : 'S/B'))
        : (isHybrid ? 'Hybrid' : 'S/B');
      const finalSmall = isRepackedHybrid
        ? (isExplicitRepack ? (input.repackedQuantity ?? confSmall) : confSmall)
        : (isExplicitRepack && typeof input.repackedSmallBags === 'number' ? input.repackedSmallBags : confSmall);
      const finalBig = isRepackedHybrid
        ? 0
        : (isExplicitRepack && typeof input.repackedBigBags === 'number' ? input.repackedBigBags : confBig);
      const finalChamber = input.destinationChamber ? input.destinationChamber.trim() : grn.chamber;

      const {
        effectiveObligation, transferHamaliShare, transferHamaliRate, transferCommodity, lockInwardHamaliRate, lockInwardHamaliAmount,
        totalDue, totalPaid, rentBal, incrementalBillAmount,
      } = await calculateTransferDues({
        facilityId, grn, bal, confSmall, confBig, isHybrid, isExplicitRepack, movementDate, input, userId, session,
      });

      const repackGenerationMode = input.hamaliGenerationMode ?? 'GENERATE';
      const repackHamali = await resolveMergeRepackHamali({
        commodityId: grn.commodityId, targetHamaliRate: grn.hamaliRate, isRepackSelected: isExplicitRepack,
        hamaliGenerationMode: repackGenerationMode,
        repackedSmallBags: finalSmall, repackedBigBags: finalBig,
        repackedBagCount: isRepackedHybrid ? finalSmall : undefined, totalMovedBags: finalSmall + finalBig, session,
      });

      const { paymentRecord, effectiveRentBal: initialRentBal } = await settleTransferRent({
        facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
        sourceCustomerId: grn.customerId, sourceCustomerName: grn.customerName,
        newCustomerId: newCustomer.id, newCustomerName: newCustomer.name,
        commodityId: grn.commodityId,
        commodityName: transferCommodity?.name || 'Commodity',
        chamber: finalChamber, resultingBagType, confSmall: finalSmall, confBig: finalBig,
        movementDate, totalDue, totalPaid, rentBal, incrementalBillAmount, skipZeroChallan: isExplicitRepack, input, userId, session,
      });

      const repackBill = repackHamali.isRepackingSelected && repackHamali.repackHamaliCharge > 0
        ? await createTargetRepackingBill({
            facilityId,
            targetGrn: {
              id: grn.id, grnNumber: grn.grnNumber, inwardReceiptNumber: grn.inwardReceiptNumber, date: grn.date,
              customerId: newCustomer.id, customerName: newCustomer.name, commodityId: grn.commodityId,
              commodityName: transferCommodity?.name || grn.commodityName || 'Commodity',
              chamber: finalChamber, bagType: resultingBagType as Grn['bagType'],
              rentType: grn.rentType, rentAmount: effectiveObligation,
              bags: grn.bags, smallBags: finalSmall, bigBags: finalBig,
            },
            moveDate: movementDate, movementId, repackHamali, resultingBagType,
            smallBags: finalSmall, bigBags: finalBig, userId, session,
          })
        : null;

      const twoBill = isExplicitRepack
        ? await applyTransferRepackTwoBillUpdates({
            facilityId, grn, newCustomer, balTotal: bal.total, confSmall, confBig, isHybrid,
            isRepackedHybrid, resultingBagType, finalSmall, finalBig, transferHamaliRate,
            newRepackHamaliRate: repackHamali.repackHamaliRate, settlementBilledAmount: incrementalBillAmount,
            movementId, hamaliGenerationMode: repackGenerationMode, input, movementDate, userId, session,
          })
        : null;
      const finalObligation = twoBill ? twoBill.updatedRentAmount : effectiveObligation;
      const effectiveRentBal = twoBill
        ? await refreshTransferRepackRentBalance({
            facilityId, grnId: grn.id, rentType: grn.rentType, updatedRentAmount: finalObligation,
            totalBags: finalSmall + finalBig, totalPaid: initialRentBal.totalPaid,
            zeroHamali: twoBill.zeroHamali, currentHamaliShare: transferHamaliShare, session,
          })
        : initialRentBal;

      await alignTransferLedger({
        facilityId, grn, movementId, movementDate, userId, bal,
        confSmall: finalSmall, confBig: finalBig, resultingBagType,
        destinationChamber: finalChamber, session,
      });

      const transferInvoiceNumber = await counterService.generateTransferInvoiceNumber(facilityId, movementDate, session);
      const transferDateStr = movementDate.toISOString().split('T')[0];
      const transferNote = formatTransferAuditNote({
        transferDateStr, fromName: grn.customerName, fromId: grn.customerId,
        toName: newCustomer.name, toId: newCustomer.id, totalBags: finalSmall + finalBig,
        smallBags: finalSmall, bigBags: finalBig, bagType: resultingBagType,
        transferInvoiceNumber, paymentRecord, effectiveRentBal, remarks: input.remarks,
      });
      const updatedRemarks = appendGrnRemarks(grn.remarks, transferNote);

      const updateFields = buildTransferGrnUpdateFields({
        newCustomer, finalChamber, resultingBagType, finalBags: finalSmall + finalBig, finalSmall, finalBig,
        updatedRemarks, referenceWeight: input.referenceWeight, effectiveObligation: finalObligation, isHybrid, input,
        existingGrnBags: grn.bags, isExplicitRepack, movementId, repackedCommodityHamaliRate: repackHamali.repackHamaliRate, lockInwardHamaliRate,
        lockInwardHamaliAmount: isExplicitRepack || twoBill?.zeroHamali ? 0 : lockInwardHamaliAmount,
        fallbackRates: twoBill?.fallbackRates, existingSmallBagPrice: grn.smallBagPrice, existingBigBagPrice: grn.bigBagPrice,
      });

      const updatedGrn = await GrnModel.findOneAndUpdate(
        { id: grn.id }, { $set: updateFields }, { session, new: true },
      ).lean().exec();

      const movementDoc = await createTransferMovement({
        movementId, facilityId, input, grn, newCustomer, bal, finalSmall, finalBig, finalChamber, resultingBagType,
        transferInvoiceNumber, effectiveRentBal, repackHamaliCharge: repackHamali.repackHamaliCharge,
        repackHamaliRate: repackHamali.repackHamaliRate, repackedCount: repackHamali.repackHamaliBags,
        isExplicitRepack, userId, session,
      });

      return {
        resultGrnDoc: updatedGrn as unknown, resultMovementDoc: movementDoc as unknown,
        resultPayment: paymentRecord, repackChallanNumber: repackBill?.challanNumber ?? null,
        previousStock: prevStock, idempotentHit: false,
      };
    },
    { retry: true },
  );

  const movementRecord = resultMovementDoc as InternalMovementRecord;
  const grnEntity = toGrnEntity(resultGrnDoc as import('../../../database/models/grn.model.js').GrnDoc);

  if (!idempotentHit) {
    await logTransferAuditEvent({
      userId, facilityId, grnEntity, movementRecord, previousStock, resultPayment, repackChallanNumber, input,
    });
  }

  return { grn: grnEntity, movement: movementRecord, payment: resultPayment };
}
