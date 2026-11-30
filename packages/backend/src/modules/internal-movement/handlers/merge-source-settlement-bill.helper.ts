import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { isHybridBagCategory } from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { counterService } from '../../common/counter.service.js';
import type { LedgerBalance } from '../../inventory/ledger-balance.js';
import type { MergeSourceGrn, SourceRentResolution } from './merge-grn.helper.js';

export interface CreateMergeSourceSettlementBillParams {
  facilityId: string;
  sourceGrn: MergeSourceGrn;
  targetGrnNumber: string;
  movementDate: Date;
  ledgerBalance: LedgerBalance;
  rentResolution: SourceRentResolution;
  resolvedBagType: string;
  userId: string;
  session: mongoose.ClientSession;
  confirmedSmallBags?: number;
  confirmedBigBags?: number;
}

/**
 * Creates an authoritative settlement delivery challan / rent bill for a merged-out source GRN.
 * This ensures that historical expired storage rent dues appear on the Rent ledger as an actionable
 * 'Pending Due' with an interactive 'Collect Rent / Pay Now' card, leading directly to official
 * Cash Memo (#RRCPT) issuance.
 */
export async function createMergeSourceSettlementBill(
  params: CreateMergeSourceSettlementBillParams,
): Promise<string | null> {
  const {
    facilityId,
    sourceGrn,
    targetGrnNumber,
    movementDate,
    ledgerBalance,
    rentResolution,
    resolvedBagType,
    userId,
    session,
  } = params;

  if (ledgerBalance.total <= 0) return null;

  const isHybrid = resolvedBagType === 'Hybrid' || isHybridBagCategory(resolvedBagType);
  const smallBags = isHybrid ? ledgerBalance.total : (params.confirmedSmallBags ?? ledgerBalance.smallBags);
  const bigBags = isHybrid ? 0 : (params.confirmedBigBags ?? ledgerBalance.bigBags);

  if (smallBags + bigBags <= 0) return null;

  const challanNumber = await counterService.generateDeliveryChallanNumber(
    facilityId,
    movementDate,
    session,
  );

  const deliveryId = `del-mrg-${randomUUID()}`;

  await DeliveryChallanModel.create(
    [
      {
        id: deliveryId,
        facilityId,
        challanNumber,
        date: movementDate,
        grnId: sourceGrn.id,
        grnNumber: sourceGrn.grnNumber,
        customerId: sourceGrn.customerId || '',
        customerName: sourceGrn.customerName || 'N/A',
        commodityId: sourceGrn.commodityId,
        commodityName: (sourceGrn as { commodityName?: string }).commodityName || 'Commodity',
        chamber: sourceGrn.chamber || 'N/A',
        bagType: resolvedBagType,
        smallBags,
        bigBags,
        marks: sourceGrn.remarks || null,
        gpNumber: null,
        rentCharge: rentResolution.effectiveRentAmount,
        status: 'ISSUED',
        issuedBy: userId,
        remarks: `Consignment Merge Settlement into GRN ${targetGrnNumber}`,
      },
    ],
    { session, ordered: true },
  );

  return challanNumber;
}
