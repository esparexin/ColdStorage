import type { ClientSession } from 'mongoose';
import { resolveHybridBoundaryHamali, toKolkataDateParts } from '@cold-storage/contracts';
import { CommodityRateModel } from '../../database/models/commodity-rate.model.js';
import { CommodityModel } from '../../database/models/commodity.model.js';

export async function readHybridHamali(commodityId: string, date: Date | string, session: ClientSession) {
  const boundary = toKolkataDateParts(date);
  if (!boundary) throw new Error('Invalid Hybrid pricing date');
  const commodity = await CommodityModel.findOne({ id: commodityId }, null, { session }).lean().orFail();
  const versions = await CommodityRateModel.find({ commodityId, isActive: true }, null, { session }).lean();
  return resolveHybridBoundaryHamali(boundary.ymd, commodity, versions);
}
