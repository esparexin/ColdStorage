import type { DeliveryChallan } from '@cold-storage/contracts';
import type { DeliveryStatusTab } from './deliveryTabPersistence.helper';

export type { DeliveryStatusTab };
export type DeliveryRentStatusFilter = '' | 'DUE' | 'SETTLED' | 'UNSETTLED' | 'PARTIAL' | 'PENDING';

export function isDeliverySettled(d: DeliveryChallan): boolean {
  if (d.rentPaymentStatus === 'Settled') return true;
  if (
    d.rentRemainingBalance !== undefined &&
    d.rentRemainingBalance === 0 &&
    (d.rentTotalAmount ?? 0) > 0
  ) {
    return true;
  }
  return false;
}

export function isDeliveryDuePayment(d: DeliveryChallan): boolean {
  if (d.status === 'REVERSED') return false;
  if (isDeliverySettled(d)) return false;
  const remaining =
    d.rentRemainingBalance ?? (d.rentPaymentStatus === 'Not Settled' ? d.rentCharge ?? 0 : d.rentCharge ?? 0);
  return remaining > 0;
}

export function isDeliveryPartiallyPaid(d: DeliveryChallan): boolean {
  if (d.status === 'REVERSED') return false;
  if (isDeliverySettled(d)) return false;
  const remaining = d.rentRemainingBalance ?? 0;
  const paid = d.rentTotalPaid ?? 0;
  return remaining > 0 && paid > 0;
}

export function isDeliveryUnsettled(d: DeliveryChallan): boolean {
  if (d.status === 'REVERSED') return false;
  if (isDeliverySettled(d)) return false;
  const remaining =
    d.rentRemainingBalance ?? (d.rentPaymentStatus === 'Not Settled' ? d.rentCharge ?? 0 : d.rentCharge ?? 0);
  const paid = d.rentTotalPaid ?? 0;
  return remaining > 0 && paid === 0;
}

export const isDeliveryPendingPayment = isDeliveryDuePayment;
