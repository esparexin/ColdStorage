import { resolveOperationDate } from '../../../lib/date-format';
import type { BagType, Grn, LoanStatus, RentType } from '@cold-storage/contracts';
import { requestWithAuth } from '../../../lib/api-client';
import { invalidateFacilityReadCaches } from '../../../lib/api-cache';
import { parseApiResponse, requestApiJson } from '../../../lib/api-response';
import {
  buildCreateGrnPayload,
  buildEditGrnPayload,
  focusField,
  GRN_FIELD_ID_MAP,
  validateCreateGrnForm,
} from './createGrnForm.helper';
import { formatGrnDuplicateError, isDuplicateGrnError } from './useLiveGrnValidation';

export async function fetchNextGrnSuggestion(
  facilityId: string,
): Promise<{ lastCreatedGrn?: string | null; nextGrn?: string } | null> {
  const res = await requestWithAuth(
    `/api/facilities/${encodeURIComponent(facilityId)}/grns/next-grn-number`,
  );
  const parsed = await parseApiResponse<{ lastCreatedGrn?: string | null; nextGrn?: string }>(res);
  return parsed.ok ? parsed.data : null;
}

export async function submitCreateGrn(
  facilityId: string,
  payload: Record<string, unknown>,
): Promise<Grn> {
  const data = await requestApiJson<{ grn: Grn }>(
    `/api/facilities/${encodeURIComponent(facilityId)}/grns`,
    { method: 'POST', jsonBody: payload },
  );
  invalidateFacilityReadCaches(facilityId);
  return data.grn;
}

async function submitEditGrn(
  facilityId: string,
  grnId: string,
  payload: Record<string, unknown>,
): Promise<Grn> {
  const data = await requestApiJson<{ grn: Grn }>(
    `/api/facilities/${encodeURIComponent(facilityId)}/grns/${encodeURIComponent(grnId)}`,
    { method: 'PATCH', jsonBody: payload },
  );
  invalidateFacilityReadCaches(facilityId);
  return data.grn;
}

export async function handleEditGrnSubmit(params: {
  facilityId: string;
  initialGrn: Grn;
  guardState?: 'closed' | 'partial' | 'locked' | null;
  createChamber: string;
  createCustomerId: string;
  createDate: string;
  createCommodityId: string;
  createBags: number | '';
  createBagType: import('@cold-storage/contracts').BagType;
  createRentType: import('@cold-storage/contracts').RentType;
  createRentMonths: number | '';
  createRentAmount: number | '';
  createBagPrice: number | '';
  createSmallBagPrice?: number | '';
  createBigBagPrice?: number | '';
  createTotalBagsWeight?: number | '';
  createPartyMark: string;
  createVehicleNumber: string;
  createRemarks: string;
  structuralLocked: boolean;
  onSuccess: (savedGrn: Grn) => void;
  setFieldErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setModalError: React.Dispatch<React.SetStateAction<string | null>>;
  setSubmitting: React.Dispatch<React.SetStateAction<boolean>>;
}): Promise<void> {
  const { initialGrn, guardState, createChamber } = params;
  if (guardState === 'closed') {
    params.setModalError(`Cannot correct GRN '${initialGrn.grnNumber}': it is CLOSED and its stock has been fully delivered`);
    return;
  }
  const trimmedChamber = createChamber.trim();
  if (!trimmedChamber || trimmedChamber.length > 20) {
    params.setFieldErrors({ chamber: 'Chamber is required (max 20 characters)' });
    params.setModalError(null);
    return;
  }
  const { payload, hasChanges } = buildEditGrnPayload({
    initialGrn,
    structuralLocked: params.structuralLocked,
    createCustomerId: params.createCustomerId,
    createDate: params.createDate,
    createCommodityId: params.createCommodityId,
    createChamber: params.createChamber,
    createBags: params.createBags,
    createBagType: params.createBagType,
    createRentType: params.createRentType,
    createRentMonths: params.createRentMonths,
    createRentAmount: params.createRentAmount,
    createBagPrice: params.createBagPrice,
    createSmallBagPrice: params.createSmallBagPrice,
    createBigBagPrice: params.createBigBagPrice,
    createTotalBagsWeight: params.createTotalBagsWeight,
    createPartyMark: params.createPartyMark,
    createVehicleNumber: params.createVehicleNumber,
    createRemarks: params.createRemarks,
  });
  if (!hasChanges) {
    params.setModalError('No changes detected to save');
    return;
  }
  params.setSubmitting(true);
  params.setModalError(null);
  try {
    const updated = await submitEditGrn(params.facilityId, initialGrn.id, payload);
    params.onSuccess(updated);
  } catch (err: unknown) {
    params.setModalError(err instanceof Error ? err.message : 'Failed to update GRN');
  } finally {
    params.setSubmitting(false);
  }
}

