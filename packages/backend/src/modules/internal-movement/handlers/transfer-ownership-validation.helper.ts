import {
  chamberTextSchema,
  hasPositiveHybridRate,
  isHybridBagCategory,
  validateHybridQuantityInput,
  validateRepackingInputs,
  type TransferOwnershipInput,
} from '@cold-storage/contracts';

export function validateTransferRepack(
  input: TransferOwnershipInput,
  _ledgerTotal: number,
  _grnNumber: string,
): void {
  if (input.destinationChamber !== undefined && input.destinationChamber !== null) {
    const res = chamberTextSchema.safeParse(input.destinationChamber);
    if (!res.success) {
      throw new Error(res.error.issues[0]?.message ?? 'Chamber is required');
    }
  }
  const err = validateRepackingInputs({
    isRepackSelected: Boolean(input.isRepackSelected),
    bagType: input.resultingBagType,
    smallBags: input.repackedSmallBags,
    bigBags: input.repackedBigBags,
    quantity: input.repackedQuantity,
    bagPrice: input.repackBagPrice,
    seasonalBagPrice: input.repackSeasonalBagPrice,
    monthlyBagPrice: input.repackMonthlyBagPrice,
    destinationChamber: input.destinationChamber,
    requireChamberWhenRepacking: Boolean(input.isRepackSelected),
    requireHybridRates: false,
  });
  if (err) throw new Error(err);

  if (input.isRepackSelected !== true) {
    if (input.resultingBagType === 'Hybrid' && input.repackedQuantity != null) {
      if (!Number.isInteger(input.repackedQuantity) || input.repackedQuantity <= 0) {
        throw new Error('Repacked Hybrid quantity must be a positive whole number');
      }
    } else if (input.repackedSmallBags != null || input.repackedBigBags != null) {
      const s = input.repackedSmallBags ?? 0;
      const b = input.repackedBigBags ?? 0;
      if (!Number.isInteger(s) || !Number.isInteger(b) || s < 0 || b < 0) {
        throw new Error('Repacked bag counts must be whole non-negative numbers');
      }
      if (s + b <= 0) {
        throw new Error('Repacked bag counts must be greater than zero');
      }
    }
  }
  if (input.referenceWeight !== undefined && input.referenceWeight !== null) {
    if (typeof input.referenceWeight !== 'number' || input.referenceWeight <= 0) {
      throw new Error('Reference weight must be a positive number');
    }
  }
}

export function validateTransferBagConfirmation(
  input: TransferOwnershipInput,
  ledgerTotal: number,
  grnNumber: string,
  isVerified: boolean, hasAgreement = false,
): void {
  const category = input.sourceBagType ?? input.sourceBagCategory ?? null;
  const quantity = input.sourceQuantity ?? null;
  const cSmall = input.confirmedSmallBags;
  const cBig = input.confirmedBigBags;

  if (category === 'Small' || category === 'Big' || category === 'S' || category === 'B') {
    throw new Error('Small-only and Big-only confirmation uses the Small & Big split (enter 0 for the unused side)');
  }
  const hasHybrid = category != null && (category === 'Hybrid' || isHybridBagCategory(category));
  const hasSplit = cSmall != null || cBig != null;

  if (hasHybrid) {
    assertQty(quantity, ledgerTotal, grnNumber);
    if (!hasAgreement && !hasPositiveHybridRate({
      bagPrice: input.sourceBagPrice,
      seasonalBagPrice: input.sourceSeasonalBagPrice,
      monthlyBagPrice: input.sourceMonthlyBagPrice,
    })) {
      throw new Error('Confirmed Hybrid lots require a per-bag rate (Each Bag Price, or Seasonal/Monthly rates)');
    }
    return;
  }

  if (!isVerified) {
    if (cSmall == null || cBig == null) {
      throw new Error(
        `Confirmed bag composition is required for transfer of GRN '${grnNumber}' with unverified composition (${ledgerTotal} bags). Confirm Small + Big counts reconciling to the available stock.`,
      );
    }
  }
  if (hasSplit) {
    const s = cSmall ?? 0;
    const b = cBig ?? 0;
    if (!Number.isInteger(s) || !Number.isInteger(b) || s < 0 || b < 0) {
      throw new Error('Confirmed bag counts must be whole non-negative numbers');
    }
    if (s + b !== ledgerTotal) {
      throw new Error(
        `Confirmed transfer counts (${s} small + ${b} big = ${s + b}) must reconcile with available stock of ${ledgerTotal} bags for GRN '${grnNumber}'`,
      );
    }
  }
}

function assertQty(qty: number | null, total: number, grnNumber: string): void {
  const err = validateHybridQuantityInput(qty, total, 'available stock');
  if (err) {
    if (err.includes('must match')) {
      throw new Error(`Confirmed Hybrid quantity (${qty}) must match available stock of ${total} bags for GRN '${grnNumber}'`);
    }
    throw new Error('Confirmed Hybrid quantity must be a positive whole number');
  }
}

