import type { ClientSession } from 'mongoose';
import { hasHybridAgreement, hybridSubscriptions, toExcludedPeriodKeys, type Grn } from '@cold-storage/contracts';
import { rentExtensionRepository } from '../rent/rent-extension.repository.js';
import type { TargetOldBagsBillSummary } from './target-prior-stock-bill.helper.js';

type Lot = Pick<Grn, 'id' | 'grnNumber' | 'date' | 'rentType' | 'hamaliRate' | 'bagPrice' | 'completedRentThrough' | 'hybridRenewals'>
  & { bagType: string };

export async function prepareHybridMovement(facilityId: string, lot: Lot, date: Date, bags: number,
  session: ClientSession, closingSource = false) {
  if (!hasHybridAgreement(lot)) return null;
  const extensions = await rentExtensionRepository.findExtensionsByGrn(facilityId, lot.id, session);
  const plan = hybridSubscriptions(lot, date, toExcludedPeriodKeys(extensions));
  const { amount, completedRentThrough } = plan.settle(bags, closingSource, lot.grnNumber);
  const bill: TargetOldBagsBillSummary = {
    amount, netRentAmount: amount, hamaliAmount: 0, hamaliRate: 0, hamaliBags: 0,
    smallBags: bags, bigBags: 0, bagType: 'Hybrid',
  };
  return { bill, completedRentThrough };
}
