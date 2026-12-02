import mongoose from 'mongoose';
import {
  toOperationalBagType,
  type Grn,
  type RentPayment,
  type SortGrnInput,
  type SortGrnResult,
} from '@cold-storage/contracts';
import { GrnModel } from '../../../database/models/grn.model.js';
import { auditService } from '../../audit/audit.service.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { readLedgerBalance } from '../../inventory/ledger-balance.js';
import { withMongoRetry } from '../../common/mongo-retry.helper.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { settleSortHistoricalDue } from '../sort-grn.helper.js';

export async function executeSortGrn(
  facilityId: string,
  input: SortGrnInput,
  userId: string,
): Promise<SortGrnResult> {
  const session = await mongoose.startSession();
  let resultGrn!: Grn;
  let resultPayment: RentPayment | undefined = undefined;
  let resultReceiptNumber: string | undefined = undefined;
  let billedAmount = 0;
  let previousStock = { total: 0, smallBags: 0, bigBags: 0 };

  try {
    await withMongoRetry(() =>
      session.withTransaction(async () => {
        const grn = await GrnModel.findOne({ id: toEqId(input.grnId), facilityId: toEqId(facilityId) }, null, { session });
        if (!grn) {
          throw new Error(`GRN '${input.grnId}' not found in facility '${facilityId}'`);
        }
        if (grn.status === 'CLOSED') {
          throw new Error(`Cannot perform sorting on CLOSED GRN '${grn.grnNumber}'`);
        }
        if (grn.loanStatus === 'TAKEN') {
          throw new Error(`Cannot perform sorting: Active loan hold against GRN '${grn.grnNumber}'`);
        }
        if (grn.isSorted) {
          resultGrn = toGrnEntity(grn.toObject());
          return;
        }

        // 1. Mandatory Confirmation Check
        const bal = await readLedgerBalance(facilityId, grn.id, session);
        if (bal.total <= 0) {
          throw new Error(`Cannot perform sorting: No stock remaining in GRN '${grn.grnNumber}'`);
        }
        previousStock = { total: bal.total, smallBags: bal.smallBags, bigBags: bal.bigBags };
        if (input.confirmedBags !== bal.total) {
          throw new Error(
            `CONFIRMATION_MISMATCH: Confirmed bags (${input.confirmedBags}) does not match existing stock (${bal.total})`,
          );
        }

        const expectedBagType = toOperationalBagType(grn.bagType);
        if (input.confirmedBagType !== expectedBagType) {
          throw new Error(
            `CONFIRMATION_MISMATCH: Confirmed bag type (${input.confirmedBagType}) does not match existing bag type (${grn.bagType})`,
          );
        }

        // Validate and apply confirmed small and big bags composition for S/B lots when supplied.
        // Conforms strictly to @cold-storage/contracts SSOT:
        // When bag type and split are confirmed, persist exact counts and mark isCompositionVerified: true
        // so downstream displays (Acknowledgement Details, Consignment Register, Stock Overview) reflect verified state.
        if (
          input.confirmedBagType === 'S/B' &&
          (input.confirmedSmallBags != null || input.confirmedBigBags != null)
        ) {
          const small = input.confirmedSmallBags ?? 0;
          const big = input.confirmedBigBags ?? 0;
          if (small < 0 || big < 0 || !Number.isInteger(small) || !Number.isInteger(big)) {
            throw new Error('Confirmed small and big bags must be non-negative whole numbers');
          }
          if (small + big !== bal.total) {
            throw new Error(
              `CONFIRMATION_MISMATCH: Sum of small (${small}) and big (${big}) bags does not match existing stock (${bal.total})`,
            );
          }
          grn.bagType = 'S/B';
          grn.smallBags = small;
          grn.bigBags = big;
          grn.isCompositionVerified = true;
        } else if (input.confirmedBagType === 'Hybrid') {
          grn.bagType = 'Hybrid';
          grn.smallBags = 0;
          grn.bigBags = 0;
          grn.isCompositionVerified = true;
        }

        // Optional weight confirmation / update
        if (typeof input.totalBagsWeight === 'number' && input.totalBagsWeight > 0) {
          grn.totalBagsWeight = input.totalBagsWeight;
        }

        // 2. Rent Recalculation & Historical Settlement Gate (Excluding Active Subscription)
        const settled = await settleSortHistoricalDue({
          facilityId, grn, balTotal: bal.total, balSmall: bal.smallBags, balBig: bal.bigBags,
          input, userId, session,
        });
        billedAmount = settled.billedAmount;
        resultPayment = settled.resultPayment;
        resultReceiptNumber = settled.resultReceiptNumber;

        // 3. Mark sorting confirmation complete (active subscription continues post-repack)
        grn.isSorted = true;
        grn.sortedAt = new Date();
        grn.updatedAt = new Date();
        await grn.save({ session });

        resultGrn = toGrnEntity(grn.toObject());
      }),
    );
  } finally {
    await session.endSession();
  }

  await auditService.log({
    eventType: 'GRN_SORTED',
    severity: 'INFO',
    userId,
    facilityId,
    resource: 'grn',
    resourceId: resultGrn.id,
    details: {
      grnNumber: resultGrn.grnNumber,
      transactionType: 'SORTING',
      previousStock,
      confirmedBagComposition: {
        bagType: input.confirmedBagType, totalBags: input.confirmedBags,
        smallBags: input.confirmedSmallBags ?? null, bigBags: input.confirmedBigBags ?? null,
      },
      newStockComposition: {
        totalBags: resultGrn.bags, smallBags: resultGrn.smallBags, bigBags: resultGrn.bigBags, bagType: resultGrn.bagType,
      },
      billReferences: { receiptNumber: resultReceiptNumber, billedAmount, paymentMode: input.paymentMode },
      confirmedBagType: input.confirmedBagType,
      confirmedBags: input.confirmedBags,
      totalBagsWeight: resultGrn.totalBagsWeight,
      billedAmount,
      receiptNumber: resultReceiptNumber,
    },
  });

  return {
    grn: resultGrn,
    payment: resultPayment,
    receiptNumber: resultReceiptNumber,
    billedAmount,
    isSortingComplete: true,
  };
}
