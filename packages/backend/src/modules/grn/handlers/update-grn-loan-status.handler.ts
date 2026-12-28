import { toKolkataDateParts, type Grn, type UpdateGrnLoanStatusInput } from '@cold-storage/contracts';
import { GrnModel } from '../../../database/models/grn.model.js';
import { auditService } from '../../audit/audit.service.js';
import { validateOperationalDate } from '../../common/operational-date.helper.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';
import { readLedgerBalance, readLedgerNetDelivered } from '../../inventory/ledger-balance.js';
import { toGrnEntity } from '../grn.mappers.js';

export async function updateGrnLoanStatus(
  facilityId: string,
  grnId: string,
  input: UpdateGrnLoanStatusInput,
  userId: string,
): Promise<Grn> {
  const { previousStatus, savedId } = await runInTransaction(async (session) => {
    const grn = await GrnModel.findOne({ id: grnId, facilityId }).session(session).exec();
    if (!grn) {
      throw new Error(`GRN '${grnId}' not found in facility '${facilityId}'`);
    }
    const prev = grn.loanStatus;
    const rawEventDate = input.actionDate ?? (input.loanStatus === 'CLEARED' ? input.settlement?.paymentDate : undefined);
    const eventDate = rawEventDate !== undefined ? validateOperationalDate(rawEventDate, { label: 'Loan action' }) : new Date();
    if (rawEventDate !== undefined) {
      const eventYmd = toKolkataDateParts(eventDate)?.ymd ?? '';
      const inwardYmd = toKolkataDateParts(grn.date)?.ymd ?? '';
      if (eventYmd && inwardYmd && eventYmd < inwardYmd) {
        throw new Error(`Loan action date cannot predate GRN '${grn.grnNumber}' receipt date`);
      }
    }
    grn.isBondForLoan = true;
    grn.loanStatus = input.loanStatus;
      if (input.bondNumber !== undefined && input.bondNumber !== null) {
        grn.bondNumber = input.bondNumber.trim() || null;
      }
      if (input.loanStatus === 'TAKEN') {
        grn.loanTakenAt = eventDate;
        grn.loanClearedAt = null;
      } else if (input.loanStatus === 'CLEARED') {
        grn.loanClearedAt = eventDate;
        if (input.settlement) {
          grn.loanSettlementAmount = input.settlement.amountPaid;
          grn.loanSettlementMode = input.settlement.paymentMode;
          grn.loanSettlementUtr = input.settlement.utrNumber?.trim() || null;
          grn.loanSettlementBankName = input.settlement.bankName?.trim() || null;
          grn.loanSettlementAccountNumber = input.settlement.accountNumber?.trim() || null;
          grn.loanSettlementIfsc = input.settlement.ifscCode?.trim() || null;
          grn.loanSettlementReceiverName = input.settlement.receiverName.trim();
          grn.loanSettlementReceiverAadhaar = input.settlement.receiverAadhaar?.trim() || null;
          grn.loanRemarks = input.settlement.remarks?.trim() || null;
        }
      } else if (input.loanStatus === 'NOT_TAKEN') {
        grn.loanTakenAt = null;
        grn.loanClearedAt = null;
        grn.loanSettlementAmount = null;
        grn.loanSettlementMode = null;
        grn.loanSettlementUtr = null;
        grn.loanSettlementBankName = null;
        grn.loanSettlementAccountNumber = null;
        grn.loanSettlementIfsc = null;
        grn.loanSettlementReceiverName = null;
        grn.loanSettlementReceiverAadhaar = null;
        grn.loanRemarks = null;
      }
      grn.updatedAt = new Date();
      await grn.save({ session });
      return { previousStatus: prev, savedId: grn.id };
  });

  const latest = await GrnModel.findOne({ id: savedId, facilityId }).lean().exec();
  if (!latest) throw new Error(`GRN '${grnId}' not found in facility '${facilityId}'`);
  await auditService.log({
    eventType: 'GRN_LOAN_STATUS_UPDATED',
    severity: 'INFO',
    userId,
    facilityId,
    resource: 'grn',
    resourceId: latest.id as string,
    details: {
      grnNumber: latest.grnNumber,
      bondNumber: latest.bondNumber,
      previousStatus,
      newStatus: latest.loanStatus,
      remarks: latest.loanRemarks,
      ...(input.settlement ? { settlement: input.settlement } : {}),
    },
  });
  const [netDelivered, balance] = await Promise.all([
    readLedgerNetDelivered(facilityId, savedId),
    readLedgerBalance(facilityId, savedId),
  ]);
  const closing = balance.total > 0 || latest.bags === 0 ? balance.total : Math.max(0, (latest.bags as number) - netDelivered.total);
  return toGrnEntity(latest, { netDeliveredBags: netDelivered.total, closingBags: closing });
}
