import { useState } from 'react';
import {
  toOperationalBagType,
  type Grn,
  type OperationalBagType,
  type SortGrnInput,
} from '@cold-storage/contracts';
import { deriveAutoInheritedBagComposition } from '../components/bagConfirmation.helper';
import {
  clampSortBagAllocation,
  computeSortStep1Values,
  validateSortConfirmation,
} from '../components/grnSorting.helper';

export function useGrnSortingStep1Form(
  grn: Grn,
  onConfirmAndBill: (input: SortGrnInput) => Promise<void>,
) {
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
  const [totalWeight, setTotalWeight] = useState<string>(
    grn.totalBagsWeight != null ? String(grn.totalBagsWeight) : '',
  );
  const [paymentNotes, setPaymentNotes] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const error = validateSortConfirmation(
      {
        confirmedBagType, confirmedBags: parsedBags, confirmedSmallBags: parsedSmall,
        confirmedBigBags: parsedBig, totalBagsWeight: parsedWeight,
      },
      grn.bagType, availableBags, isAlreadyVerified,
    );
    if (error) return setValidationError(error);

    await onConfirmAndBill({
      grnId: grn.id, confirmedBagType, confirmedBags: parsedBags, confirmedSmallBags: parsedSmall,
      confirmedBigBags: parsedBig, totalBagsWeight: parsedWeight, paymentMode: 'Cash',
      paymentNotes: paymentNotes.trim() || undefined,
    });
  };

  return {
    availableBags, isAlreadyVerified, confirmedBagType, setConfirmedBagType, isHybrid,
    confirmedSmallBags, confirmedBigBags, totalWeight, setTotalWeight,
    paymentNotes, setPaymentNotes, validationError, handleBagChange,
    parsedSmall, parsedBig, isFormValid, liveMismatchNotice, handleSubmit,
  };
}
