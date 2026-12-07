import { useRef, useState } from 'react';
import {
  resolveCommodityHamaliRate,
  resolveEffectiveGrnRentType,
  resolveRepackedBagCount,
  toOperationalBagType,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type RepackGrnInput,
} from '@cold-storage/contracts';
import { computeRepackCharges, resolveSortingHybridPrefill, validateRepackOperation } from '../components/grnSorting.helper';

export function useGrnSortingStep2Form(
  grn: Grn,
  commodity: Commodity | null | undefined,
  onExecuteRepack: (input: RepackGrnInput) => Promise<void>,
) {
  const originalBags = grn.closingBags ?? grn.bags;
  const initialBagType: OperationalBagType = toOperationalBagType(grn.bagType);
  const initialIsHybrid = initialBagType === 'Hybrid';

  const [repackBagType, setRepackBagType] = useState<OperationalBagType>(initialBagType);
  const [repackSmall, setRepackSmall] = useState<number | ''>(
    initialIsHybrid ? originalBags : (grn.smallBags ?? originalBags),
  );
  const [repackBig, setRepackBig] = useState<number | ''>(
    initialIsHybrid ? 0 : (grn.bigBags ?? 0),
  );
  const [repackQuantity, setRepackQuantity] = useState<number | ''>(originalBags);
  const initialRates = resolveSortingHybridPrefill(grn, commodity);
  const [repackSeasonalBagPrice, setRepackSeasonalBagPrice] = useState<number | ''>(initialRates.seasonalBagPrice);
  const [repackMonthlyBagPrice, setRepackMonthlyBagPrice] = useState<number | ''>(initialRates.monthlyBagPrice);

  const [destinationChamber, setDestinationChamber] = useState<string>(grn.chamber || '');
  const [partyMark, setPartyMark] = useState<string>(grn.partyMark || '');
  const [referenceWeight, setReferenceWeight] = useState<string>(
    grn.totalBagsWeight != null ? String(grn.totalBagsWeight) : '',
  );
  const [remarks, setRemarks] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isCustomerAgreed, setIsCustomerAgreed] = useState<boolean>(true);
  const [physicalRepackConfirmed, setPhysicalRepackConfirmed] = useState<boolean>(false);
  const idempotencyKeyRef = useRef(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `rpk-${crypto.randomUUID()}`
      : `rpk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );

  const centralizedHamaliRate = resolveCommodityHamaliRate(commodity, grn.hamaliRate);
  const laborRate = String(centralizedHamaliRate);

  const totalRepacked = resolveRepackedBagCount({
    bagType: repackBagType,
    smallBags: repackSmall,
    bigBags: repackBig,
    quantity: repackQuantity,
  });

  const { parsedLaborRate, sortingLaborCharge, totalServiceCharge } = computeRepackCharges(
    isCustomerAgreed,
    laborRate,
    totalRepacked,
  );

  const isHybrid = repackBagType === 'Hybrid';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!physicalRepackConfirmed) {
      return setValidationError('Please confirm actual physical repacking / rebagging before executing.');
    }
    if (commodity?.isHamaliApplicable && centralizedHamaliRate <= 0) {
      return setValidationError('Applicable commodity Hamali rate is missing in centralized Commodity settings.');
    }

    const smallVal = isHybrid ? null : (typeof repackSmall === 'number' ? repackSmall : null);
    const bigVal = isHybrid ? null : (typeof repackBig === 'number' ? repackBig : null);
    const qtyVal = isHybrid ? (typeof repackQuantity === 'number' ? repackQuantity : null) : null;
    const seasonalNum = typeof repackSeasonalBagPrice === 'number' && repackSeasonalBagPrice > 0 ? repackSeasonalBagPrice : undefined;
    const monthlyNum = typeof repackMonthlyBagPrice === 'number' && repackMonthlyBagPrice > 0 ? repackMonthlyBagPrice : undefined;
    const effectiveRentType = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date });
    const flatRateNum = effectiveRentType === 'Monthly' ? (monthlyNum ?? seasonalNum) : (seasonalNum ?? monthlyNum);

    const error = validateRepackOperation({
      resultingBagType: repackBagType, destinationChamber: destinationChamber.trim(),
      repackedSmallBags: smallVal, repackedBigBags: bigVal, repackedQuantity: qtyVal,
      repackBagPrice: flatRateNum, repackSeasonalBagPrice: seasonalNum, repackMonthlyBagPrice: monthlyNum,
      rentType: grn.rentType, inwardDate: grn.date, requireHybridRates: true, remarks: remarks.trim(),
    });
    if (error) {
      setValidationError(error);
      return;
    }

    await onExecuteRepack({
      grnId: grn.id,
      isCustomerAgreed,
      hamaliGenerationMode: isCustomerAgreed ? 'GENERATE' : 'DEFER',
      resultingBagType: repackBagType,
      destinationChamber: destinationChamber.trim(),
      partyMark: partyMark.trim() || undefined,
      repackedSmallBags: smallVal ?? undefined,
      repackedBigBags: bigVal ?? undefined,
      repackedQuantity: qtyVal ?? undefined,
      repackBagPrice: isHybrid ? flatRateNum : undefined,
      repackSeasonalBagPrice: isHybrid ? seasonalNum : undefined,
      repackMonthlyBagPrice: isHybrid ? monthlyNum : undefined,
      referenceWeight: referenceWeight.trim() ? Number(referenceWeight) : undefined,
      remarks: remarks.trim(),
      sortingLaborRatePerBag: isCustomerAgreed ? parsedLaborRate : 0,
      totalSortingLaborCharge: isCustomerAgreed ? sortingLaborCharge : 0,
      totalServiceCharge: isCustomerAgreed ? totalServiceCharge : 0,
      idempotencyKey: idempotencyKeyRef.current,
    });
  };

  return {
    originalBags, totalRepacked, repackBagType, setRepackBagType,
    repackSmall, setRepackSmall, repackBig, setRepackBig, repackQuantity, setRepackQuantity,
    repackSeasonalBagPrice, setRepackSeasonalBagPrice, repackMonthlyBagPrice, setRepackMonthlyBagPrice,
    destinationChamber, setDestinationChamber, partyMark, setPartyMark,
    referenceWeight, setReferenceWeight, remarks, setRemarks, validationError,
    isCustomerAgreed, setIsCustomerAgreed, physicalRepackConfirmed, setPhysicalRepackConfirmed,
    centralizedHamaliRate, laborRate, parsedLaborRate, sortingLaborCharge, totalServiceCharge, handleSubmit,
  };
}