export async function handleCreateGrnSubmit(params: {
  facilityId: string;
  isGrnInvalid: boolean;
  createDate: string;
  createCustomerId: string;
  createCommodityId: string;
  createChamber: string;
  createBags: number | '';
  createBagType: BagType | '';
  createSmallBags: number | '';
  createBigBags: number | '';
  createGrnNumber: string;
  createRentType: RentType;
  createPartyMark: string;
  createVehicleNumber: string;
  createRemarks: string;
  isBondForLoan: boolean;
  loanStatus: LoanStatus;
  onSuccess: (savedGrn: Grn) => void;
  setFieldErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setModalError: React.Dispatch<React.SetStateAction<string | null>>;
  setSubmitting: React.Dispatch<React.SetStateAction<boolean>>;
}): Promise<void> {
  if (params.isGrnInvalid) {
    if (!params.createGrnNumber.trim() || params.createGrnNumber.trim().length !== 4) {
      params.setFieldErrors((prev) => ({ ...prev, grnNumber: 'GRN must be exactly 4 digits (numbers only)' }));
    }
    params.setModalError(null);
    focusField('create-gr-number');
    return;
  }

  const { errors, parsedChamber, normalizedVehicle } = validateCreateGrnForm({
    createDate: params.createDate,
    createCustomerId: params.createCustomerId, createCommodityId: params.createCommodityId,
    createChamber: params.createChamber, createBags: params.createBags,
    createBagType: params.createBagType, createSmallBags: params.createSmallBags,
    createBigBags: params.createBigBags, createGrnNumber: params.createGrnNumber,
    createRentType: params.createRentType, createPartyMark: params.createPartyMark,
    createVehicleNumber: params.createVehicleNumber,
  });

  if (Object.keys(errors).length > 0) {
    params.setFieldErrors(errors);
    params.setModalError(null);
    const firstKey = Object.keys(errors)[0];
    focusField(GRN_FIELD_ID_MAP[firstKey] ?? firstKey);
    return;
  }

  params.setSubmitting(true);
  params.setModalError(null);
  params.setFieldErrors({});
  try {
    const inwardDate = resolveOperationDate(params.createDate, new Date(`${params.createDate}T00:00:00+05:30`));
    const payload = buildCreateGrnPayload({
      facilityId: params.facilityId, inwardDate, grnNumber: params.createGrnNumber.trim(),
      customerId: params.createCustomerId, commodityId: params.createCommodityId,
      chamber: parsedChamber ?? params.createChamber, bags: Number(params.createBags),
      bagType: params.createBagType,
      smallBags: typeof params.createSmallBags === 'number' ? params.createSmallBags : undefined,
      bigBags: typeof params.createBigBags === 'number' ? params.createBigBags : undefined,
      rentType: params.createRentType, partyMark: params.createPartyMark,
      vehicleNumber: normalizedVehicle, remarks: params.createRemarks,
      isBondForLoan: params.isBondForLoan, loanStatus: params.loanStatus,
    });
    const created = await submitCreateGrn(params.facilityId, payload);
    params.onSuccess(created);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to create GRN';
    if (isDuplicateGrnError(msg)) {
      params.setFieldErrors((prev) => ({
        ...prev,
        grnNumber: msg.includes('already exists for this facility')
          ? msg
          : formatGrnDuplicateError(params.createGrnNumber),
      }));
      params.setModalError(null);
      focusField('create-gr-number');
    } else {
      params.setModalError(msg);
      focusField('grn-modal-error');
    }
  } finally {
    params.setSubmitting(false);
  }
}

export function computeGrnFormDirty(params: {
  isEdit: boolean;
  initialGrn?: Grn | null;
  structuralLocked: boolean;
  createCustomerId: string;
  createDate: string;
  createCommodityId: string;
  createChamber: string;
  createBags: number | '';
  createRentType: RentType;
  createGrnNumber: string;
  createPartyMark: string;
  createVehicleNumber: string;
  createRemarks: string;
  isBondForLoan: boolean;
}): boolean {
  if (params.isEdit && params.initialGrn) {
    const { initialGrn } = params;
    return buildEditGrnPayload({
      initialGrn, structuralLocked: params.structuralLocked,
      createCustomerId: params.createCustomerId, createDate: params.createDate,
      createCommodityId: params.createCommodityId, createChamber: params.createChamber,
      createBags: params.createBags, createBagType: initialGrn.bagType,
      createRentType: params.createRentType, createRentMonths: initialGrn.rentMonths ?? '',
      createRentAmount: initialGrn.rentAmount ?? '', createBagPrice: initialGrn.bagPrice ?? '',
      createSmallBagPrice: initialGrn.smallBagPrice ?? '',
      createBigBagPrice: initialGrn.bigBagPrice ?? '',
      createTotalBagsWeight: initialGrn.totalBagsWeight ?? '',
      createPartyMark: params.createPartyMark, createVehicleNumber: params.createVehicleNumber,
      createRemarks: params.createRemarks,
    }).hasChanges;
  }
  return Boolean(
    params.createGrnNumber.trim() || params.createCustomerId || params.createCommodityId ||
    params.createBags || params.createPartyMark.trim() || params.createVehicleNumber.trim() ||
    params.createRemarks.trim() || params.isBondForLoan,
  );
}
