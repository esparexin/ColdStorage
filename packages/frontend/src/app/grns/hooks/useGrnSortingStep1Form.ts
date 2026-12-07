import { useEffect, useRef, useState } from 'react';
import {
  deriveHybridRateVisibility,
  toOperationalBagType,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type PaymentMode,
  type SortGrnInput,
  type TransferPaymentDecision,
} from '@cold-storage/contracts';
import { useRentGate } from '@/hooks/useRentGate';
import { deriveAutoInheritedBagComposition } from '../components/bagConfirmation.helper';
import {
  clampSortBagAllocation,
  computeSortStep1Values,
  estimateSortHistoricalDues,
  resolveSortingHybridPrefill,
  validateSortConfirmation,
} from '../components/grnSorting.helper';

export function useGrnSortingStep1Form(
  grn: Grn,
  onConfirmAndBill: (input: SortGrnInput) => Promise<void>,
  commodity?: Commodity | null,
  facilityId?: string,
) {
  const { rentSummary, refreshRentGate } = useRentGate();
  useEffect(() => {
    void refreshRentGate(facilityId ?? grn.facilityId, grn.id);
  }, [facilityId, grn.facilityId, grn.id, refreshRentGate]);
  const availableBags = grn.closingBags ?? grn.bags;
  const isAlreadyVerified = grn.isCompositionVerified === true;
  const [confirmedBagType, setConfirmedBagType] = useState<OperationalBagType>(
    isAlreadyVerified ? toOperationalBagType(grn.bagType) : 'S/B',
  );
  const isHybrid = confirmedBagType === 'Hybrid';

  const autoComp = deriveAutoInheritedBagComposition([grn], availableBags);
  const initialSmall = isAlreadyVerified && typeof autoComp.smallBags === 'number'
    ? String(autoComp.smallBags)
    : (grn.smallBags != null ? String(grn.smallBags) : '');
  const initialBig = isAlreadyVerified && typeof autoComp.bigBags === 'number'
    ? String(autoComp.bigBags)
    : (grn.bigBags != null ? String(grn.bigBags) : '');

  const [confirmedSmallBags, setConfirmedSmallBags] = useState<string>(initialSmall);
  const [confirmedBigBags, setConfirmedBigBags] = useState<string>(initialBig);
  const initialHybridRates = resolveSortingHybridPrefill(grn, commodity);
  const [seasonalBagPrice, setSeasonalBagPrice] = useState<string>(
    initialHybridRates.seasonalBagPrice !== '' ? String(initialHybridRates.seasonalBagPrice) : '',
  );
  const [monthlyBagPrice, setMonthlyBagPrice] = useState<string>(
    initialHybridRates.monthlyBagPrice !== '' ? String(initialHybridRates.monthlyBagPrice) : '',
  );
  const rateVisibility = deriveHybridRateVisibility({ rentType: grn.rentType, inwardDate: grn.date, deliveryDate: new Date() });
  const [totalWeight, setTotalWeight] = useState<string>(
    grn.totalBagsWeight != null ? String(grn.totalBagsWeight) : '',
  );
  const [paymentDecision, setPaymentDecision] = useState<TransferPaymentDecision>('AGREED_PENDING');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [paymentNotes, setPaymentNotes] = useState<string>('');
  const [physicalActivityConfirmed, setPhysicalActivityConfirmed] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `srt-${crypto.randomUUID()}`
      : `srt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );

  const handleBagChange = (isSmall: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.trim();
    const setter = isSmall ? setConfirmedSmallBags : setConfirmedBigBags;
    if (!val) return setter('');
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      const other = parseInt(isSmall ? confirmedBigBags : confirmedSmallBags, 10) || 0;
      setter(String(clampSortBagAllocation(parsed, other, availableBags)));
    }
  };

  const { parsedSmall, parsedBig, parsedBags, parsedWeight, isFormValid, liveMismatchNotice } =
    computeSortStep1Values({
      isHybrid, confirmedSmallBags, confirmedBigBags, totalWeight, availableBags,
    });

  const parsedSeasonalPrice = seasonalBagPrice.trim() ? Number(seasonalBagPrice) : undefined;
  const parsedMonthlyPrice = monthlyBagPrice.trim() ? Number(monthlyBagPrice) : undefined;
  const estimatedHistoricalDues = estimateSortHistoricalDues({
    grn, commodity, rentSummary, isHybrid,
    smallBags: isHybrid ? availableBags : (parsedSmall ?? 0),
    bigBags: isHybrid ? 0 : (parsedBig ?? 0),
    seasonalRate: parsedSeasonalPrice, monthlyRate: parsedMonthlyPrice,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!physicalActivityConfirmed) {
      return setValidationError('Please confirm physical sorting / rebagging activity or cancel and use Outward for deliveries.');
    }

    const error = validateSortConfirmation(
      {
        confirmedBagType, confirmedBags: parsedBags, confirmedSmallBags: parsedSmall,
        confirmedBigBags: parsedBig, seasonalBagPrice: parsedSeasonalPrice,
        monthlyBagPrice: parsedMonthlyPrice, bagPrice: parsedSeasonalPrice ?? parsedMonthlyPrice,
        totalBagsWeight: parsedWeight,
      },
      grn.bagType, availableBags, isAlreadyVerified,
      { rentType: grn.rentType, inwardDate: grn.date, requireHybridRates: true },
    );
    if (error) return setValidationError(error);

    await onConfirmAndBill({
      grnId: grn.id,
      confirmedBagType,
      confirmedBags: parsedBags,
      confirmedSmallBags: parsedSmall,
      confirmedBigBags: parsedBig,
      seasonalBagPrice: isHybrid && parsedSeasonalPrice != null && parsedSeasonalPrice > 0 ? parsedSeasonalPrice : undefined,
      monthlyBagPrice: isHybrid && parsedMonthlyPrice != null && parsedMonthlyPrice > 0 ? parsedMonthlyPrice : undefined,
      bagPrice: isHybrid ? (parsedSeasonalPrice ?? parsedMonthlyPrice) : undefined,
      totalBagsWeight: parsedWeight,
      paymentDecision,
      paymentMode,
      paymentNotes: paymentNotes.trim() || undefined,
      idempotencyKey: idempotencyKeyRef.current,
    });
  };

  return {
    availableBags, isAlreadyVerified, confirmedBagType, setConfirmedBagType, isHybrid,
    confirmedSmallBags, confirmedBigBags, seasonalBagPrice, setSeasonalBagPrice,
    monthlyBagPrice, setMonthlyBagPrice, parsedSeasonalPrice, parsedMonthlyPrice,
    showSeasonalRate: rateVisibility.showSeasonalRate, showMonthlyRate: rateVisibility.showMonthlyRate,
    rentSummary, estimatedHistoricalDues, hasHistoricalDues: estimatedHistoricalDues > 0,
    totalWeight, setTotalWeight, paymentDecision, setPaymentDecision, paymentMode, setPaymentMode,
    paymentNotes, setPaymentNotes, physicalActivityConfirmed, setPhysicalActivityConfirmed,
    validationError, handleBagChange,
    parsedSmall, parsedBig, isFormValid, liveMismatchNotice, handleSubmit,
  };
}
