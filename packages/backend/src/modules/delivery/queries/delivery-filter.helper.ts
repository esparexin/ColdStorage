import { CHALLAN_ID_REGEX_PATTERNS, type DeliveryChallan, type DeliveryQuery, type DeliveryRentStatusQuery, type DeliveryTabQuery } from '@cold-storage/contracts';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Builds the base Mongo query filter for outward delivery listing. */
export function buildDeliveryBaseFilter(
  facilityId: string,
  query: DeliveryQuery,
): Record<string, unknown> {
  const filter: Record<string, unknown> = { facilityId };
  // Filter before pagination. Older challans predate billScope and use the shared ID families.
  if (query.billScope === 'OUTWARD') {
    const { repackFamily, sorting, merge, transfer } = CHALLAN_ID_REGEX_PATTERNS;
    filter.$and = [{ $or: [
      { billScope: 'OUTWARD' },
      { billScope: null, id: { $not: { $regex: [repackFamily, sorting, merge, transfer].join('|') } } },
    ] }];
  }
  if (query.grnId) filter.grnId = query.grnId;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.status) {
    filter.status = query.status;
  } else if (
    query.tab === 'ACTIVE' ||
    query.tab === 'CLOSED' ||
    query.tab === 'DUE' ||
    query.rentStatus === 'SETTLED' ||
    query.rentStatus === 'DUE'
  ) {
    filter.status = 'ISSUED';
  }
  if (query.search && query.search.trim()) {
    const regex = { $regex: escapeRegExp(query.search.trim()), $options: 'i' };
    filter.$or = [
      { challanNumber: regex },
      { grnNumber: regex },
      { customerName: regex },
      { commodityName: regex },
      { vehicleNumber: regex },
      { driverName: regex },
      { marks: regex },
    ];
  }
  return filter;
}

function isSettledChallan(d: DeliveryChallan): boolean {
  if (d.status === 'REVERSED') return false;
  if (d.rentPaymentStatus === 'Settled') return true;
  return (
    d.rentRemainingBalance !== undefined &&
    d.rentRemainingBalance === 0 &&
    (d.rentTotalAmount ?? 0) > 0
  );
}

function isDueChallan(d: DeliveryChallan): boolean {
  if (d.status === 'REVERSED' || isSettledChallan(d)) return false;
  const remaining = d.rentRemainingBalance ?? d.rentCharge ?? 0;
  return remaining > 0;
}

/** Evaluates derived tab and rent-status filters after ledger/payment reconciliation. */
export function matchesDeliveryDerivedFilters(
  item: DeliveryChallan,
  tab?: DeliveryTabQuery,
  rentStatus?: DeliveryRentStatusQuery,
): boolean {
  if (tab === 'ACTIVE') {
    if (item.status !== 'ISSUED' || (item.remainingTotalBags !== undefined && item.remainingTotalBags <= 0)) {
      return false;
    }
  } else if (tab === 'CLOSED') {
    if (item.status !== 'ISSUED' || item.remainingTotalBags !== 0) {
      return false;
    }
  } else if (tab === 'DUE') {
    if (!isDueChallan(item)) return false;
  }

  if (rentStatus === 'SETTLED') return isSettledChallan(item);
  if (rentStatus === 'DUE') return isDueChallan(item);
  return true;
}
