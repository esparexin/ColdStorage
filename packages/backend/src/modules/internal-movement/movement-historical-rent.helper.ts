import {
  isHybridBagCategory, resolveInclusiveNetStorageRent,
} from '@cold-storage/contracts';
import {
  computeExpectedDeliveryRent,
  type ComputeDeliveryRentParams,
} from '../delivery/handlers/delivery-rent.helper.js';

export interface ComputeMovementHistoricalNetRentParams extends ComputeDeliveryRentParams {
  hamaliShare: number;
}

/**
 * Shared movement historical net-rent resolver for Merge, Sorting, and Ownership Transfer.
 * Computes expected storage rent and separates any included inward Hamali share.
 */
export async function computeMovementHistoricalNetRent(
  params: ComputeMovementHistoricalNetRentParams,
): Promise<number> {
  const { hamaliShare, ...deliveryRentParams } = params;
  if (isHybridBagCategory(params.bagType) || isHybridBagCategory(params.bagCategory)) return 0;
  const { expectedRentCharge, hamaliIncludedInExpectedRent } =
    await computeExpectedDeliveryRent(deliveryRentParams);
  return resolveInclusiveNetStorageRent(
    expectedRentCharge,
    hamaliShare,
    expectedRentCharge > 0 && hamaliIncludedInExpectedRent,
  );
}
