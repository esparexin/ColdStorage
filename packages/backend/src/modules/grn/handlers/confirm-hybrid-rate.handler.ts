import {
  confirmHybridRateSchema, hybridRenewalsSchema, hybridSubscriptions, hasHybridAgreement,
  type HybridRenewal,
} from '@cold-storage/contracts';
import { readHybridHamali } from '../../common/hybrid-hamali.helper.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';

/** Confirm only the next unconfirmed calendar boundary. No stock, billing or payment writes. */
export async function confirmHybridRate(
  facilityId: string, grnId: string, input: Pick<HybridRenewal, 'start' | 'rate'>, userId: string,
) {
  const command = confirmHybridRateSchema.parse(input);
  return runInTransaction(async session => {
    const grn = await GrnModel.findOne({
      id: toEqId(grnId), facilityId: toEqId(facilityId), status: 'OPEN',
    }, null, { session }).exec();
    if (!grn || !hasHybridAgreement(grn)) throw new Error('Open Hybrid GRN required');
    const confirmedAt = new Date();
    const plan = hybridSubscriptions(grn.toObject(), confirmedAt);
    const existing = grn.hybridRenewals?.find(row => row.start === command.start);
    if (existing) {
      if (existing.rate !== command.rate) throw new Error('Hybrid renewal already confirmed at a different rate');
      return;
    }
    if (plan.pendingStart !== command.start) throw new Error('Hybrid renewal is not due for this date');
    const hamaliRate = await readHybridHamali(grn.commodityId, command.start, session);
    grn.hybridRenewals = hybridRenewalsSchema.parse([
      ...(grn.hybridRenewals ?? []), { ...command, hamaliRate, confirmedBy: userId, confirmedAt },
    ]);
    await grn.save({ session });
  }, { retry: true });
}
