import { describe, expect, it } from 'vitest';
import {
  CHALLAN_ID_REGEX_PATTERNS,
  classifyChallanBillKind,
  isMergeBillId,
  isMovementSettlementBillId,
  isOldBagsBillId,
  isOutwardDeliveryBillId,
  isRepackFamilyBillId,
  isRepackLaborBillId,
  isSortingBillId,
  isTransferBillId,
} from '../challan-kind.js';

describe('challan-kind classifier SSOT', () => {
  it('distinguishes del-rpk-old- from del-rpk- and all movement prefixes', () => {
    expect(classifyChallanBillKind('del-123')).toBe('OUTWARD');
    expect(classifyChallanBillKind('del-rpk-123')).toBe('REPACK_LABOR');
    expect(classifyChallanBillKind('del-rpk-old-123')).toBe('REPACK_OLD_BAGS');
    expect(classifyChallanBillKind('del-srt-123')).toBe('SORTING');
    expect(classifyChallanBillKind('del-mrg-123')).toBe('MERGE');
    expect(classifyChallanBillKind('del-trf-123')).toBe('TRANSFER');
    expect(classifyChallanBillKind(null)).toBe('OUTWARD');
    expect(classifyChallanBillKind(undefined)).toBe('OUTWARD');
  });

  it('evaluates semantic predicates accurately', () => {
    expect(isOldBagsBillId('del-rpk-old-1')).toBe(true);
    expect(isRepackLaborBillId('del-rpk-old-1')).toBe(false);
    expect(isRepackFamilyBillId('del-rpk-old-1')).toBe(true);

    expect(isRepackLaborBillId('del-rpk-1')).toBe(true);
    expect(isOldBagsBillId('del-rpk-1')).toBe(false);
    expect(isRepackFamilyBillId('del-rpk-1')).toBe(true);

    expect(isSortingBillId('del-srt-1')).toBe(true);
    expect(isMergeBillId('del-mrg-1')).toBe(true);
    expect(isTransferBillId('del-trf-1')).toBe(true);

    expect(isOutwardDeliveryBillId('del-1')).toBe(true);
    expect(isMovementSettlementBillId('del-1')).toBe(false);
    expect(isMovementSettlementBillId('del-srt-1')).toBe(true);
    expect(isOutwardDeliveryBillId('del-srt-1')).toBe(false);
  });

  it('provides matching MongoDB regex patterns for repack labor vs repack family', () => {
    const laborRegex = new RegExp(CHALLAN_ID_REGEX_PATTERNS.repackLabor);
    const familyRegex = new RegExp(CHALLAN_ID_REGEX_PATTERNS.repackFamily);
    expect(laborRegex.test('del-rpk-abc')).toBe(true);
    expect(laborRegex.test('del-rpk-old-abc')).toBe(false);
    expect(familyRegex.test('del-rpk-abc')).toBe(true);
    expect(familyRegex.test('del-rpk-old-abc')).toBe(true);
  });
});
