import { isHybridBagCategory, type SortingInvoiceDocumentDto } from '@cold-storage/contracts';
import { GrnModel } from '../../database/models/grn.model.js';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import {
  getFacilitySubHeader,
  getVerifiedOrganization,
} from './document-headers.helper.js';

/** Resolves original Small/Big bag counts from the outward repack leg or verified GRN split. */
export function resolveSortingOriginalBagSplit(params: {
  originalBagType: string;
  originalBags: number;
  variance: number;
  outwardSmall?: number | null;
  outwardBig?: number | null;
  grnSmall?: number | null;
  grnBig?: number | null;
  movedSmall?: number | null;
  movedBig?: number | null;
}): { originalSmallBags: number; originalBigBags: number } {
  if (params.originalBagType === 'Hybrid' || isHybridBagCategory(params.originalBagType)) {
    return { originalSmallBags: 0, originalBigBags: 0 };
  }
  const outSmall = params.outwardSmall ?? 0;
  const outBig = params.outwardBig ?? 0;
  if ((outSmall > 0 || outBig > 0) && outSmall + outBig === params.originalBags) {
    return { originalSmallBags: outSmall, originalBigBags: outBig };
  }
  if (
    params.grnSmall != null &&
    params.grnBig != null &&
    params.grnSmall + params.grnBig === params.originalBags
  ) {
    return { originalSmallBags: params.grnSmall, originalBigBags: params.grnBig };
  }
  const movedS = params.movedSmall ?? 0;
  const movedB = params.movedBig ?? 0;
  if (params.variance === 0 && (movedS > 0 || movedB > 0) && movedS + movedB === params.originalBags) {
    return { originalSmallBags: movedS, originalBigBags: movedB };
  }
  return { originalSmallBags: params.originalBags, originalBigBags: 0 };
}

export async function buildSortingInvoiceDto(
  facilityId: string,
  movementId: string,
  userId: string,
): Promise<SortingInvoiceDocumentDto> {
  const organization = await getVerifiedOrganization();
  const facility = await getFacilitySubHeader(facilityId);

  const movement = await InternalMovementModel.findOne({ id: movementId, facilityId }).lean().exec();
  if (!movement) {
    throw new Error('MOVEMENT_NOT_FOUND: Sorting and repacking movement not found');
  }
  if (movement.movementType !== 'REPACK') {
    throw new Error('INVALID_MOVEMENT_TYPE: Specified movement is not a sorting or repacking movement');
  }

  const grn = await GrnModel.findOne({ id: movement.targetGrnId || movement.grnId, facilityId }).lean().exec();
  if (!grn) {
    throw new Error('GRN_NOT_FOUND: GRN record not found for repacking movement');
  }

  const repackedBags = movement.totalBagsMoved;
  const variance = movement.repackVariance ?? 0;
  const originalBags = movement.repackSourceBags && movement.repackSourceBags > 0
    ? movement.repackSourceBags
    : repackedBags - variance;

  const originalBagType = movement.sourceBagType || grn.bagType || 'S/B';
  const resultingBagType = movement.resultingBagType || grn.bagType || 'S/B';
  const outwardLeg = await InventoryTransactionModel.findOne({
    facilityId,
    referenceId: movementId,
    transactionType: 'OUTWARD_DELIVERY',
  }).lean().exec();
  const { originalSmallBags, originalBigBags } = resolveSortingOriginalBagSplit({
    originalBagType,
    originalBags,
    variance,
    outwardSmall: outwardLeg?.smallQuantity,
    outwardBig: outwardLeg?.bigQuantity,
    grnSmall: grn.smallBags,
    grnBig: grn.bigBags,
    movedSmall: movement.smallBagsMoved,
    movedBig: movement.bigBagsMoved,
  });

  const sortingLaborCharge = movement.sortingLaborCharge ?? movement.hamaliCharge ?? 0;
  const sortingLaborRate = movement.hamaliRate ?? 0;
  const bardanaCharge = movement.bardanaCharge ?? 0;
  const newBagsSupplied = movement.newBagsSupplied ?? 0;
  const newBagRate = movement.newBagRate ?? 0;
  const totalServiceCharge = movement.totalServiceCharge && movement.totalServiceCharge > 0
    ? movement.totalServiceCharge
    : sortingLaborCharge + bardanaCharge;

  return {
    organization,
    facility,
    sortingInvoiceNumber: movement.sortingInvoiceNumber || `SRT-INV-GEN-${movement.id.slice(-4)}`,
    movementDate: movement.movementDate,
    grnNumber: grn.grnNumber,
    commodityName: grn.commodityName,
    chamber: movement.destinationChamber || grn.chamber,
    storageMark: grn.storageMark || grn.grnNumber,
    partyMark: grn.partyMark || null,
    customerId: grn.customerId,
    customerName: grn.customerName,
    originalBags,
    originalSmallBags,
    originalBigBags,
    originalBagType,
    repackedBags,
    repackedSmallBags: movement.smallBagsMoved || 0,
    repackedBigBags: movement.bigBagsMoved || 0,
    resultingBagType,
    variance,
    varianceReason: movement.remarks?.includes('(Variance:')
      ? movement.remarks.replace(/.*\((Variance:\s*[^)]+)\).*/, '$1')
      : null,
    sortingLaborRate,
    sortingLaborCharge,
    newBagsSupplied,
    newBagRate,
    bardanaCharge,
    totalServiceCharge,
    remarks: movement.remarks || null,
    generatedAt: new Date(),
    generatedBy: userId,
  };
}
