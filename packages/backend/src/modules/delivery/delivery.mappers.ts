import type { DeliveryChallan } from '@cold-storage/contracts';
import type { DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';

export { isTransientError } from '../common/mongo-retry.helper.js';

export function toChallanEntity(doc: DeliveryChallanDoc | Record<string, unknown> | unknown): DeliveryChallan {
  const d = doc as Record<string, unknown>;
  const smallBags = Number(d.smallBags ?? 0);
  const bigBags = Number(d.bigBags ?? 0);
  return {
    id: String(d.id),
    facilityId: String(d.facilityId),
    challanNumber: String(d.challanNumber),
    date: d.date instanceof Date ? d.date : new Date(String(d.date)),
    grnId: String(d.grnId),
    grnNumber: String(d.grnNumber),
    customerId: String(d.customerId),
    customerName: String(d.customerName),
    commodityId: String(d.commodityId),
    commodityName: String(d.commodityName),
    chamber: String(d.chamber),
    bagType: d.bagType ? (d.bagType as DeliveryChallan['bagType']) : undefined,
    bagCategory: d.bagCategory ? (d.bagCategory as DeliveryChallan['bagCategory']) : undefined,
    bagPrice: d.bagPrice !== null && d.bagPrice !== undefined ? Number(d.bagPrice) : null,
    seasonalBagPrice: d.seasonalBagPrice !== null && d.seasonalBagPrice !== undefined ? Number(d.seasonalBagPrice) : null,
    monthlyBagPrice: d.monthlyBagPrice !== null && d.monthlyBagPrice !== undefined ? Number(d.monthlyBagPrice) : null,
    ...(d.yearlyHybridRates != null ? { yearlyHybridRates: d.yearlyHybridRates as DeliveryChallan['yearlyHybridRates'] } : {}),
    ...(d.periodRatesByKey != null ? { periodRatesByKey: d.periodRatesByKey as DeliveryChallan['periodRatesByKey'] } : {}),
    smallBags,
    bigBags,
    totalBags: smallBags + bigBags,
    marks: d.marks ? String(d.marks) : null,
    gpNumber: d.gpNumber ? String(d.gpNumber) : null,
    vehicleNumber: d.vehicleNumber ? String(d.vehicleNumber) : null,
    driverName: d.driverName ? String(d.driverName) : null,
    weight: d.weight !== null && d.weight !== undefined ? Number(d.weight) : null,
    remarks: d.remarks ? String(d.remarks) : null,
    rentCharge: d.rentCharge !== null && d.rentCharge !== undefined ? Number(d.rentCharge) : undefined,
    idempotencyKey: d.idempotencyKey ? String(d.idempotencyKey) : null,
    unclassifiedDispatch: (d.unclassifiedDispatch as DeliveryChallan['unclassifiedDispatch']) ?? null,
    confirmedDispatch: (d.confirmedDispatch as DeliveryChallan['confirmedDispatch']) ?? null,
    movementId: d.movementId ? String(d.movementId) : null,
    billScope: (d.billScope as DeliveryChallan['billScope']) ?? null,
    hamaliGenerationMode: (d.hamaliGenerationMode as DeliveryChallan['hamaliGenerationMode']) ?? null,
    billedSmallRate: d.billedSmallRate != null ? Number(d.billedSmallRate) : null,
    billedBigRate: d.billedBigRate != null ? Number(d.billedBigRate) : null,
    billedHamaliRate: d.billedHamaliRate != null ? Number(d.billedHamaliRate) : null,
    billedHamaliBags: d.billedHamaliBags != null ? Number(d.billedHamaliBags) : null,
    billedNetRentAmount: d.billedNetRentAmount != null ? Number(d.billedNetRentAmount) : null,
    billedHamaliAmount: d.billedHamaliAmount != null ? Number(d.billedHamaliAmount) : null,
    status: d.status as DeliveryChallan['status'],
    issuedBy: String(d.issuedBy),
    createdAt: d.createdAt instanceof Date ? d.createdAt : new Date(String(d.createdAt)),
    updatedAt: d.updatedAt instanceof Date ? d.updatedAt : new Date(String(d.updatedAt)),
  };
}
