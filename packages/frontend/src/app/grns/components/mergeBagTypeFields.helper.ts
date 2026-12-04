import type { BagConfirmationValue } from './bagConfirmation.helper';

/** Builds the state patch when toggling bag type between S/B and Hybrid. */
export function buildBagTypeChangePatch(
  nextType: string,
  totalMovedBags: number,
  currentValue: BagConfirmationValue,
  isCurrentlyHybrid: boolean,
  defaultHybridRates?: {
    bagPrice?: number | '';
    seasonalBagPrice?: number | '';
    monthlyBagPrice?: number | '';
  },
): Partial<BagConfirmationValue> {
  const isNextHybrid = nextType === 'Hybrid';
  const seasonalDefault = isCurrentlyHybrid
    ? currentValue.seasonalBagPrice
    : (defaultHybridRates?.seasonalBagPrice ?? '');
  const monthlyDefault = isCurrentlyHybrid
    ? currentValue.monthlyBagPrice
    : (defaultHybridRates?.monthlyBagPrice ?? '');
  const bagDefault = isCurrentlyHybrid
    ? currentValue.bagPrice
    : (defaultHybridRates?.bagPrice ?? seasonalDefault ?? '');
  return {
    category: isNextHybrid ? 'Hybrid' : 'S/B',
    quantity: totalMovedBags,
    smallBags: isNextHybrid ? totalMovedBags : '',
    bigBags: isNextHybrid ? 0 : '',
    confirmedSmallBags: isNextHybrid ? totalMovedBags : '',
    confirmedBigBags: isNextHybrid ? 0 : '',
    seasonalBagPrice: isNextHybrid ? seasonalDefault : '',
    monthlyBagPrice: isNextHybrid ? monthlyDefault : '',
    bagPrice: isNextHybrid ? bagDefault : '',
  };
}

/** Builds the clamped S/B bag split patch or returns null when input is invalid. */
export function buildBagSplitPatch(
  side: 'small' | 'big',
  rawValue: string,
  totalMovedBags: number,
  value: BagConfirmationValue,
): Partial<BagConfirmationValue> | null {
  const raw = rawValue.trim();
  if (!raw) {
    return side === 'small'
      ? { smallBags: '', confirmedSmallBags: '' }
      : { bigBags: '', confirmedBigBags: '' };
  }
  const parsed = parseInt(raw, 10);
  if (isNaN(parsed) || parsed < 0) return null;

  const smallQty = typeof value.smallBags === 'number' ? value.smallBags : 0;
  const bigQty = typeof value.bigBags === 'number' ? value.bigBags : 0;
  const maxAllowed = Math.max(0, totalMovedBags - (side === 'small' ? bigQty : smallQty));
  const clamped = Math.min(parsed, maxAllowed);
  const remaining = totalMovedBags - clamped;
  const currentOther = side === 'small' ? value.bigBags : value.smallBags;
  const autoOther =
    clamped === totalMovedBags
      ? 0
      : typeof currentOther === 'number'
        ? Math.min(currentOther, remaining)
        : '';

  const smallBags = side === 'small' ? clamped : autoOther;
  const bigBags = side === 'big' ? clamped : autoOther;
  return {
    category: 'S/B',
    quantity: totalMovedBags,
    smallBags,
    confirmedSmallBags: smallBags,
    bigBags,
    confirmedBigBags: bigBags,
    seasonalBagPrice: '',
    monthlyBagPrice: '',
    bagPrice: '',
  };
}

/** Builds the price field patch for Hybrid bag rate inputs or returns null if invalid. */
export function buildHybridPricePatch(
  field: 'seasonalBagPrice' | 'monthlyBagPrice' | 'bagPrice',
  rawValue: string,
): Partial<BagConfirmationValue> | null {
  const raw = rawValue.trim();
  if (!raw) return { [field]: '' };
  const parsed = parseFloat(raw);
  if (isNaN(parsed) || parsed < 0) return null;
  if (field === 'seasonalBagPrice') {
    return { seasonalBagPrice: parsed, bagPrice: parsed };
  }
  return { [field]: parsed };
}
