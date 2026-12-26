import {
  hybridSubscriptions, resolveHybridAgreement, isHybridBagCategory,
  resolveOutwardRates, resolveRunningStorageRates, resolveActiveGrnRateType, resolveControllerRentType,
  type Commodity,
  type Grn,
} from '@cold-storage/contracts';

export interface TransferRatesResult {
  seasonalRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
}

type MovementRatesGrn = Pick<Grn, 'rentType' | 'smallBagPrice' | 'bigBagPrice' | 'bagPrice' | 'hamaliRate' | 'activeHamaliRate'>;

export function runningStorageRates(grn: MovementRatesGrn & Pick<Grn, 'date' | 'bagType'>, commodity?: Pick<Commodity, 'rates'> | null, asOf: Date | string = new Date()) {
  if (isHybridBagCategory(grn.bagType)) return undefined;
  const type = resolveControllerRentType(resolveActiveGrnRateType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate: asOf }));
  const doc = commodity?.rates?.find(r => r.rentType === type && r.isActive !== false);
  return resolveRunningStorageRates(grn, asOf, doc);
}

export interface InitialHybridTransferRates {
  bagPrice: number | '';
  seasonalBagPrice: number | '';
  monthlyBagPrice: number | '';
}

/** Pre-fills Hybrid per-bag rates from the existing Hybrid agreement only. */
export function resolveInitialHybridTransferRates(
  grn: Pick<Grn, 'bagType' | 'rentType' | 'bagPrice' | 'smallBagPrice' | 'bigBagPrice'> & Partial<Pick<Grn, 'date' | 'hybridRenewals' | 'hamaliRate'>>,
  _commodity?: Pick<Commodity, 'rates'> | null,
): InitialHybridTransferRates {
  if (grn.date && grn.hybridRenewals?.length && isHybridBagCategory(grn.bagType)) {
    const { prices } = hybridSubscriptions({ ...grn, date: grn.date }, new Date());
    return { bagPrice: prices.bagPrice ?? '', seasonalBagPrice: prices.seasonalBagPrice ?? '', monthlyBagPrice: prices.monthlyBagPrice ?? '' };
  }
  const { seasonalRate, monthlyRate, flatRate } = resolveHybridAgreement(grn);
  return {
    bagPrice: flatRate ?? (grn.rentType === 'Monthly' ? monthlyRate : seasonalRate) ?? '',
    seasonalBagPrice: seasonalRate ?? '',
    monthlyBagPrice: monthlyRate ?? '',
  };
}

// Dated bag confirmation shows one running storage pair. Settlement callers supply
// separate controller histories to computeRepackPriorStockBill.
export function resolveTransferRates(
  grn: MovementRatesGrn & Partial<Pick<Grn, 'date' | 'bagType'>>,
  commodity?: Pick<Commodity, 'rates'> | null,
  asOf?: Date | string,
): TransferRatesResult {
  if (asOf && grn.date && grn.bagType) {
    const running = runningStorageRates({ ...grn, date: grn.date, bagType: grn.bagType }, commodity, asOf);
    if (running) return { seasonalRates: running, monthlyRates: running };
  }
  const agreedRates = resolveOutwardRates(grn.rentType, {
    smallBagPrice: grn.smallBagPrice,
    bigBagPrice: grn.bigBagPrice,
    bagPrice: grn.bagPrice,
  });

  const hasAgreedRates =
    grn.smallBagPrice != null || grn.bigBagPrice != null || grn.bagPrice != null;

  const seasonalRateDoc = commodity?.rates?.find(
    (r) => r.rentType === 'Seasonal' && r.isActive !== false,
  );
  const monthlyRateDoc = commodity?.rates?.find(
    (r) => r.rentType === 'Monthly' && r.isActive !== false,
  );

  const seasonalRates = hasAgreedRates
    ? agreedRates
    : seasonalRateDoc
      ? { small: seasonalRateDoc.smallRate, big: seasonalRateDoc.bigRate }
      : agreedRates;

  const monthlyRates = monthlyRateDoc
    ? { small: monthlyRateDoc.smallRate, big: monthlyRateDoc.bigRate }
    : hasAgreedRates && grn.rentType === 'Monthly'
      ? agreedRates
      : seasonalRates;

  return { seasonalRates, monthlyRates };
}

