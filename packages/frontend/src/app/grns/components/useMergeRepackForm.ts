'use client';

import { useState } from 'react';
import { isHybridBagCategory, type OperationalBagType } from '@cold-storage/contracts';
import type { BagConfirmationValue } from './bagConfirmation.helper';

export function useMergeRepackForm(
  initialRepackMode = true,
  initialChamber = '',
  initialPartyMark = '',
) {
  const [destinationChamber, setDestinationChamber] = useState<string>(initialChamber);
  const [partyMark, setPartyMark] = useState<string>(initialPartyMark);
  const [repackMode, setRepackMode] = useState(initialRepackMode);
  const [repackBagType, setRepackBagType] = useState<OperationalBagType>('S/B');
  const [repackSmall, setRepackSmall] = useState<number | ''>('');
  const [repackBig, setRepackBig] = useState<number | ''>('');
  const [repackQuantity, setRepackQuantity] = useState<number | ''>('');
  const [referenceWeight, setReferenceWeight] = useState<number | ''>('');
  const [repackBagPrice, setRepackBagPrice] = useState<number | ''>('');

  const applyDerivedRepackDefaults = (derived: BagConfirmationValue) => {
    setRepackBagType(isHybridBagCategory(derived.category) ? 'Hybrid' : 'S/B');
    setRepackQuantity('');
    setRepackSmall('');
    setRepackBig('');
    setRepackBagPrice('');
  };

  return {
    destinationChamber,
    setDestinationChamber,
    partyMark,
    setPartyMark,
    repackMode,
    setRepackMode,
    repackBagType,
    setRepackBagType,
    repackSmall,
    setRepackSmall,
    repackBig,
    setRepackBig,
    repackQuantity,
    setRepackQuantity,
    referenceWeight,
    setReferenceWeight,
    repackBagPrice, setRepackBagPrice,
    applyDerivedRepackDefaults,
  };
}
