import {
  seasonYearForInwardDate,
  deriveNetStorageRate,
  type Commodity,
  type Grn,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { deriveLivePeriodLabel } from '../../deliveries/components/outwardRentBreakdown.helper';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { resolveTransferRates } from './transferRentRates.helper';

// Feed storage rates to the unchanged breakdown. No handling amount or deduction belongs in Merge.
function storagePreview(
  grn: Grn, confirmation: BagConfirmationValue | undefined, commodity: Commodity | undefined,
  calc: ReturnType<typeof calculateMergeSourceRentSummary>, movementDate: string,
) {
  const { seasonalRates, monthlyRates } = resolveTransferRates(grn, commodity);
  const net = (price: number) => deriveNetStorageRate(price, calc.hamaliRate);
  const rates = (pair: typeof seasonalRates) => ({ small: net(pair.small), big: net(pair.big) });
  const manual = confirmation?.bagPrice || grn.bagPrice;
  const hybridRate = (price?: number | '') => {
    const agreed = price || manual;
    return calc.isHybrid && agreed ? net(agreed) : undefined;
  };
  return {
    storageOnly: true, hideHeader: true, rentType: grn.rentType,
    inwardDate: grn.date, deliveryDate: movementDate, grnNumber: grn.grnNumber,
    smallBags: calc.smallBags, bigBags: calc.bigBags,
    bagType: calc.isHybrid ? 'Hybrid' as const : 'S/B' as const,
    seasonalRates: rates(seasonalRates), monthlyRates: rates(monthlyRates),
    seasonalBagPrice: hybridRate(confirmation?.seasonalBagPrice),
    monthlyBagPrice: hybridRate(confirmation?.monthlyBagPrice),
    totalRent: calc.netStorageRent, excludePeriodKeys: calc.excludePeriodKeys,
    livePeriodLabel: deriveLivePeriodLabel(movementDate, calc.excludePeriodKeys),
  };
}

/** Derives target GRN settlement context for Step 3. */
export function deriveStep3TargetContext(params: {
  targetGrn: Grn;
  targetConfirmation?: BagConfirmationValue;
  sourceRentSummaries?: Record<string, RentSummaryDto>;
  movementDate: string;
  commodities?: Commodity[];
  commodityHamaliRate: number;
}) {
  const { targetGrn, targetConfirmation, sourceRentSummaries, movementDate, commodities, commodityHamaliRate } = params;
  const targetSeason = seasonYearForInwardDate(targetGrn.date);
  const targetCommodity = commodities?.find((c) => c.id === targetGrn.commodityId);
  const targetSummary = sourceRentSummaries?.[targetGrn.id];
  const targetCalc = calculateMergeSourceRentSummary({
    source: targetGrn, confirmation: targetConfirmation, movementDate, commodityHamaliRate,
    summary: targetSummary, commodity: targetCommodity, isTargetGrn: true,
  });
  const preview = storagePreview(targetGrn, targetConfirmation, targetCommodity, targetCalc, movementDate);
  return { targetSeason, targetSummary, preview, targetCalc };
}

/** Derives source GRN settlement context and paid/pending status for Step 3. */
export function deriveStep3SourceContext(params: {
  source: Grn;
  targetGrnDate: Date | string;
  conf?: BagConfirmationValue;
  summary?: RentSummaryDto;
  movementDate: string;
  commodities?: Commodity[];
  commodityHamaliRate: number;
}) {
  const { source, targetGrnDate, conf, summary, movementDate, commodities, commodityHamaliRate } = params;
  const commodity = commodities?.find((c) => c.id === source.commodityId);
  const rentCalc = calculateMergeSourceRentSummary({
    source, confirmation: conf, movementDate, commodityHamaliRate,
    targetGrnDate, summary, commodity,
  });
  const paid = summary?.totalPaid ?? 0;
  const isSettled = rentCalc.totalAmountToPay === 0 || (paid >= rentCalc.totalAmountToPay && rentCalc.totalAmountToPay > 0);
  const preview = storagePreview(source, conf, commodity, rentCalc, movementDate);
  return { preview, rentCalc, isSettled };
}
