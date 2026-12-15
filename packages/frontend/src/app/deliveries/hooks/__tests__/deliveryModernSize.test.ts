import { describe, expect, it } from 'vitest';
import {
  computeOutwardRentCharge,
  formatOutwardRentFormula,
} from '../deliveryRent.helper';
import {
  validateDeliveryForm,
  type ValidateDeliveryFormInput,
} from '../deliveryFormValidation.helper';

describe('Hybrid outward delivery flow', () => {
  const baseInput: ValidateDeliveryFormInput = {
    createGrnId: 'grn-1',
    createDate: '2026-10-06T10:00',
    smallBags: 0,
    bigBags: 0,
    totalWithdrawingBags: 50,
    availableSmall: 30,
    availableBig: 40,
    createVehicleNumber: 'UP32AA1111',
    createGpNumber: 'GP-0001',
    createDriverName: 'Ramesh Singh',
    isLoanHoldActive: false,
    selectedGrnNumber: 'GRN-26-27-0001',
    isHybrid: true,
    bagPrice: 60,
  };

  describe('computeOutwardRentCharge with Hybrid bags', () => {
    it('calculates seasonal rent for Hybrid as quantity * manual price', () => {
      const rent = computeOutwardRentCharge({
        rentType: 'Seasonal',
        bagCategory: 'Hybrid',
        quantity: 100,
        manualBagPrice: 65,
      });
      expect(rent).toBe(6500);
    });

    it('calculates monthly rent for Hybrid independently of rentMonths', () => {
      const rent = computeOutwardRentCharge({
        rentType: 'Monthly',
        bagCategory: 'Hybrid',
        quantity: 50,
        manualBagPrice: 20,
        rentMonths: 3,
      });
      expect(rent).toBe(1000);
    });

    it('returns 0 when quantity is 0 or manualBagPrice is not provided', () => {
      expect(
        computeOutwardRentCharge({
          rentType: 'Seasonal',
          bagCategory: 'Hybrid',
          quantity: 0,
          manualBagPrice: 65,
        }),
      ).toBe(0);

      expect(
        computeOutwardRentCharge({
          rentType: 'Seasonal',
          bagCategory: 'Hybrid',
          quantity: 100,
        }),
      ).toBe(0);
    });
  });

  describe('formatOutwardRentFormula with Hybrid bags', () => {
    it('formats single season formula cleanly', () => {
      const formula = formatOutwardRentFormula(
        'Seasonal',
        'Hybrid',
        10,
        0,
        50,
        50,
      );
      expect(formula).toBe('10 Hybrid bags × ₹50/bag');
    });

    it('formats monthly formula without months count', () => {
      const formula = formatOutwardRentFormula(
        'Monthly',
        'Hybrid',
        20,
        0,
        15,
        15,
        2,
      );
      expect(formula).toBe('20 Hybrid bags × ₹15/bag');
    });
  });

  describe('validateDeliveryForm with Hybrid bags', () => {
    it('validates successfully when quantity and price are valid', () => {
      const res = validateDeliveryForm(baseInput);
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual({});
    });

    it('requires price per bag when isHybrid is true', () => {
      const res = validateDeliveryForm({
        ...baseInput,
        bagPrice: undefined,
      });
      expect(res.isValid).toBe(false);
      expect(res.errors.bagPrice).toBe('Please enter a valid price per bag');
    });

    it('rejects non-positive price per bag', () => {
      const res = validateDeliveryForm({
        ...baseInput,
        bagPrice: 0,
      });
      expect(res.isValid).toBe(false);
      expect(res.errors.bagPrice).toBe('Please enter a valid price per bag');
    });

    it('rejects withdrawing more than total available stock', () => {
      const res = validateDeliveryForm({
        ...baseInput,
        totalWithdrawingBags: 80, // available total is 30 + 40 = 70
      });
      expect(res.isValid).toBe(false);
      expect(res.errors.bags).toBe('Cannot deliver 80 bags (only 70 available)');
    });

    it('accepts one price above Hamali', () => {
      const res = validateDeliveryForm({ ...baseInput, bagPrice: 26, hamaliRate: 25 });
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual({});
    });

    it.each([24, 25])('rejects a price of %i at or below Hamali', (bagPrice) => {
      const res = validateDeliveryForm({ ...baseInput, bagPrice, hamaliRate: 25 });
      expect(res.isValid).toBe(false);
      expect(res.errors.bagPrice).toContain('must exceed the Hamali rate');
    });
  });

  describe('computeOutwardRentCharge with Hybrid multi-year', () => {
    it('applies one price to the released quantity across seasons', () => {
      const rent = computeOutwardRentCharge({
        rentType: 'Seasonal',
        bagCategory: 'Hybrid',
        smallBags: 10,
        bigBags: 10,
        inwardDate: '2024-07-10',
        deliveryDate: '2026-10-10',
        manualBagPrice: 100,
      });
      expect(rent).toBe(2000);
    });

    it('calculates multi-year rent for canonical Hybrid bagCategory', () => {
      const rent = computeOutwardRentCharge({
        rentType: 'Seasonal',
        bagCategory: 'Hybrid',
        quantity: 20,
        inwardDate: '2024-07-10',
        deliveryDate: '2026-10-10',
        manualBagPrice: 100,
      });
      expect(rent).toBe(2000);
    });
  });

  describe('canonical Hybrid outward bag category', () => {
    it('formats Hybrid rent formulas with Hybrid label', () => {
      expect(formatOutwardRentFormula('Seasonal', 'Hybrid', 10, 0, 50, 50))
        .toBe('10 Hybrid bags × ₹50/bag');
      expect(formatOutwardRentFormula('Monthly', 'Hybrid', 20, 0, 15, 15, 2))
        .toBe('20 Hybrid bags × ₹15/bag');
    });

    it('validates successfully when isHybrid is true', () => {
      const res = validateDeliveryForm({
        ...baseInput,
        isHybrid: true,
      });
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual({});
    });
  });
});
