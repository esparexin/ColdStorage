import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { buildDeliverySubmitInputs, deriveCreateDeliveryFormState } from '../../../deliveries/hooks/deliveryFormDerived.helper';
import { buildDeliveryPayload } from '../../../deliveries/hooks/deliveryPayload.helper';
import { calculateMergeSourceRentSummary } from '../mergeRentAssessment.helper';
import { buildMergeExecutionPayload, formatSourceConfirmations } from '../mergeExecutionPayload.helper';
import { computeTransferRentAssessment } from '../transferRentAssessment.helper';
import { buildTransferExecutionArgs, buildTransferPayload } from '../transferPayload.helper';

const grnHybrid: Grn = {
  id: 'grn-hyb-1', facilityId: 'fac-1', grnNumber: '4001', date: new Date('2024-03-01'),
  customerId: 'cust-1', customerName: 'Balaji', commodityId: 'cmd-1', commodityName: 'Mirchi',
  chamber: 'CH-1', bagType: 'Hybrid', rentType: 'Seasonal', bags: 10, closingBags: 10,
  smallBags: 10, bigBags: 0, bagPrice: 110, hamaliRate: 25, status: 'OPEN',
  createdAt: new Date(), updatedAt: new Date(),
} as Grn;

describe('Phase 5: Outward, Merge & Transfer yearly Hybrid rate wiring', () => {
  it('computes Outward rent with yearlyHybridRates & forwards optional payload without nulls', () => {
    const derived = deriveCreateDeliveryFormState({
      selectedGrn: grnHybrid, grnSummary: { grnId: grnHybrid.id, closingBags: 10, availableSmallBags: 10, availableBigBags: 0 } as never,
      createDate: '2026-12-30', bagCategory: 'Hybrid', manualBagPrice: 110, seasonalBagPrice: 110, monthlyBagPrice: 110,
      yearlyHybridRates: { '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } },
      withdrawal: { quantity: 10, smallBags: '', bigBags: '', availableSmall: 10, availableBig: 0 },
      createVehicleNumber: 'AP09CD1234', createGpNumber: 'GP-1', createDriverName: 'Raju',
      submitting: false, hamaliRate: 25, seasonalCommodityRates: null, monthlyCommodityRates: null, excludePeriodKeys: [],
    });
    expect(derived.outwardRent).toBe(5800);
    const submitInputs = buildDeliverySubmitInputs({
      createGrnId: grnHybrid.id, createDate: '2026-12-30', bagCategory: 'Hybrid', derived,
      manualBagPrice: 110, seasonalBagPrice: 110, monthlyBagPrice: 110,
      yearlyHybridRates: { '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } },
      createVehicleNumber: 'AP09CD1234', createDriverName: 'Raju', createWeight: '', createGpNumber: 'GP-1', createRemarks: '', idempotencyKey: 'k1',
    });
    const payload = buildDeliveryPayload(submitInputs);
    expect(payload.yearlyHybridRates).toEqual({ '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } });
  });

  it('forwards yearlyHybridRates in Merge source/target summaries and payloads with 0 Hamali', () => {
    const calc = calculateMergeSourceRentSummary({
      source: grnHybrid, movementDate: '2026-12-30', commodityHamaliRate: 25,
      confirmation: {
        category: 'Hybrid', quantity: 10, bagPrice: 110, seasonalBagPrice: 110, monthlyBagPrice: 110,
        yearlyHybridRates: { '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } },
      },
    });
    expect(calc.hamaliAmount).toBe(0);
    expect(calc.totalRent).toBe(4500);
    const formatted = formatSourceConfirmations({
      [grnHybrid.id]: {
        category: 'Hybrid', quantity: 10, bagPrice: 110, seasonalBagPrice: 110, monthlyBagPrice: 110,
        yearlyHybridRates: { '2025': { seasonalRate: 130 } },
      },
    });
    expect(formatted[grnHybrid.id].yearlyHybridRates).toEqual({ '2025': { seasonalRate: 130 } });
    const mPayload = buildMergeExecutionPayload({
      repackMode: false, repackBagType: 'Hybrid', repackSmall: '', repackBig: '', repackQuantity: '',
      repackBagPrice: '', repackSeasonalBagPrice: '', repackMonthlyBagPrice: '', isRepackFilled: false,
      isRepackRequired: false, movedSmall: 10, movedBig: 0, totalSourceBags: 10,
      primaryConf: { category: 'Hybrid', quantity: 10, bagPrice: 110, seasonalBagPrice: 110, monthlyBagPrice: 110 },
    });
    expect(mPayload.resolvedCategory).toBe('Hybrid');
  });

  it('computes Transfer prior storage assessment and builds transfer payload with yearlyHybridRates', () => {
    const assessment = computeTransferRentAssessment({
      currentGrn: grnHybrid, remainingBags: 10, movementDate: '2026-12-30',
      sourceBagCategory: 'Hybrid', sourceQuantity: 10, sourceBagPrice: 110,
      sourceSeasonalBagPrice: 110, sourceMonthlyBagPrice: 110,
      yearlyHybridRates: { '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } },
      confirmedSmallBags: '', confirmedBigBags: '', hamaliRate: 25,
    });
    expect(assessment.totalObligation).toBe(4500);
    const args = buildTransferExecutionArgs({
      isHybrid: true, sourceBagCategory: 'Hybrid', remainingBags: 10, sourceBagPrice: 110,
      sourceSeasonalBagPrice: 110, sourceMonthlyBagPrice: 110, yearlyHybridRates: { '2025': { seasonalRate: 130 } },
      destinationChamber: 'CH-1', resultingBagType: 'Hybrid', partyMark: '',
    });
    const tPayload = buildTransferPayload(grnHybrid.id, 'cust-2', 'Sale', undefined, '2026-12-30', 'AGREED_PENDING', undefined, args.conf, args.repack);
    expect(tPayload.yearlyHybridRates).toEqual({ '2025': { seasonalRate: 130 } });
  });
});
