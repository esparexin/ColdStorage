import { resolveOperationDate } from '../../../lib/date-format';
import {
  isHybridBagCategory,
  normalizeIndianVehicleNumber,
  type BagType,
  type ConfirmedDispatchAllocation,
  type OutwardBagCategory,
  type UnclassifiedDispatchAllocation,
  type YearlyHybridRates,
} from '@cold-storage/contracts';

export interface DeliveryPayloadInput {
  grnId: string;
  createDate: string;
  smallBags: number;
  bigBags: number;
  quantity?: number;
  bagType?: BagType;
  bagCategory?: OutwardBagCategory;
  seasonalBagPrice?: number;
  monthlyBagPrice?: number;
  bagPrice?: number;
  yearlyHybridRates?: YearlyHybridRates;
  rentCharge?: number;
  paymentAmount?: number;
  paymentMode?: 'Cash' | 'UPI';
  paymentReference?: string;
  createVehicleNumber: string;
  createDriverName: string;
  createWeight: number | '';
  createGpNumber: string;
  createRemarks: string;
  idempotencyKey?: string;
  unclassifiedDispatch?: UnclassifiedDispatchAllocation;
  confirmedDispatch?: ConfirmedDispatchAllocation;
}

/**
 * Builds the POST /deliveries payload. The composition ({smallBags, bigBags}) is what the
 * delivery API requires; the single-quantity UI maps onto it before this point, so this
 * builder stays a straight pass-through with optional transport fields.
 */
export function buildDeliveryPayload(input: DeliveryPayloadInput): Record<string, unknown> {
  const isHybrid = input.bagType === 'Hybrid' || isHybridBagCategory(input.bagCategory);
  const hasSpecificBags = input.smallBags > 0 || input.bigBags > 0;
  const totalQuantity =
    isHybrid && typeof input.quantity === 'number' && input.quantity > 0 && !hasSpecificBags
      ? input.quantity
      : input.smallBags + input.bigBags;
  const payload: Record<string, unknown> = {
    grnId: input.grnId,
    date: resolveOperationDate(input.createDate, new Date(input.createDate)),
    quantity: totalQuantity,
    smallBags: isHybrid && !hasSpecificBags ? 0 : input.smallBags,
    bigBags: isHybrid && !hasSpecificBags ? 0 : input.bigBags,
  };

  payload.bagType = input.bagType ?? (isHybrid ? 'Hybrid' : 'S/B');
  if (input.bagCategory) {
    payload.bagCategory = input.bagCategory;
  }
  if (isHybrid) {
    if (typeof input.seasonalBagPrice === 'number' && input.seasonalBagPrice > 0) {
      payload.seasonalBagPrice = input.seasonalBagPrice;
    }
    if (typeof input.monthlyBagPrice === 'number' && input.monthlyBagPrice > 0) {
      payload.monthlyBagPrice = input.monthlyBagPrice;
    }
    if (typeof input.bagPrice === 'number' && input.bagPrice > 0) {
      payload.bagPrice = input.bagPrice;
    }
    if (input.yearlyHybridRates && Object.keys(input.yearlyHybridRates).length > 0) {
      payload.yearlyHybridRates = input.yearlyHybridRates;
    }
  }
  if (typeof input.rentCharge === 'number' && input.rentCharge >= 0) {
    payload.rentCharge = input.rentCharge;
  }
  if (typeof input.paymentAmount === 'number' && input.paymentAmount >= 0) {
    payload.paymentAmount = input.paymentAmount;
    if (input.paymentMode) payload.paymentMode = input.paymentMode;
    if (input.paymentReference?.trim()) payload.paymentReference = input.paymentReference.trim();
  }
  if (input.createVehicleNumber.trim()) {
    payload.vehicleNumber = normalizeIndianVehicleNumber(input.createVehicleNumber);
  }
  if (input.createDriverName.trim()) {
    payload.driverName = input.createDriverName.trim();
  }
  if (input.createWeight !== '' && typeof input.createWeight === 'number' && input.createWeight > 0) {
    payload.weight = input.createWeight;
  }
  if (input.createGpNumber.trim()) {
    payload.gpNumber = input.createGpNumber.trim();
  }
  if (input.createRemarks.trim()) {
    payload.remarks = input.createRemarks.trim();
  }
  if (input.idempotencyKey?.trim()) {
    payload.idempotencyKey = input.idempotencyKey.trim();
  }
  if (input.unclassifiedDispatch) {
    payload.unclassifiedDispatch = input.unclassifiedDispatch;
  }
  if (input.confirmedDispatch) {
    payload.confirmedDispatch = input.confirmedDispatch;
  }

  return payload;
}
