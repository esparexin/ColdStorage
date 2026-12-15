import type { ClientSession } from 'mongoose';
import { resolveCommodityHamaliRate, toKolkataDateParts } from '@cold-storage/contracts';
import { CommodityModel } from '../../database/models/commodity.model.js';

export async function readHybridHamali(commodityId: string, date: Date | string, session: ClientSession) {
  const boundary = toKolkataDateParts(date);
  if (!boundary) throw new Error('Invalid Hybrid pricing date');
  const commodity = await CommodityModel.findOne({ id: commodityId }, null, { session }).lean().orFail();
  // A new release uses the current commodity configuration. Existing bills keep their snapshots.
  return resolveCommodityHamaliRate(commodity);
}
