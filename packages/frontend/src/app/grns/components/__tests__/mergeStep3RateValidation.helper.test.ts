import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { DEFAULT_BAG_CONFIRMATION } from '../bagConfirmation.helper';
import { validateStep3Proceed } from '../mergeStepValidation.helper';

describe('validateStep3Proceed Hybrid Rate Validations', () => {
  const sampleSource = {
    id: 'src-1',
    grnNumber: '2001',
    bags: 50,
    closingBags: 50,
  } as unknown as Grn;

  it('rejects Hybrid confirmation if quantity != closingBags', () => {
    expect(
      validateStep3Proceed({
        selectedSources: [sampleSource],
        sourceConfirmations: {
          'src-1': {
            ...DEFAULT_BAG_CONFIRMATION,
            category: 'Hybrid',
            quantity: 40,
            seasonalBagPrice: 100,
          },
        },
      }),
    ).toBe("Source GRN '2001': Hybrid bags must match 50 bags.");
  });

  it('rejects Hybrid confirmation if seasonalBagPrice is missing or <= 0', () => {
    const seasonalSource = {
      ...sampleSource,
      rentType: 'Seasonal',
      date: new Date('2026-03-15'),
    } as unknown as Grn;
    expect(
      validateStep3Proceed({
        selectedSources: [seasonalSource],
        movementDate: '2026-06-15',
        sourceConfirmations: {
          'src-1': {
            ...DEFAULT_BAG_CONFIRMATION,
            category: 'Hybrid',
            quantity: 50,
            seasonalBagPrice: 0,
          },
        },
      }),
    ).toBe("Source GRN '2001': Seasonal Rate is required and must be greater than 0.");
  });

  it('rejects Hybrid confirmation if monthlyBagPrice is missing or <= 0 when multi-year extension applies', () => {
    const extendedSource = {
      ...sampleSource,
      rentType: 'Seasonal',
      date: new Date('2025-01-10'),
    } as unknown as Grn;
    expect(
      validateStep3Proceed({
        selectedSources: [extendedSource],
        movementDate: '2026-02-15',
        sourceConfirmations: {
          'src-1': {
            ...DEFAULT_BAG_CONFIRMATION,
            category: 'Hybrid',
            quantity: 50,
            seasonalBagPrice: 120,
            monthlyBagPrice: 0,
          },
        },
      }),
    ).toBe("Source GRN '2001': Monthly Rate is required and must be greater than 0.");
  });

  it('accepts Hybrid confirmation when all required rates are positive', () => {
    const extendedSource = {
      ...sampleSource,
      rentType: 'Seasonal',
      date: new Date('2025-01-10'),
    } as unknown as Grn;
    expect(
      validateStep3Proceed({
        selectedSources: [extendedSource],
        movementDate: '2026-02-15',
        sourceConfirmations: {
          'src-1': {
            ...DEFAULT_BAG_CONFIRMATION,
            category: 'Hybrid',
            quantity: 50,
            seasonalBagPrice: 120,
            monthlyBagPrice: 15,
          },
        },
      }),
    ).toBeNull();
  });
});
