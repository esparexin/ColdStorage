import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import { toOperationalBagType, type Grn, type SortGrnInput } from '@cold-storage/contracts';
import type { GrnDoc } from '../../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { auditService } from '../../audit/audit.service.js';
import { resolveCentralizedHybridRates } from '../movement-historical-rent.helper.js';

export interface SortConfirmationResult {
  updateFields: Record<string, unknown>;
}

/**
 * Applies verified bag composition / Hybrid conversion rules for Sorting Step 1 and synchronizes
 * `InventoryTransactionModel` when Type 1 confirmation diverges from the placeholder ledger.
 */
export async function applySortBagConfirmationAndLedger(params: {
  facilityId: string;
  grn: GrnDoc;
  bal: { total: number; smallBags: number; bigBags: number };
  input: SortGrnInput;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<SortConfirmationResult> {
  const { facilityId, grn, bal, input, userId, session } = params;
  const isVerified = grn.isCompositionVerified === true;
  const previousBagType = grn.bagType;
  const expectedBagType = toOperationalBagType(previousBagType);
  if (isVerified && input.confirmedBagType !== expectedBagType) {
    throw new Error(
      `CONFIRMATION_MISMATCH: Confirmed bag type (${input.confirmedBagType}) does not match existing bag type (${grn.bagType})`,
    );
  }

  const now = new Date();
  const updateFields: Record<string, unknown> = {
    isSorted: true,
    sortedAt: now,
    updatedAt: now,
  };
  let targetLedgerSmall = bal.smallBags;
  let targetLedgerBig = bal.bigBags;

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
    Object.assign(updateFields, { bagType: 'S/B', smallBags: small, bigBags: big, isCompositionVerified: true });
    targetLedgerSmall = small;
    targetLedgerBig = big;
  } else if (input.confirmedBagType === 'Hybrid') {
    const { seasonalRate, monthlyRate, flatRate } = await resolveCentralizedHybridRates({
      commodityId: grn.commodityId,
      grn: {
        bagType: previousBagType, rentType: grn.rentType, date: grn.date,
        bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
      },
      asOfDate: now,
      explicitBagPrice: input.bagPrice,
      explicitSeasonalBagPrice: input.seasonalBagPrice,
      explicitMonthlyBagPrice: input.monthlyBagPrice,
    });
    grn.bagType = 'Hybrid';
    grn.smallBags = 0;
    grn.bigBags = 0;
    grn.isCompositionVerified = true;
    grn.bagPrice = flatRate;
    grn.smallBagPrice = seasonalRate;
    grn.bigBagPrice = monthlyRate;
    Object.assign(updateFields, {
      bagType: 'Hybrid', smallBags: 0, bigBags: 0, isCompositionVerified: true,
      bagPrice: flatRate, smallBagPrice: seasonalRate, bigBagPrice: monthlyRate,
    });
    targetLedgerSmall = bal.total;
    targetLedgerBig = 0;
  }

  if (typeof input.totalBagsWeight === 'number' && input.totalBagsWeight > 0) {
    grn.totalBagsWeight = input.totalBagsWeight;
    updateFields.totalBagsWeight = input.totalBagsWeight;
  }

  const ledgerMismatch =
    !isVerified &&
    (bal.smallBags !== targetLedgerSmall ||
      bal.bigBags !== targetLedgerBig ||
      input.confirmedBagType === 'Hybrid');
  if (ledgerMismatch) {
    const sortRefId = `mov-srt-${randomUUID()}`;
    await InventoryTransactionModel.create(
      [
        {
          id: `tx-out-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
          chamber: grn.chamber, commodityId: grn.commodityId, bagType: previousBagType,
          transactionType: 'OUTWARD_DELIVERY', smallQuantity: bal.smallBags, bigQuantity: bal.bigBags,
          referenceType: 'DELIVERY', referenceId: sortRefId,
          notes: `[SORTING VERIFICATION OUT] Lot ${grn.grnNumber}: unverified stock ${bal.total}`,
          createdBy: userId, createdAt: now,
        },
        {
          id: `tx-in-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
          chamber: grn.chamber, commodityId: grn.commodityId, bagType: String(updateFields.bagType ?? previousBagType),
          transactionType: 'INWARD_PUTAWAY', smallQuantity: targetLedgerSmall, bigQuantity: targetLedgerBig,
          referenceType: 'PUT_AWAY', referenceId: sortRefId,
          notes: `[SORTING VERIFICATION IN] Lot ${grn.grnNumber}: confirmed (${targetLedgerSmall}S/${targetLedgerBig}B)`,
          createdBy: userId, createdAt: now,
        },
      ],
      { session, ordered: true },
    );
  }

  return { updateFields };
}

export async function logSortAuditEvent(params: {
  userId: string;
  facilityId: string;
  resultGrn: Grn;
  previousStock: { total: number; smallBags: number; bigBags: number };
  input: SortGrnInput;
  resultDeliveryId?: string;
  resultChallanNumber?: string;
  resultReceiptNumber?: string;
  billedAmount: number;
}): Promise<void> {
  const { userId, facilityId, resultGrn, previousStock, input, resultDeliveryId, resultChallanNumber, resultReceiptNumber, billedAmount } = params;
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
      billReferences: {
        deliveryId: resultDeliveryId, challanNumber: resultChallanNumber, receiptNumber: resultReceiptNumber,
        billedAmount, paymentDecision: input.paymentDecision, paymentMode: input.paymentMode,
      },
      confirmedBagType: input.confirmedBagType,
      confirmedBags: input.confirmedBags,
      totalBagsWeight: resultGrn.totalBagsWeight,
      billedAmount,
      deliveryId: resultDeliveryId,
      challanNumber: resultChallanNumber,
      receiptNumber: resultReceiptNumber,
    },
  });
}
