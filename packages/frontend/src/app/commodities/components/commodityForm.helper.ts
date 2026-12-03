import { hamaliRateSchema, type Commodity, type SeasonDuration } from '@cold-storage/contracts';

export interface CommodityFormInitialState {
  name: string;
  seasonDuration: SeasonDuration;
  isHamaliApplicable: boolean;
  hamaliRate: string;
  isActive: boolean;
}

export interface CommodityMutationPayload {
  name: string;
  seasonDuration: SeasonDuration;
  isHamaliApplicable: boolean;
  hamaliRate: number;
  isActive: boolean;
}

export type CommodityFormValidationResult =
  | { ok: true; name: string; hamaliRate: number }
  | { ok: false; field: 'name' | 'hamali'; message: string };

/** Derives initial form values for creating or editing a commodity. */
export function getInitialCommodityFormState(
  commodity?: Commodity | null,
): CommodityFormInitialState {
  return {
    name: commodity?.name ?? '',
    seasonDuration: commodity?.seasonDuration ?? 'Seasonal',
    isHamaliApplicable:
      commodity?.isHamaliApplicable ?? (commodity?.hamaliRate ? commodity.hamaliRate > 0 : false),
    hamaliRate:
      commodity?.hamaliRate != null && commodity.hamaliRate > 0 ? String(commodity.hamaliRate) : '0',
    isActive: commodity?.isActive ?? true,
  };
}

/** Validates commodity name and optional Hamali rate before submission. */
export function validateCommodityForm(input: {
  name: string;
  isHamaliApplicable: boolean;
  hamaliRate: string;
}): CommodityFormValidationResult {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    return { ok: false, field: 'name', message: 'Commodity name is required' };
  }

  let parsedHamali = 0;
  if (input.isHamaliApplicable) {
    parsedHamali = parseFloat(input.hamaliRate);
    const hamaliCheck = hamaliRateSchema.safeParse(parsedHamali);
    if (!hamaliCheck.success) {
      return {
        ok: false,
        field: 'hamali',
        message: hamaliCheck.error.issues[0]?.message ?? 'Hamali rate must be a non-negative number',
      };
    }
  }

  return { ok: true, name: trimmedName, hamaliRate: parsedHamali };
}

/** Builds endpoint URL, HTTP method, and JSON body for commodity create/update. */
export function buildCommodityMutationRequest(
  commodity: Commodity | null | undefined,
  payload: CommodityMutationPayload,
): { url: string; method: 'POST' | 'PATCH'; body: CommodityMutationPayload } {
  return {
    url: commodity ? `/api/commodities/${commodity.id}` : '/api/commodities',
    method: commodity ? 'PATCH' : 'POST',
    body: payload,
  };
}
