import type mongoose from 'mongoose';
import {
  calculateBoundaryMonthlySubscription,
  type BagType,
  type RateVersionSnapshot,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { CommodityRateModel } from '../../../database/models/commodity-rate.model.js';
import { toEqId } from '../../../utils/query-sanitizer.js';

/**
 * Computes Monthly outward rent where cycle 0 uses the GRN agreed rates and each
 * subsequent monthly boundary cycle (c >= 1) resolves the controller Monthly rate
 * effective on that cycle's start date, deducting applicable boundary Hamali.
 */
export async function computeBoundaryMonthlyOutwardRent(input: {
  commodityId: string;
  inwardDate: Date | string;
  deliveryDate: Date | string;
  bagType?: BagType;
  bagCategory?: string | null;
  smallBags: number;
  bigBags: number;
  totalBags: number;
  cycle0Rates: { small: number; big: number; single?: number | null };
  startCycleIndex?: number;
  firstEligibleCycleIndex?: number;
  hamaliRate?: number | null;
  isHamaliApplicable?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  hamaliAlreadySettled?: boolean;
  yearlyMonthlyRatesByYear?: Record<string, number>;
  session?: mongoose.ClientSession;
  preloadedMonthlyDoc?: RateVersionSnapshot | null;
}): Promise<number> {
  const startIdx = input.startCycleIndex ?? 0;
  const sess = input.session ?? null;
  const [monthlyDoc, commodity] = await Promise.all([
    input.preloadedMonthlyDoc !== undefined
      ? Promise.resolve(input.preloadedMonthlyDoc)
      : CommodityRateModel.findOne({ commodityId: toEqId(input.commodityId), rentType: 'Monthly', isActive: true }).session(sess),
    input.hamaliRate !== undefined || input.isHamaliApplicable !== undefined
      ? Promise.resolve(null)
      : CommodityModel.findOne({ id: toEqId(input.commodityId) }).session(sess),
  ]);

  const effHamali = input.hamaliRate !== undefined ? input.hamaliRate : (commodity?.isHamaliApplicable ? (commodity.hamaliRate ?? 0) : 0);
  const isHamaliApp = input.isHamaliApplicable !== undefined ? input.isHamaliApplicable : Boolean((effHamali ?? 0) > 0);
  return calculateBoundaryMonthlySubscription({
    inwardDate: input.inwardDate,
    deliveryDate: input.deliveryDate,
    bagType: input.bagType,
    bagCategory: input.bagCategory,
    smallBags: input.smallBags,
    bigBags: input.bigBags,
    totalBags: input.totalBags,
    cycle0Rates: input.cycle0Rates,
    monthlyRateDoc: monthlyDoc,
    startCycleIndex: startIdx,
    firstEligibleCycleIndex: input.firstEligibleCycleIndex,
    hamaliRate: effHamali,
    isHamaliApplicable: isHamaliApp,
    isRatesInclusiveOfHamali: input.isRatesInclusiveOfHamali,
    hamaliAlreadySettled: input.hamaliAlreadySettled,
    yearlyMonthlyRatesByYear: input.yearlyMonthlyRatesByYear,
  }).totalRent;
}
