import {
  seasonYearForInwardDate,
  type Commodity,
  type Grn,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { deriveLivePeriodLabel } from '../../deliveries/components/outwardRentBreakdown.helper';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { resolveTransferRates } from './transferRentRates.helper';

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
  const { seasonalRates: targetSeasonalRates, monthlyRates: targetMonthlyRates } = resolveTransferRates(targetGrn, targetCommodity);
  const targetCalc = calculateMergeSourceRentSummary({
    source: targetGrn, confirmation: targetConfirmation, movementDate, commodityHamaliRate,
    summary: targetSummary, commodity: targetCommodity, isTargetGrn: true,
  });
  return { targetSeason, targetSummary, targetSeasonalRates, targetMonthlyRates, targetCalc };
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
  const { seasonalRates, monthlyRates } = resolveTransferRates(source, commodity);
  const rentCalc = calculateMergeSourceRentSummary({
    source, confirmation: conf, movementDate, commodityHamaliRate,
    targetGrnDate, summary, commodity,
  });
  const paid = summary?.totalPaid ?? 0;
  const isSettled = rentCalc.totalAmountToPay === 0 || (paid >= rentCalc.totalAmountToPay && rentCalc.totalAmountToPay > 0);
  const livePeriodLabel = deriveLivePeriodLabel(movementDate, rentCalc.excludePeriodKeys);
  return { seasonalRates, monthlyRates, rentCalc, isSettled, livePeriodLabel };
}
