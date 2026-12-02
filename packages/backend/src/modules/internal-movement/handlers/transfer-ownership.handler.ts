import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import {
  appendGrnRemarks, calculateHamaliAmount, isHybridBagCategory,
  resolveStoredCompositionVerified,
  type TransferOwnershipInput, type Grn, type InternalMovementRecord, type RentPayment,
} from '@cold-storage/contracts';
import { GrnModel } from '../../../database/models/grn.model.js';
import { readLedgerBalance } from '../../inventory/ledger-balance.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { withMongoRetry } from '../../common/mongo-retry.helper.js';
import { counterService } from '../../common/counter.service.js';
import {
  alignTransferLedger,
  buildTransferGrnUpdateFields,
  calculateTransferDues,
  createTransferMovement,
  formatTransferAuditNote,
  settleTransferRent,
} from './transfer-ownership.helper.js';
import { validateTransferBagConfirmation, validateTransferRepack } from './transfer-ownership-validation.helper.js';
import { loadTransferGrnAndCustomer, logTransferAuditEvent } from '../transfer-audit.helper.js';

export async function transferOwnership(
  facilityId: string,
  input: TransferOwnershipInput,
  userId: string,
): Promise<{ grn: Grn; movement: InternalMovementRecord; payment?: RentPayment }> {
  const session = await mongoose.startSession();
  let resultGrnDoc!: unknown;
  let resultMovementDoc!: unknown;
  let resultPayment: RentPayment | undefined;
  let previousStock = { total: 0, smallBags: 0, bigBags: 0 };

  try {
    await withMongoRetry(() =>
      session.withTransaction(async () => {
      const { grn, newCustomer } = await loadTransferGrnAndCustomer(facilityId, input, session);

      const bal = await readLedgerBalance(facilityId, grn.id, session);
      if (bal.total <= 0) {
        throw new Error(`Cannot transfer ownership: No stock remaining in GRN '${grn.grnNumber}'`);
      }
      previousStock = { total: bal.total, smallBags: bal.smallBags, bigBags: bal.bigBags };

      // Unverified lots must not transfer silently; verified lots stay compatible.
      const isVerified = resolveStoredCompositionVerified({
        isCompositionVerified: grn.isCompositionVerified ?? null,
        bagType: grn.bagType,
        bags: grn.bags,
        smallBags: grn.smallBags,
        bigBags: grn.bigBags,
      });
      validateTransferBagConfirmation(input, bal.total, grn.grnNumber, isVerified);
      validateTransferRepack(input, bal.total, grn.grnNumber);

      const movementDate = new Date(input.movementDate);
      const isHybrid = input.sourceBagType === 'Hybrid' || grn.bagType === 'Hybrid' || isHybridBagCategory(input.sourceBagCategory);
      const confSmall = isHybrid ? bal.total : (typeof input.confirmedSmallBags === 'number' ? input.confirmedSmallBags : bal.smallBags);
      const confBig = isHybrid ? 0 : (typeof input.confirmedBigBags === 'number' ? input.confirmedBigBags : bal.bigBags);

      const { effectiveObligation, transferHamaliShare, transferCommodity, totalDue, totalPaid, rentBal } =
        await calculateTransferDues({
          facilityId, grn, bal, confSmall, confBig, isHybrid, movementDate, input, session,
        });

      const movementId = `mov-${randomUUID()}`;
      // Repacking / Rebagging during Ownership Transfer:
      // If the buyer/seller agreed on physical rebagging as part of the ownership transfer,
      // the resulting bag composition and counts are applied. Otherwise, the confirmed stock
      // composition is retained.
      const isRepackedHybrid = input.resultingBagType === 'Hybrid' || (!input.resultingBagType && isHybrid);
      const resultingBagType = input.resultingBagType ?? (isHybrid ? 'Hybrid' : 'S/B');
      const finalSmall = isRepackedHybrid
        ? (input.repackedQuantity ?? confSmall)
        : (typeof input.repackedSmallBags === 'number' ? input.repackedSmallBags : confSmall);
      const finalBig = isRepackedHybrid
        ? 0
        : (typeof input.repackedBigBags === 'number' ? input.repackedBigBags : confBig);
      const finalChamber = input.destinationChamber ? input.destinationChamber.trim() : grn.chamber;
      const isExplicitRepack =
        typeof input.repackedSmallBags === 'number' ||
        typeof input.repackedBigBags === 'number' ||
        typeof input.repackedQuantity === 'number';
      const isHamaliApp =
        transferCommodity?.isHamaliApplicable ?? ((transferCommodity?.hamaliRate ?? 0) > 0);
      const repackHamaliRate = isHamaliApp ? (transferCommodity?.hamaliRate ?? 0) : 0;
      const repackedCount = isRepackedHybrid
        ? (input.repackedQuantity ?? (finalSmall + finalBig))
        : (finalSmall + finalBig);
      const repackHamaliCharge =
        isExplicitRepack && repackHamaliRate > 0 ? calculateHamaliAmount(repackedCount, repackHamaliRate) : 0;

      // 2. Settlement gate: Settles dues under SETTLE_NOW or carries forward under AGREED_PENDING
      const { paymentRecord, effectiveRentBal } = await settleTransferRent({
        facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
        sourceCustomerId: grn.customerId, sourceCustomerName: grn.customerName,
        newCustomerId: newCustomer.id, newCustomerName: newCustomer.name,
        commodityId: grn.commodityId,
        commodityName: (transferCommodity as { name?: string } | null)?.name || 'Commodity',
        chamber: finalChamber, resultingBagType,
        confSmall: finalSmall, confBig: finalBig,
        movementDate, totalDue, totalPaid,
        rentBal, input, userId, session,
        effectiveObligation, transferHamaliShare,
      });

      // Align inventory ledger: atomically decants original stock and puts away confirmed/repacked stock
      await alignTransferLedger({
        facilityId, grn, movementId, movementDate, userId, bal,
        confSmall: finalSmall, confBig: finalBig, resultingBagType,
        destinationChamber: finalChamber, session,
      });

      const transferInvoiceNumber = await counterService.generateTransferInvoiceNumber(
        facilityId,
        movementDate,
        session,
      );
      const transferFeePerBag = input.transferFeePerBag ?? 0;
      const transferFeeCharged =
        input.totalTransferFee != null
          ? input.totalTransferFee
          : (transferFeePerBag > 0 ? transferFeePerBag * bal.total : 0);
      const feePayer = input.feePaidBy ?? null;

      const transferDateStr = movementDate.toISOString().split('T')[0];
      const transferNote = formatTransferAuditNote({
        transferDateStr,
        fromName: grn.customerName,
        fromId: grn.customerId,
        toName: newCustomer.name,
        toId: newCustomer.id,
        totalBags: finalSmall + finalBig,
        smallBags: finalSmall,
        bigBags: finalBig,
        bagType: resultingBagType,
        transferInvoiceNumber,
        transferFeeCharged,
        feePayer,
        paymentRecord,
        effectiveRentBal,
        remarks: input.remarks,
      });
      const updatedRemarks = appendGrnRemarks(grn.remarks, transferNote);

      const updateFields = buildTransferGrnUpdateFields({
        newCustomer, finalChamber, resultingBagType,
        finalBags: finalSmall + finalBig, finalSmall, finalBig,
        updatedRemarks, referenceWeight: input.referenceWeight,
        effectiveObligation, isHybrid, input,
        repackHamaliCharge, repackHamaliRate,
      });

      const updatedGrn = await GrnModel.findOneAndUpdate(
        { id: grn.id },
        { $set: updateFields },
        { session, new: true },
      ).lean().exec();

      resultGrnDoc = updatedGrn;
      resultPayment = paymentRecord;

      resultMovementDoc = await createTransferMovement({
        movementId, facilityId, input, grn, newCustomer, bal,
        finalSmall, finalBig, finalChamber, resultingBagType,
        transferInvoiceNumber, transferFeeCharged, feePayer,
        effectiveRentBal,
        repackHamaliCharge, repackHamaliRate, repackedCount, isExplicitRepack,
        userId, session,
      });
    }),
    );
  } finally {
    await session.endSession();
  }

  const movementRecord = resultMovementDoc as InternalMovementRecord;
  const grnEntity = toGrnEntity(resultGrnDoc as import('../../../database/models/grn.model.js').GrnDoc);

  await logTransferAuditEvent({
    userId, facilityId, grnEntity, movementRecord, previousStock, resultPayment, input,
  });

  return { grn: grnEntity, movement: movementRecord, payment: resultPayment };
}
