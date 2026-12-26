import { toOperationalBagType, type RepackConfirmation } from '@cold-storage/contracts';
import type { GrnDoc } from '../../../database/models/grn.model.js';
import { resolveCentralizedHybridRates } from '../movement-historical-rent.helper.js';

export async function applyRepackConfirmation(
  grn: GrnDoc,
  ledgerTotal: number,
  input: RepackConfirmation,
): Promise<void> {
  const isVerified = grn.isCompositionVerified === true;
  const previousBagType = grn.bagType;
  const expectedBagType = toOperationalBagType(previousBagType);
  if (isVerified && input.confirmedBagType !== expectedBagType) {
    throw new Error(
      `CONFIRMATION_MISMATCH: Confirmed bag type (${input.confirmedBagType}) does not match existing bag type (${grn.bagType})`,
    );
  }

  const now = new Date();
  if (
    input.confirmedBagType === 'S/B' &&
    (input.confirmedSmallBags != null || input.confirmedBigBags != null)
  ) {
    const small = input.confirmedSmallBags ?? 0;
    const big = input.confirmedBigBags ?? 0;
    if (small < 0 || big < 0 || !Number.isInteger(small) || !Number.isInteger(big)) {
      throw new Error('Confirmed small and big bags must be non-negative whole numbers');
    }
    if (small + big !== ledgerTotal) {
      throw new Error(
        `CONFIRMATION_MISMATCH: Sum of small (${small}) and big (${big}) bags does not match existing stock (${ledgerTotal})`,
      );
    }
    grn.bagType = 'S/B';
    grn.smallBags = small;
    grn.bigBags = big;
    grn.isCompositionVerified = true;
  } else if (input.confirmedBagType === 'Hybrid') {
    const { seasonalRate, monthlyRate, flatRate } = await resolveCentralizedHybridRates({
      commodityId: grn.commodityId,
      grn: {
        bagType: previousBagType, rentType: grn.rentType, date: grn.date,
        bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
      },
      asOfDate: now,
      explicitBagPrice: input.bagPrice,
      explicitSeasonalBagPrice: input.seasonalBagPrice,
      explicitMonthlyBagPrice: input.monthlyBagPrice,
    });
    grn.bagType = 'Hybrid';
    grn.smallBags = 0;
    grn.bigBags = 0;
    grn.isCompositionVerified = true;
    grn.bagPrice = flatRate;
    grn.smallBagPrice = seasonalRate;
    grn.bigBagPrice = monthlyRate;
  }

  if (typeof input.totalBagsWeight === 'number' && input.totalBagsWeight > 0) {
    grn.totalBagsWeight = input.totalBagsWeight;
  }
}
