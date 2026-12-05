import type { CommodityRate, Grn, GrnInventorySummary } from '@cold-storage/contracts';
import { requestWithAuth } from '@/lib/api-client';
import { fetchAllFacilityGrns } from '@/lib/fetch-facility-grns';
import type { GrnWithdrawal } from '../types';

export type AvailableOpenGrnsResult =
  | { ok: true; items: Grn[] }
  | { ok: false; error: string };

export async function fetchAvailableOpenGrns(facilityId: string): Promise<AvailableOpenGrnsResult> {
  try {
    const result = await fetchAllFacilityGrns(facilityId, { status: 'OPEN' });
    if (!result.ok) {
      return result;
    }
    return {
      ok: true,
      items: result.items.filter((g) => (g.closingBags ?? g.bags) > 0),
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error && err.message.trim().length > 0
        ? err.message
        : 'Network error while loading Inward stock. Please check your connection and try again.';
    return { ok: false, error: message };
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
  currentCommodityHamaliRate?: number;
  seasonalCommodityRates: { small: number; big: number } | null;
  monthlyCommodityRates: { small: number; big: number } | null;
  seasonalRateDoc?: CommodityRate | null;
  monthlyRateDoc?: CommodityRate | null;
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
  let currentCommodityHamaliRate: number | undefined;
  let seasonalCommodityRates: { small: number; big: number } | null = null;
  let monthlyCommodityRates: { small: number; big: number } | null = null;
  let seasonalRateDoc: CommodityRate | null = null;
  let monthlyRateDoc: CommodityRate | null = null;
  let seasonalBagPriceOverride: number | '' | undefined;
  let monthlyBagPriceOverride: number | '' | undefined;

  if (rateRes?.ok) {
    const rData = (await rateRes.json()) as {
      items?: CommodityRate[];
      rate?: { smallRate: number; bigRate: number };
      hamaliRate?: number;
    };
    if (typeof rData.hamaliRate === 'number') {
      currentCommodityHamaliRate = rData.hamaliRate;
      if (matched?.hamaliRate == null) hamaliRate = rData.hamaliRate;
    }
    const s = Array.isArray(rData.items)
      ? rData.items.find((r) => r.rentType === 'Seasonal' && r.isActive !== false)
      : null;
    const m = Array.isArray(rData.items)
      ? rData.items.find((r) => r.rentType === 'Monthly' && r.isActive !== false)
      : null;
    if (s) {
      seasonalRateDoc = s;
      seasonalCommodityRates = { small: s.smallRate, big: s.bigRate };
      if (isHybridGrn && grnPrice === '') seasonalBagPriceOverride = s.smallRate;
    }
    if (m) {
      monthlyRateDoc = m;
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
    currentCommodityHamaliRate,
    seasonalCommodityRates,
    monthlyCommodityRates,
    seasonalRateDoc,
    monthlyRateDoc,
    seasonalBagPriceOverride,
    monthlyBagPriceOverride,
  };
}

export const EMPTY_WITHDRAWAL: GrnWithdrawal = { availableSmall: 0, availableBig: 0, smallBags: '', bigBags: '', quantity: '' };

export function createDeliveryIdempotencyKey(): string {
  return `del-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function findInitialDeliveryGrn(availableGrns: Grn[], initialGrnId: string): Grn | undefined {
  return (
    availableGrns.find((g) => g.id === initialGrnId || g.grnNumber === initialGrnId) ??
    availableGrns.find((g) => g.remarks?.includes(`GRN ${initialGrnId}`) || g.remarks?.includes(initialGrnId))
  );
}

export function applyLoadedGrnContext(
  ctx: LoadedGrnDeliveryContext,
  setters: {
    setGrnSummary: (v: GrnInventorySummary | null) => void;
    setWithdrawal: (v: GrnWithdrawal) => void;
    setHamaliRate: (v: number) => void;
    setCurrentCommodityHamaliRate?: (v: number | undefined) => void;
    setSeasonalCommodityRates: (v: { small: number; big: number } | null) => void;
    setMonthlyCommodityRates: (v: { small: number; big: number } | null) => void;
    setCommodityRateDocs?: (v: { seasonal: CommodityRate | null; monthly: CommodityRate | null }) => void;
    setSeasonalBagPrice: (v: number | '') => void;
    setMonthlyBagPrice: (v: number | '') => void;
  },
): void {
  if (ctx.summary) setters.setGrnSummary(ctx.summary);
  if (ctx.withdrawal) setters.setWithdrawal(ctx.withdrawal);
  if (ctx.hamaliRate !== undefined) setters.setHamaliRate(ctx.hamaliRate);
  setters.setCurrentCommodityHamaliRate?.(ctx.currentCommodityHamaliRate);
  if (ctx.seasonalCommodityRates) setters.setSeasonalCommodityRates(ctx.seasonalCommodityRates);
  if (ctx.monthlyCommodityRates) setters.setMonthlyCommodityRates(ctx.monthlyCommodityRates);
  setters.setCommodityRateDocs?.({ seasonal: ctx.seasonalRateDoc ?? null, monthly: ctx.monthlyRateDoc ?? null });
  if (ctx.seasonalBagPriceOverride !== undefined) setters.setSeasonalBagPrice(ctx.seasonalBagPriceOverride);
  if (ctx.monthlyBagPriceOverride !== undefined) setters.setMonthlyBagPrice(ctx.monthlyBagPriceOverride);
}
