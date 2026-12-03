import { describe, expect, it } from 'vitest';
import type { Commodity } from '@cold-storage/contracts';
import {
  buildCommodityMutationRequest,
  getInitialCommodityFormState,
  validateCommodityForm,
} from '../commodityForm.helper';

const baseCommodity: Commodity = {
  id: 'cmd-1',
  name: 'Potato (Jyoti)',
  seasonDuration: 'Seasonal_3M',
  isHamaliApplicable: true,
  hamaliRate: 12.5,
  isActive: false,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('commodityForm.helper', () => {
  it('returns default initial form state when creating a commodity', () => {
    expect(getInitialCommodityFormState(null)).toEqual({
      name: '',
      seasonDuration: 'Seasonal',
      isHamaliApplicable: false,
      hamaliRate: '0',
      isActive: true,
    });
  });

  it('hydrates initial form state from an existing commodity including legacy hamaliRate fallback', () => {
    expect(getInitialCommodityFormState(baseCommodity)).toEqual({
      name: 'Potato (Jyoti)',
      seasonDuration: 'Seasonal_3M',
      isHamaliApplicable: true,
      hamaliRate: '12.5',
      isActive: false,
    });

    expect(
      getInitialCommodityFormState({
        ...baseCommodity,
        isHamaliApplicable: undefined as unknown as boolean,
        hamaliRate: 8,
      }),
    ).toMatchObject({
      isHamaliApplicable: true,
      hamaliRate: '8',
    });

    expect(
      getInitialCommodityFormState({
        ...baseCommodity,
        isHamaliApplicable: undefined as unknown as boolean,
        hamaliRate: 0,
      }),
    ).toMatchObject({
      isHamaliApplicable: false,
      hamaliRate: '0',
    });
  });

  it('validates required commodity name and optional hamali rate', () => {
    expect(
      validateCommodityForm({ name: '   ', isHamaliApplicable: false, hamaliRate: '0' }),
    ).toEqual({
      ok: false,
      field: 'name',
      message: 'Commodity name is required',
    });

    const badHamali = validateCommodityForm({
      name: 'Onion',
      isHamaliApplicable: true,
      hamaliRate: '-5',
    });
    expect(badHamali.ok).toBe(false);
    if (!badHamali.ok) {
      expect(badHamali.field).toBe('hamali');
    }

    expect(
      validateCommodityForm({ name: '  Onion  ', isHamaliApplicable: false, hamaliRate: '99' }),
    ).toEqual({
      ok: true,
      name: 'Onion',
      hamaliRate: 0,
    });

    expect(
      validateCommodityForm({ name: 'Potato', isHamaliApplicable: true, hamaliRate: '14.5' }),
    ).toEqual({
      ok: true,
      name: 'Potato',
      hamaliRate: 14.5,
    });
  });

  it('builds POST request for create and PATCH request for edit', () => {
    const payload = {
      name: 'Potato',
      seasonDuration: 'Seasonal' as const,
      isHamaliApplicable: true,
      hamaliRate: 10,
      isActive: true,
    };
    expect(buildCommodityMutationRequest(null, payload)).toEqual({
      url: '/api/commodities',
      method: 'POST',
      body: payload,
    });
    expect(buildCommodityMutationRequest(baseCommodity, payload)).toEqual({
      url: '/api/commodities/cmd-1',
      method: 'PATCH',
      body: payload,
    });
  });
});
