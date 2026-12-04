import { describe, expect, it } from 'vitest';
import { resolveInclusiveNetStorageRent } from '../hamali.js';
import { resolveMovementBillingClassification } from '../movement-billing.js';

describe('resolveMovementBillingClassification SSOT', () => {
  it('classifies unverified S/B lot with zero payments as Type 1 & BILL_NOT_GENERATED', () => {
    const res = resolveMovementBillingClassification({
      isCompositionVerified: false,
      bagType: 'S/B',
      hamaliSnapshotAmount: null,
      computedHamaliAmount: 250,
      totalBillAmount: 1500,
      totalPaid: 0,
    });
    expect(res.lotClassification).toBe('TYPE_1_UNVERIFIED');
    expect(res.rentState).toBe('BILL_NOT_GENERATED');
  });

  it('classifies verified Hybrid lot with paid bill as Type 2 & GENERATED_PAID', () => {
    const res = resolveMovementBillingClassification({
      isCompositionVerified: false,
      bagType: 'Hybrid',
      hamaliSnapshotAmount: 250,
      computedHamaliAmount: 250,
      totalBillAmount: 1500,
      totalPaid: 1500,
    });
    expect(res.lotClassification).toBe('TYPE_2_VERIFIED');
    expect(res.rentState).toBe('GENERATED_PAID');
  });

  it('classifies locked unpaid lot as Type 2 & GENERATED_UNPAID', () => {
    const res = resolveMovementBillingClassification({
      isCompositionVerified: true,
      bagType: 'S/B',
      hamaliSnapshotAmount: 300,
      computedHamaliAmount: 300,
      totalBillAmount: 1200,
      totalPaid: 400,
      isTargetRole: true,
    });
    expect(res.lotClassification).toBe('TYPE_2_VERIFIED');
    expect(res.rentState).toBe('GENERATED_UNPAID');
    expect(res.rentBadgeLabel).toBe('Pending Settlement');
  });

  it('classifies live preserved target with zero dues as ACTIVE_PRESERVED', () => {
    const res = resolveMovementBillingClassification({
      isCompositionVerified: true,
      bagType: 'S/B',
      hamaliSnapshotAmount: 0,
      computedHamaliAmount: 0,
      totalBillAmount: 0,
      totalPaid: 0,
      isLivePreserved: true,
      isTargetRole: true,
    });
    expect(res.rentState).toBe('ACTIVE_PRESERVED');
    expect(res.rentBadgeLabel).toBe('Preserved (₹0 Due)');
  });

  it('resolveInclusiveNetStorageRent deducts pre-multiplied hamali share only when included', () => {
    expect(resolveInclusiveNetStorageRent(880, 40, true)).toBe(840);
    expect(resolveInclusiveNetStorageRent(880, 40, false)).toBe(880);
    expect(resolveInclusiveNetStorageRent(30, 50, true)).toBe(0);
    expect(resolveInclusiveNetStorageRent(0, 40, true)).toBe(0);
  });
});
