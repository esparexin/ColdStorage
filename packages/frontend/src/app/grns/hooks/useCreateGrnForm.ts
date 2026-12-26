import { useEffect, useState } from 'react';
import { resolveInwardRentType } from '@cold-storage/contracts';
import type { BagType, Commodity, Customer, Grn, LoanStatus, RentType } from '@cold-storage/contracts';
import { parseNumericInput, toDateInput } from './createGrnForm.helper';
import {
  computeGrnFormDirty,
  fetchNextGrnSuggestion,
  handleCreateGrnSubmit,
  handleEditGrnSubmit,
} from './grnFormSubmit.helper';
import { useLiveGrnValidation } from './useLiveGrnValidation';

export { parseNumericInput };

export function useCreateGrnForm(
  facilityId: string,
  customers: Customer[],
  commodities: Commodity[],
  onSuccess: (savedGrn: Grn) => void,
  mode: 'create' | 'edit' = 'create',
  initialGrn?: Grn | null,
  structuralLocked = false,
  guardState?: 'closed' | 'partial' | 'locked' | null,
) {
  const isEdit = mode === 'edit' && Boolean(initialGrn);
  const [createDate, setCreateDate] = useState(() =>
    isEdit ? toDateInput(initialGrn?.date) : toDateInput(new Date()),
  );
  const [createCustomerId, setCreateCustomerId] = useState(isEdit ? initialGrn!.customerId : '');
  const [createCommodityId, setCreateCommodityId] = useState(isEdit ? initialGrn!.commodityId : '');
  const [createChamber, setCreateChamber] = useState(isEdit ? initialGrn!.chamber : '');
  const [createBags, setCreateBags] = useState<number | ''>(isEdit ? initialGrn!.bags : '');
  const [hybridRate, setHybridRate] = useState<number | ''>('');
  const [createBagType, setCreateBagType] = useState<BagType | ''>(isEdit ? initialGrn!.bagType : '');
  const [createSmallBags, setCreateSmallBags] = useState<number | ''>(isEdit ? (initialGrn!.smallBags ?? '') : '');
  const [createBigBags, setCreateBigBags] = useState<number | ''>(isEdit ? (initialGrn!.bigBags ?? '') : '');
  const [createRentType, setCreateRentType] = useState<RentType>(isEdit ? initialGrn!.rentType : 'Seasonal');
  const [createPartyMark, setCreatePartyMark] = useState(isEdit ? (initialGrn!.partyMark ?? '') : '');
  const [suggestedGrnNumber, setSuggestedGrnNumber] = useState('');
  const [lastCreatedGrn, setLastCreatedGrn] = useState<string | null>(null);
  const [createGrnNumber, setCreateGrnNumber] = useState(isEdit ? initialGrn!.grnNumber.slice(-4) : '');
  const [createVehicleNumber, setCreateVehicleNumber] = useState(isEdit ? (initialGrn!.vehicleNumber ?? '') : '');
  const [createRemarks, setCreateRemarks] = useState(isEdit ? (initialGrn!.remarks ?? '') : '');
  const [isBondForLoan, setIsBondForLoan] = useState(isEdit ? (initialGrn!.isBondForLoan ?? false) : false);
  const [loanStatus, setLoanStatus] = useState<LoanStatus>(isEdit ? (initialGrn!.loanStatus ?? 'NONE') : 'NONE');
  const [modalError, setModalError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    if (!isEdit && facilityId) {
      fetchNextGrnSuggestion(facilityId)
        .then((d) => {
          if (!active || !d?.nextGrn) return;
          setLastCreatedGrn(d.lastCreatedGrn ?? null);
          setSuggestedGrnNumber(d.nextGrn);
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [isEdit, facilityId]);

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const { isGrnInvalid, handleGrnBlur } = useLiveGrnValidation({
    facilityId, createGrnNumber, isEdit, fieldError: fieldErrors.grnNumber, setFieldErrors,
  });

  const handleBagsChange = (val: number | '') => { setCreateBags(val); clearFieldError('bags'); };
  const handleBagTypeChange = (type: BagType | '') => {
    setHybridRate(''); setCreateBagType(type);
    clearFieldError('bagType');
    clearFieldError('smallBags');
    clearFieldError('bigBags');
  };
  const handleSmallBagsChange = (val: number | '') => { setCreateSmallBags(val); clearFieldError('smallBags'); };
  const handleBigBagsChange = (val: number | '') => { setCreateBigBags(val); clearFieldError('bigBags'); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEdit && initialGrn) {
      await handleEditGrnSubmit({
        facilityId, initialGrn, guardState, createChamber, createCustomerId,
        createDate, createCommodityId, createBags, createBagType: initialGrn.bagType,
        createRentType, createRentMonths: initialGrn.rentMonths ?? '',
        createRentAmount: initialGrn.rentAmount ?? '', createBagPrice: initialGrn.bagPrice ?? '',
        createSmallBagPrice: initialGrn.smallBagPrice ?? '', createBigBagPrice: initialGrn.bigBagPrice ?? '',
        createTotalBagsWeight: initialGrn.totalBagsWeight ?? '',
        createPartyMark, createVehicleNumber, createRemarks, structuralLocked, onSuccess,
        setFieldErrors, setModalError, setSubmitting,
      });
      return;
    }
    await handleCreateGrnSubmit({
      facilityId, isGrnInvalid, createDate, createCustomerId, createCommodityId,
      createChamber, createBags, hybridRate, createBagType, createSmallBags, createBigBags,
      createGrnNumber, createRentType, createPartyMark, createVehicleNumber,
      createRemarks, isBondForLoan, loanStatus, onSuccess,
      setFieldErrors, setModalError, setSubmitting,
    });
  };

  const isDirty = computeGrnFormDirty({
    isEdit, initialGrn, structuralLocked, createCustomerId, createDate,
    createCommodityId, createChamber, createBags, createRentType,
    createGrnNumber, createPartyMark, createVehicleNumber, createRemarks, isBondForLoan,
  });

  return {
    createDate, setCreateDate,
    createCustomerId, setCreateCustomerId: (id: string) => { setCreateCustomerId(id); clearFieldError('customer'); },
    createCommodityId, setCreateCommodityId: (id: string) => {
      setHybridRate(''); setCreateCommodityId(id);
      clearFieldError('commodity');
      const commodity = commodities.find((item) => item.id === id);
      setCreateRentType(resolveInwardRentType(commodity?.seasonDuration, createRentType));
    },
    createChamber, setCreateChamber: (value: string) => { setCreateChamber(value); clearFieldError('chamber'); },
    hybridRate, setHybridRate, createBags, handleBagsChange, createBagType, handleBagTypeChange,
    createSmallBags, handleSmallBagsChange, createBigBags, handleBigBagsChange,
    createRentType, handleRentTypeChange: (val: RentType) => { setCreateRentType(val); },
    createGrnNumber, setCreateGrnNumber: (val: string) => {
      setCreateGrnNumber(val.replace(/\D/g, '').slice(0, 4));
      clearFieldError('grnNumber');
    },
    lastCreatedGrn, suggestedGrnNumber,
    createPartyMark, setCreatePartyMark: (val: string) => { setCreatePartyMark(val); clearFieldError('partyMark'); },
    createVehicleNumber, setCreateVehicleNumber: (val: string) => { setCreateVehicleNumber(val); clearFieldError('vehicleNumber'); },
    createRemarks, setCreateRemarks,
    isBondForLoan, setIsBondForLoan, loanStatus, setLoanStatus,
    modalError, fieldErrors, submitting, isDirty, handleSubmit,
    isGrnInvalid, handleGrnBlur,
  };
}
