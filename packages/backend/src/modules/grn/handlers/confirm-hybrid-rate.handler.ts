import {
  hybridSubscriptions, hybridNetRate, isHybridBagCategory, resolveCommodityRateAtDate,
  resolveCommodityHamaliRate, toKolkataDateParts, type HybridRenewal,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { CommodityRateModel } from '../../../database/models/commodity-rate.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';

export async function confirmHybridRate(facilityId: string, grnId: string,
  input: Pick<HybridRenewal, 'start' | 'rate'>, userId: string) {
  return runInTransaction(async session => {
    const filter = { facilityId: toEqId(facilityId), id: toEqId(grnId), status: 'OPEN' };
    const grn = await GrnModel.findOne(filter, null, { session }).lean().exec();
    if (!grn || !isHybridBagCategory(grn.bagType)) throw new Error('Open Hybrid GRN required');
    const confirmedAt = new Date();
    const { pending } = hybridSubscriptions(grn, confirmedAt);
    if (!pending?.renewal || pending.start !== input.start) throw new Error('Hybrid renewal is not due for this date');
    const commodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
    if (!commodity) throw new Error('Commodity not found');
    const docs = await CommodityRateModel.find({ commodityId: grn.commodityId, isActive: true }, null, { session }).lean().exec();
    const dated = (type: string) => resolveCommodityRateAtDate(docs.find(d => d.rentType === type), input.start)?.hamaliRate;
    const current = toKolkataDateParts(commodity.updatedAt)?.ymd;
    const configured = current && current <= input.start && (!commodity.isHamaliApplicable || commodity.hamaliRate)
      ? resolveCommodityHamaliRate(commodity) : null;
    const hamaliRate = (pending.monthly ? dated('Monthly') : null) ?? dated('Seasonal') ?? configured;
    if (hamaliRate == null) throw new Error('Missing historical Hamali for Hybrid renewal ' + input.start);
    hybridNetRate(input.rate, hamaliRate);
    const saved = await GrnModel.updateOne({ ...filter, 'hybridRenewals.start': { $ne: input.start } },
      { $push: { hybridRenewals: { ...input, hamaliRate, confirmedAt, confirmedBy: userId } } }, { session });
    if (saved.modifiedCount !== 1) throw new Error('Hybrid renewal already confirmed');
  });
}
