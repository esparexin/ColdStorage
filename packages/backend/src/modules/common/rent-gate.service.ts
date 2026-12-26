import type { ClientSession } from 'mongoose';
import type { RentType } from '@cold-storage/contracts';
import { computeRentBalance, type RentBalance } from './rent-balance.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { rentRepository } from '../rent/rent.repository.js';
import { rentExtensionRepository } from '../rent/rent-extension.repository.js';

export type RentGateResult = RentBalance;

/** The GRN shape this gate needs; rentType now participates in the base. */
export interface RentGateGrn {
  id: string;
  grnNumber: string;
  rentAmount: number | null;
  rentType: RentType;
  commodityId: string;
  bags: number;
  hamaliRate?: number | null;
  hamaliAmount?: number | null;
}

/**
 * Outward movement rent resolver.
 *
 * The obligation is resolved through the rent-obligation SSOT
 * (`resolveTotalRentObligation` via the extension repository), so this gate can
 * no longer disagree with the rent summary, the payment collector, the storage
 * audit or the merge/transfer flows.
 *
 * Before W2 this passed only `{ id, rentAmount }`, so for a GRN whose rent is
 * carried on its outward challans (stored `rentAmount = 0`) it computed a
 * ZERO obligation. Production GRN 0015 is that shape: 422250 of outward rent
 * already collected, reported here as owing nothing, and the balance handed
 * back to the delivery ledger was materially wrong.
 */
export async function assertRentAllowedForOutward(
  facilityId: string,
  grn: RentGateGrn,
  session?: ClientSession,
): Promise<RentGateResult> {
  const agg = await RentPaymentModel.aggregate([
    { $match: { facilityId, grnId: grn.id } },
    { $group: { _id: null, total: { $sum: '$amountPaid' } } },
  ]).session(session ?? null);

  const outwardInfo = await rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session);
  const totalDue = await rentExtensionRepository.resolveTotalDue(
    facilityId,
    {
      id: grn.id,
      rentAmount: grn.rentAmount,
      rentType: grn.rentType,
      outwardRentCharges: outwardInfo.total,
      outwardHamali: outwardInfo.outwardHamali,
      settlementHamali: outwardInfo.settlementHamali,
      transferCharges: outwardInfo.transferTotal,
      sortCharges: outwardInfo.sortTotal,
      mergeCharges: outwardInfo.mergeTotal,
      repackCharges: outwardInfo.repackTotal,
    },
    session,
  );
  const balance = computeRentBalance(totalDue, agg[0]?.total ?? 0);

  return balance;
}
