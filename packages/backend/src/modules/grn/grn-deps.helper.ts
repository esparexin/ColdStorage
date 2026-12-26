import {
  calculateHamaliAmount, calculateNetRentAmount,
  isBagCompositionVerified,
  isHybridBagCategory,
  normalizeBagComposition,
  rentMonthsForType, resolveInwardRentType, rentTypeSchema,
  type BagType,
  type CreateGrnInput,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../database/models/commodity.model.js';
import { CustomerModel } from '../../database/models/customer.model.js';
import { FacilityModel } from '../../database/models/facility.model.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { commodityRateService } from '../commodities/commodity-rate.service.js';
import { resolveEffectiveHamaliRate } from '../common/hamali-resolution.js';
import { validateOperationalDate } from '../common/operational-date.helper.js';

/** Verifies that the target facility exists and is active. */
export async function assertFacilityActive(facilityId: string): Promise<void> {
  const facility = await FacilityModel.findOne({ id: toEqId(facilityId) }).lean().exec();
  if (!facility) {
    throw new Error(`Facility '${facilityId}' not found`);
  }
  if (!facility.isActive) {
    throw new Error(`Facility '${facility.name}' is inactive`);
  }
}

/** Verifies that the customer exists, is active, and is registered for the target facility. */
export async function assertCustomerActiveInFacility(
  facilityId: string,
  customerId: string,
): Promise<{ id: string; name: string }> {
  const customer = await CustomerModel.findOne({ id: toEqId(customerId) }).lean().exec();
  if (!customer) {
    throw new Error(`Customer '${customerId}' not found`);
  }
  if (!customer.isActive) {
    throw new Error(`Customer '${customer.name}' is inactive`);
  }
  if (!customer.facilityIds.includes(facilityId)) {
    throw new Error(`Customer '${customer.name}' is not registered for facility '${facilityId}'`);
  }
  return { id: customer.id, name: customer.name };
}

/** Verifies that the commodity exists and is active, returning its Hamali config alongside identity. */
export async function assertCommodityActive(commodityId: string) {
  const commodity = await CommodityModel.findOne({ id: toEqId(commodityId) }).lean().exec();
  if (!commodity) {
    throw new Error(`Commodity '${commodityId}' not found`);
  }
  if (!commodity.isActive) {
    throw new Error(`Commodity '${commodity.name}' is inactive`);
  }
  return commodity;
}

/** Pre-flight validation and derivation for new inward GRN persistence. */
export async function prepareCreateGrnValues(
  facilityId: string,
  input: CreateGrnInput,
  requireRates: boolean,
  historicalImport = false,
): Promise<{
  customer: { id: string; name: string };
  commodity: Awaited<ReturnType<typeof assertCommodityActive>>;
  inwardDate: Date;
  effectiveBagType: BagType;
  composition: ReturnType<typeof normalizeBagComposition>;
  isCompositionVerified: boolean;
  smallBagWeight: number | null;
  bigBagWeight: number | null;
  rentType: CreateGrnInput['rentType'];
  rentMonths: number | null;
  finalRentAmount: number;
  hamaliRate: number;
  hamaliAmount: number;
}> {
  const [facRes, custRes, commRes] = await Promise.allSettled([
    assertFacilityActive(facilityId),
    assertCustomerActiveInFacility(facilityId, input.customerId),
    assertCommodityActive(input.commodityId),
  ]);
  if (facRes.status === 'rejected') throw facRes.reason;
  if (custRes.status === 'rejected') throw custRes.reason;
  if (commRes.status === 'rejected') throw commRes.reason;
  const customer = custRes.value;
  const commodity = commRes.value;

  const requestedType = rentTypeSchema.parse(input.rentType);
  const rentType = historicalImport ? requestedType : resolveInwardRentType(commodity.seasonDuration, requestedType);
  const { bagType, smallBagPrice, bigBagPrice, bagPrice, rentAmount, bags, smallBags, bigBags } = input;
  const hasSubmittedRates = smallBagPrice != null || bigBagPrice != null || bagPrice != null || (rentAmount != null && rentAmount > 0);
  if (requestedType !== rentType && hasSubmittedRates) {
    throw new Error('Submitted rent terms do not match the commodity storage duration');
  }
  if (!historicalImport && isHybridBagCategory(bagType) && hasSubmittedRates) {
    throw new Error('Enter the Hybrid price at physical repacking or outward');
  } else if (requireRates || hasSubmittedRates) {
    await commodityRateService.validateSubmittedRates(
      input.commodityId, rentType,
      { bagType, smallBagPrice, bigBagPrice, bagPrice, rentAmount, bags, smallBags, bigBags, rentMonths: input.rentMonths },
      { requireRates },
    );
  }

  const inwardDate = validateOperationalDate(input.date, { label: 'Inward' });
  const effectiveBagType = input.bagType || 'S/B';
  const composition = normalizeBagComposition({
    bagType: effectiveBagType,
    bags: input.bags,
    smallBags: input.smallBags,
    bigBags: input.bigBags,
  });
  const hasExplicitSplit =
    input.smallBags != null && input.bigBags != null && (input.smallBags + input.bigBags === input.bags);
  const isCompositionVerified =
    typeof (input as Record<string, unknown>).isCompositionVerified === 'boolean'
      ? ((input as Record<string, unknown>).isCompositionVerified as boolean)
      : effectiveBagType === 'S' || effectiveBagType === 'B'
        ? true
        : hasExplicitSplit
          ? isBagCompositionVerified({
              bagType: effectiveBagType,
              bags: input.bags,
              smallBags: input.smallBags,
              bigBags: input.bigBags,
            })
          : false;

  const smallBagWeight = input.smallBagWeight ?? null, bigBagWeight = input.bigBagWeight ?? null;
  const rentMonths = rentMonthsForType(rentType) ?? (input.rentMonths ?? null);
  const hamaliRate = resolveEffectiveHamaliRate(null, commodity);
  const agreed = calculateNetRentAmount({
    rentType, bags, bagType: effectiveBagType, smallBags, bigBags,
    smallBagPrice, bigBagPrice, bagPrice, rentMonths,
  }, hamaliRate);
  // An explicit inclusive agreement splits off intake hamali; explicit net balances or zeros stay untouched.
  const splitInclusive = Boolean(rentAmount && rentAmount === agreed.grossRent && agreed.grossRent > agreed.netStorageRent);
  const finalRentAmount = splitInclusive ? agreed.netStorageRent : (rentAmount != null && rentAmount > 0 ? rentAmount : 0);
  const hamaliAmount = historicalImport || splitInclusive ? calculateHamaliAmount(input.bags, hamaliRate) : 0;

  return {
    customer,
    commodity,
    inwardDate,
    effectiveBagType,
    composition,
    isCompositionVerified,
    smallBagWeight,
    bigBagWeight,
    rentType, rentMonths,
    finalRentAmount,
    hamaliRate,
    hamaliAmount,
  };
}
