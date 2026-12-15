import { hasHybridAgreement, type SortGrnInput, type SortGrnResult } from '@cold-storage/contracts';
import { GrnModel } from '../../../database/models/grn.model.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { readLedgerBalance } from '../../inventory/ledger-balance.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { settleSortHistoricalDue } from '../sort-grn.helper.js';
import { applySortBagConfirmationAndLedger, logSortAuditEvent } from './sort-grn-confirmation.helper.js';

export async function executeSortGrn(
  facilityId: string,
  input: SortGrnInput,
  userId: string,
): Promise<SortGrnResult> {
  const {
    resultGrn, resultPayment, resultReceiptNumber, resultDeliveryId, resultChallanNumber,
    billedAmount, previousStock, wasAlreadySorted,
  } = await runInTransaction(
    async (session) => {
      const grn = await GrnModel.findOneAndUpdate(
        { id: toEqId(input.grnId), facilityId: toEqId(facilityId) },
        { $set: { updatedAt: new Date() } },
        { session, new: true },
      );
      if (!grn) throw new Error(`GRN '${input.grnId}' not found in facility '${facilityId}'`);
      if (grn.status === 'CLOSED') throw new Error(`Cannot perform sorting on CLOSED GRN '${grn.grnNumber}'`);
      if (grn.loanStatus === 'TAKEN') throw new Error(`Cannot perform sorting: Active loan hold against GRN '${grn.grnNumber}'`);
      if (hasHybridAgreement(grn)) throw new Error('Submit Sorting & Repacking together for a manual Hybrid GRN');
      if (grn.isSorted) {
        return {
          resultGrn: toGrnEntity(grn.toObject()),
          resultPayment: undefined, resultReceiptNumber: undefined,
          resultDeliveryId: undefined, resultChallanNumber: undefined,
          billedAmount: 0, previousStock: { total: 0, smallBags: 0, bigBags: 0 },
          wasAlreadySorted: true,
        };
      }

      const bal = await readLedgerBalance(facilityId, grn.id, session);
      if (bal.total <= 0) throw new Error(`Cannot perform sorting: No stock remaining in GRN '${grn.grnNumber}'`);
      const previousStockSnapshot = { total: bal.total, smallBags: bal.smallBags, bigBags: bal.bigBags };
      if (input.confirmedBags !== bal.total) {
        throw new Error(`CONFIRMATION_MISMATCH: Confirmed bags (${input.confirmedBags}) does not match existing stock (${bal.total})`);
      }

      const { updateFields } = await applySortBagConfirmationAndLedger({ facilityId, grn, bal, input, userId, session });
      const settled = await settleSortHistoricalDue({
        facilityId, grn, balTotal: bal.total, balSmall: bal.smallBags, balBig: bal.bigBags, input, userId, session,
      });
      if (grn.hamaliAmount != null) {
        updateFields.hamaliAmount = grn.hamaliAmount;
        if (grn.hamaliRate != null) updateFields.hamaliRate = grn.hamaliRate;
      }

      const updatedDoc = await GrnModel.findOneAndUpdate(
        { id: grn.id, facilityId: toEqId(facilityId) },
        { $set: updateFields },
        { session, new: true },
      ).lean().exec();

      return {
        resultGrn: toGrnEntity(updatedDoc ?? grn.toObject()),
        resultPayment: settled.resultPayment,
        resultReceiptNumber: settled.resultReceiptNumber,
        resultDeliveryId: settled.resultDeliveryId,
        resultChallanNumber: settled.resultChallanNumber,
        billedAmount: settled.billedAmount,
        previousStock: previousStockSnapshot,
        wasAlreadySorted: false,
      };
    },
    { retry: true },
  );

  if (!wasAlreadySorted) {
    await logSortAuditEvent({
      userId, facilityId, resultGrn, previousStock, input,
      resultDeliveryId, resultChallanNumber, resultReceiptNumber, billedAmount,
    });
  }

  return {
    grn: resultGrn,
    payment: resultPayment,
    deliveryId: resultDeliveryId,
    challanNumber: resultChallanNumber,
    receiptNumber: resultReceiptNumber,
    billedAmount,
    isSortingComplete: true,
  };
}
