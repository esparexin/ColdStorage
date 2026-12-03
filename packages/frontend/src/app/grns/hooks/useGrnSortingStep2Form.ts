import { useState } from 'react';
import {
  toOperationalBagType,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type RepackGrnInput,
} from '@cold-storage/contracts';
import { computeRepackCharges, validateRepackOperation } from '../components/grnSorting.helper';

export function useGrnSortingStep2Form(
  grn: Grn,
  commodity: Commodity | null | undefined,
  onExecuteRepack: (input: RepackGrnInput) => Promise<void>,
) {
  const originalBags = grn.closingBags ?? grn.bags;
  const resultingBagType: OperationalBagType = toOperationalBagType(grn.bagType);
  const isHybrid = resultingBagType === 'Hybrid';
  const repackedSmallBags = isHybrid ? undefined : (grn.smallBags ?? originalBags);
  const repackedBigBags = isHybrid ? undefined : (grn.bigBags ?? 0);
  const repackedQuantity = isHybrid ? originalBags : undefined;
  const totalRepacked = originalBags;

  const [destinationChamber, setDestinationChamber] = useState<string>(grn.chamber || '');
  const [partyMark, setPartyMark] = useState<string>(grn.partyMark || '');
  const [referenceWeight, setReferenceWeight] = useState<string>(
    grn.totalBagsWeight != null ? String(grn.totalBagsWeight) : '',
  );
  const [remarks, setRemarks] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const isConfirmed = grn.isCompositionVerified === true;
  const [isCustomerAgreed, setIsCustomerAgreed] = useState<boolean>(true);

  const defaultLaborRate = (commodity?.isHamaliApplicable || (commodity?.hamaliRate ?? 0) > 0)
    ? (commodity?.hamaliRate ?? 0)
    : 0;
  const [laborRate, setLaborRate] = useState<string>(defaultLaborRate > 0 ? String(defaultLaborRate) : '');

  const { parsedLaborRate, sortingLaborCharge, totalServiceCharge } = computeRepackCharges(
    isCustomerAgreed,
    laborRate,
    totalRepacked,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const error = validateRepackOperation(
      {
        resultingBagType,
        destinationChamber: destinationChamber.trim(),
        repackedSmallBags: isHybrid ? null : (repackedSmallBags ?? null),
        repackedBigBags: isHybrid ? null : (repackedBigBags ?? null),
        repackedQuantity: isHybrid ? (repackedQuantity ?? null) : null,
        remarks: remarks.trim(),
      },
      originalBags,
      { bagType: resultingBagType, smallBags: repackedSmallBags, bigBags: repackedBigBags },
    );

    if (error) {
      setValidationError(error);
      return;
    }

    await onExecuteRepack({
      grnId: grn.id,
      isCustomerAgreed,
      resultingBagType,
      destinationChamber: destinationChamber.trim(),
      partyMark: partyMark.trim() || undefined,
      repackedSmallBags,
      repackedBigBags,
      repackedQuantity,
      referenceWeight: referenceWeight.trim() ? Number(referenceWeight) : undefined,
      remarks: remarks.trim(),
      sortingLaborRatePerBag: isCustomerAgreed && parsedLaborRate > 0 ? parsedLaborRate : 0,
      totalSortingLaborCharge: isCustomerAgreed && sortingLaborCharge > 0 ? sortingLaborCharge : 0,
      totalServiceCharge: isCustomerAgreed && totalServiceCharge > 0 ? totalServiceCharge : 0,
    });
  };

  return {
    originalBags, totalRepacked, isConfirmed,
    destinationChamber, setDestinationChamber,
    partyMark, setPartyMark,
    referenceWeight, setReferenceWeight,
    remarks, setRemarks,
    validationError,
    isCustomerAgreed, setIsCustomerAgreed,
    laborRate, setLaborRate,
    parsedLaborRate, sortingLaborCharge, totalServiceCharge,
    handleSubmit,
  };
}
