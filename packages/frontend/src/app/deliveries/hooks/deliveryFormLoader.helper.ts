import type { Grn, GrnInventorySummary } from '@cold-storage/contracts';
import { requestWithAuth } from '@/lib/api-client';
import { fetchAllFacilityGrns } from '@/lib/fetch-facility-grns';
import type { GrnWithdrawal } from '../types';

export async function fetchAvailableOpenGrns(facilityId: string): Promise<Grn[] | null> {
  try {
    const result = await fetchAllFacilityGrns(facilityId, { status: 'OPEN' });
    return result.ok ? result.items.filter((g) => (g.closingBags ?? g.bags) > 0) : null;
  } catch {
    return null;
  }
}

export async function fetchNextDeliveryGpNumber(facilityId: string): Promise<string | null> {
  try {
    const res = await requestWithAuth(
      `/api/facilities/${encodeURIComponent(facilityId)}/deliveries/next-gp-number`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { nextGpNumber?: string };
    return data.nextGpNumber ?? null;
  } catch {
    return 'GP-0001';
  }
}

export interface LoadedGrnDeliveryContext {
  summary: GrnInventorySummary | null;
  withdrawal: GrnWithdrawal | null;
  hamaliRate?: number;
  seasonalCommodityRates: { small: number; big: number } | null;
  monthlyCommodityRates: { small: number; big: number } | null;
  seasonalBagPriceOverride?: number | '';
  monthlyBagPriceOverride?: number | '';
}

export async function loadGrnDeliveryContext(params: {
  facilityId: string;
  targetId: string;
  matched?: Grn;
  isHybridGrn: boolean;
  grnPrice: number | '';
  refreshRentGate: (facilityId: string, grnId: string) => Promise<unknown>;
}): Promise<LoadedGrnDeliveryContext> {
  const { facilityId, targetId, matched, isHybridGrn, grnPrice, refreshRentGate } = params;
  const commodityId = matched?.commodityId;
  const [invRes, , rateRes] = await Promise.all([
    requestWithAuth(
      `/api/facilities/${encodeURIComponent(facilityId)}/grns/${encodeURIComponent(targetId)}/inventory-summary`,
    ),
    refreshRentGate(facilityId, targetId),
    commodityId
      ? requestWithAuth(`/api/commodities/${encodeURIComponent(commodityId)}/rates`)
      : Promise.resolve(null),
  ]);

  let summary: GrnInventorySummary | null = null;
  let withdrawal: GrnWithdrawal | null = null;
  if (invRes.ok) {
    const data = (await invRes.json()) as { summary: GrnInventorySummary };
    summary = data.summary;
    const { availableSmallBags: s, availableBigBags: b } = data.summary;
    const isSb = matched?.bagType === 'S/B' && !matched?.isCompositionVerified;
    withdrawal = {
      availableSmall: isSb ? s + b : s,
      availableBig: isSb ? s + b : b,
      smallBags: '',
      bigBags: '',
      quantity: '',
    };
  }

  let hamaliRate: number | undefined;
  let seasonalCommodityRates: { small: number; big: number } | null = null;
  let monthlyCommodityRates: { small: number; big: number } | null = null;
  let seasonalBagPriceOverride: number | '' | undefined;
  let monthlyBagPriceOverride: number | '' | undefined;

  if (rateRes?.ok) {
    const rData = (await rateRes.json()) as {
      items?: Array<{ rentType: string; smallRate: number; bigRate: number; isActive?: boolean }>;
      rate?: { smallRate: number; bigRate: number };
      hamaliRate?: number;
    };
    if (matched?.hamaliRate == null && typeof rData.hamaliRate === 'number') hamaliRate = rData.hamaliRate;
    const s = Array.isArray(rData.items)
      ? rData.items.find((r) => r.rentType === 'Seasonal' && r.isActive !== false)
      : null;
    const m = Array.isArray(rData.items)
      ? rData.items.find((r) => r.rentType === 'Monthly' && r.isActive !== false)
      : null;
    if (s) {
      seasonalCommodityRates = { small: s.smallRate, big: s.bigRate };
      if (isHybridGrn && grnPrice === '') seasonalBagPriceOverride = s.smallRate;
    }
    if (m) {
      monthlyCommodityRates = { small: m.smallRate, big: m.bigRate };
      if (isHybridGrn && grnPrice === '') monthlyBagPriceOverride = m.smallRate;
    } else if (rData.rate) {
      monthlyCommodityRates = { small: rData.rate.smallRate, big: rData.rate.bigRate };
      if (isHybridGrn && grnPrice === '') monthlyBagPriceOverride = rData.rate.smallRate;
    }
  }

  return {
    summary,
    withdrawal,
    hamaliRate,
    seasonalCommodityRates,
    monthlyCommodityRates,
    seasonalBagPriceOverride,
    monthlyBagPriceOverride,
  };
}
