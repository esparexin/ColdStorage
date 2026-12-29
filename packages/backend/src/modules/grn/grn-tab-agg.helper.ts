import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { RentExtensionModel } from '../../database/models/rent-extension.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { ledgerSignedComposition } from '../inventory/ledger-polarity.js';
import { releasedHamaliSum, settlementHamaliSum } from '../rent/rent.repository.js';
import { CHALLAN_KIND_REGEX_EXPRS, NON_DELIVERY_CHALLAN_ID_EXPR } from './grn-list-query.helper.js';

export interface GrnDeliveryAggRow {
  _id: string;
  totalDelivered: number;
  outwardHamali: number;
  settlementHamali: number;
  totalRentCharge: number;
  totalTransferCharge: number;
  totalSortCharge: number;
  totalMergeCharge: number;
  totalRepackCharge: number;
}

export async function fetchGrnTabAggregations(params: {
  facilityId: string;
  needDeliveryAgg: boolean;
  needFinanceAggs: boolean;
  scopedIds: string[] | null;
}) {
  const { facilityId, needDeliveryAgg, needFinanceAggs, scopedIds } = params;
  const { isRepackId, isTransferId, isSortId, isMergeId } = CHALLAN_KIND_REGEX_EXPRS;
  const isNonDeliveryId = NON_DELIVERY_CHALLAN_ID_EXPR;
  const hasScopedRows = !scopedIds || scopedIds.length > 0;
  const ledgerMatch = scopedIds ? { facilityId, grnId: { $in: scopedIds } } : { facilityId };
  const challanMatch = scopedIds
    ? { facilityId, status: 'ISSUED', grnId: { $in: scopedIds } }
    : { facilityId, status: 'ISSUED' };

  return Promise.all([
    needDeliveryAgg && hasScopedRows
      ? DeliveryChallanModel.aggregate<GrnDeliveryAggRow>([
          { $match: challanMatch },
          {
            $group: {
              _id: '$grnId',
              totalDelivered: { $sum: { $cond: [isNonDeliveryId, 0, { $add: ['$smallBags', '$bigBags'] }] } },
              outwardHamali: releasedHamaliSum,
              settlementHamali: settlementHamaliSum,
              totalRentCharge: { $sum: { $cond: [isNonDeliveryId, 0, '$rentCharge'] } },
              totalTransferCharge: { $sum: { $cond: [isTransferId, '$rentCharge', 0] } },
              totalSortCharge: { $sum: { $cond: [isSortId, '$rentCharge', 0] } },
              totalMergeCharge: { $sum: { $cond: [isMergeId, '$rentCharge', 0] } },
              totalRepackCharge: { $sum: { $cond: [isRepackId, '$rentCharge', 0] } },
            },
          },
        ])
      : Promise.resolve([] as GrnDeliveryAggRow[]),
    needFinanceAggs
      ? RentPaymentModel.aggregate<{ _id: string; totalPaid: number }>([
          { $match: { facilityId } },
          { $group: { _id: '$grnId', totalPaid: { $sum: '$amountPaid' } } },
        ])
      : Promise.resolve([] as Array<{ _id: string; totalPaid: number }>),
    needFinanceAggs
      ? RentExtensionModel.aggregate<{ _id: string; amounts: number[] }>([
          { $match: { facilityId } },
          { $group: { _id: '$grnId', amounts: { $push: '$finalAmount' } } },
        ])
      : Promise.resolve([] as Array<{ _id: string; amounts: number[] }>),
    hasScopedRows
      ? InventoryTransactionModel.aggregate<{
          _id: string; small: number; big: number; hybrid: number; unclassified: number;
        }>([
          { $match: ledgerMatch },
          {
            $group: {
              _id: '$grnId',
              small: { $sum: ledgerSignedComposition.small },
              big: { $sum: ledgerSignedComposition.big },
              hybrid: { $sum: ledgerSignedComposition.hybrid },
              unclassified: { $sum: ledgerSignedComposition.unclassified },
            },
          },
        ])
      : Promise.resolve([] as Array<{ _id: string; small: number; big: number; hybrid: number; unclassified: number }>),
  ]);
}
