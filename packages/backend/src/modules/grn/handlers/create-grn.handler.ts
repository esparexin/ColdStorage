import { randomUUID } from 'node:crypto';
import {
  buildInwardReceiptNumber,
  getFinancialYearKey,
  isHybridBagCategory,
  type CreateGrnInput, type Grn, type GrnAcknowledgement,
} from '@cold-storage/contracts';
import { GrnModel, type GrnDoc } from '../../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { auditService } from '../../audit/audit.service.js';
import { toGrnAcknowledgement, toGrnEntity } from '../grn.mappers.js';
import { prepareCreateGrnValues } from '../grn-deps.helper.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';
import { toEqId } from '../../../utils/query-sanitizer.js';

export interface CreateGrnOptions {
  /** Fail closed when true (interactive writes). False keeps the CSV legacy path. */
  requireRates?: boolean;
  historicalImport?: boolean;
}

export async function createGrn(
  facilityId: string,
  input: CreateGrnInput,
  userId: string,
  opts?: CreateGrnOptions,
): Promise<{ grn: Grn; acknowledgement: GrnAcknowledgement }> {
  // 1-6. Master data, rate validation, operational date, bag composition & hamali resolution
  const {
    customer, commodity, inwardDate, effectiveBagType, composition, isCompositionVerified,
    smallBagWeight, bigBagWeight, rentType, rentMonths, finalRentAmount, hamaliRate, hamaliAmount,
  } = await prepareCreateGrnValues(facilityId, input, opts?.requireRates ?? false, opts?.historicalImport);

  const id = `grn-${randomUUID()}`;

  // 7. Atomic transaction for counter increments and GRN persistence
  const createdDoc: GrnDoc = await runInTransaction(
    async (session) => {
        // GR Number is operator-entered (four digits, contract-validated) and is the sole business key.
        // Uniqueness is per facility; the unique index is the concurrent-write backstop.
        const grnNumber = input.grnNumber;
        const existingGrn = await GrnModel.findOne({ facilityId: toEqId(facilityId), grnNumber: toEqId(grnNumber) }, null, { session });
        if (existingGrn) {
          throw new Error(`GRN '${grnNumber}' already exists for this facility.`);
        }

        // Inward Receipt Number is derived from the GR Number (P0 amendment, see
        // docs/00-p0-lock.md). The GR Number is the sole business key, is operator
        // entered as exactly four digits (grnNumberInputSchema) and is unique per
        // facility, so the derived receipt is unique per facility and needs no
        // sequence counter.
        const fy = getFinancialYearKey(inwardDate);
        const inwardReceiptNumber = buildInwardReceiptNumber(fy, grnNumber);

        const existing = await GrnModel.findOne({ facilityId, inwardReceiptNumber }, null, { session });
        if (existing) {
          throw new Error(`Inward Receipt Number '${inwardReceiptNumber}' already exists for this facility.`);
        }

        // Bond # is reference-only and is not minted per receipt: the GR Number is the sole business
        // key and is what the Bonds UI displays in the Bond # column. A value supplied by a legacy
        // CSV import is preserved as reference text; nothing new is generated.
        const bondNumber = input.isBondForLoan ? input.bondNumber?.trim() || null : null;

        const docs = await GrnModel.create(
          [
            {
              id,
              facilityId,
              grnNumber,
              inwardReceiptNumber,
              date: inwardDate,
              customerId: customer.id,
              customerName: customer.name,
              commodityId: commodity.id,
              commodityName: commodity.name,
              chamber: input.chamber.trim(),
              bags: input.bags,
              bagType: effectiveBagType,
              smallBags: composition.smallBags,
              bigBags: composition.bigBags,
              isCompositionVerified,
              smallBagWeight,
              bigBagWeight,
              totalBagsWeight: input.totalBagsWeight ?? null,
              rentType,
              rentMonths,
              rentAmount: finalRentAmount,
              bagPrice: input.bagPrice ?? null,
              smallBagPrice: input.smallBagPrice ?? null,
              bigBagPrice: input.bigBagPrice ?? null,
              hamaliRate,
              hamaliAmount,
              activeHamaliRate: opts?.historicalImport ? null : hamaliRate,
              gpNumber: input.gpNumber?.trim() || null,
              storageMark: input.storageMark?.trim() || null,
              partyMark: input.partyMark?.trim() || null,
              marks: input.marks?.trim() || [input.storageMark?.trim(), input.partyMark?.trim()].filter(Boolean).join(' / ') || null,
              vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || null,
              remarks: input.remarks?.trim() || null,
              status: 'OPEN',
              bondNumber,
              isBondForLoan: Boolean(input.isBondForLoan),
              loanStatus: input.isBondForLoan ? (input.loanStatus && input.loanStatus !== 'NONE' ? input.loanStatus : 'NOT_TAKEN') : 'NONE',
              loanBankName: input.loanBankName?.trim() || null,
              loanReferenceNumber: input.loanReferenceNumber?.trim() || null,
              loanRemarks: input.loanRemarks?.trim() || null,
              loanTakenAt: input.isBondForLoan && input.loanStatus === 'TAKEN' ? inwardDate : null,
              loanClearedAt: null,
              createdBy: userId,
            },
          ],
          { session },
        );

        const created = docs[0];

        // Four-bucket intake: confirmed S/B -> small/big, Hybrid -> hybrid, unverified -> unclassified.
        const isHybrid = isHybridBagCategory(effectiveBagType);
        const inSmall = isCompositionVerified && !isHybrid ? composition.smallBags : 0;
        const inBig = isCompositionVerified && !isHybrid ? composition.bigBags : 0;
        const inHybrid = isHybrid ? input.bags : 0;
        const inUnclassified = !isHybrid && !isCompositionVerified ? input.bags : 0;
        await InventoryTransactionModel.create(
          [
            {
              id: `tx-${randomUUID()}`,
              facilityId,
              grnId: id,
              grnNumber,
              chamber: input.chamber.trim(),
              commodityId: commodity.id,
              bagType: effectiveBagType,
              transactionType: 'INWARD_PUTAWAY' as const,
              smallQuantity: inSmall,
              bigQuantity: inBig,
              hybridQuantity: inHybrid,
              unclassifiedQuantity: inUnclassified,
              referenceType: 'PUT_AWAY' as const,
              referenceId: id,
              notes: null,
              createdBy: userId,
              createdAt: inwardDate,
            },
          ],
          { session, ordered: true },
        );
        return created;
    },
    { retry: true },
  );

  const grn = toGrnEntity(createdDoc);
  const acknowledgement = toGrnAcknowledgement(grn);

  await auditService.log({
    eventType: 'GRN_CREATED', severity: 'INFO', userId, facilityId, resource: 'grn', resourceId: grn.id,
    details: { grnNumber: grn.grnNumber, bondNumber: grn.bondNumber, bags: grn.bags, customerId: grn.customerId, chamber: grn.chamber },
  });

  return { grn, acknowledgement };
}
