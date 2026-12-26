import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  type CreateDeliveryInput,
  type DeliveryChallan,
  type DeliverySummary,
  toExcludedPeriodKeys, toKolkataDateParts,
} from '@cold-storage/contracts';
import { ConcurrencyConflictError } from '../../inventory/inventory.service.js';
import { counterService } from '../../common/counter.service.js';
import type { DeliveryChallanDoc } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { assertRentAllowedForOutward } from '../../common/rent-gate.service.js';
import { rentExtensionRepository } from '../../rent/rent-extension.repository.js';
import { isTransientError, toChallanEntity } from '../delivery.mappers.js';
import { getDeliverySummary } from '../queries/delivery.queries.js';
import { loadOutwardRates, resolveFirstSeasonOutwardShare } from './delivery-hamali.helper.js';
import { validateDeliveryDate } from './delivery-validation.helper.js';
import { resolveDeliveryPlan } from './delivery-plan.helper.js';
import { resolveDeliveryConflict, checkPreTransactionReplay, resolveIdempotentDeliveryTx } from './delivery-idempotency.helper.js';
import { resolveDeliveryGpNumber } from './delivery-gp.helper.js';
import { logDeliveryIssuedAudit, persistOutwardChallanAndLedger } from './delivery-persistence.helper.js';

export async function createDeliveryWithRetry(
  facilityId: string,
  input: CreateDeliveryInput,
  userId: string,
): Promise<{ delivery: DeliveryChallan; summary: DeliverySummary }> {
  const maxRetries = 3;
  let attempt = 0;

  while (attempt < maxRetries) {
    attempt++;
    try {
      return await executeDeliveryTransaction(facilityId, input, userId);
    } catch (err: unknown) {
      const conflict = await resolveDeliveryConflict(facilityId, input as never, err);
      if (conflict) return conflict;
      if (isTransientError(err) && attempt < maxRetries) {
        const delayMs = 50 * Math.pow(2, attempt) + Math.floor(Math.random() * 25);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      if (isTransientError(err)) {
        throw new ConcurrencyConflictError();
      }

      throw err;
    }
  }

  throw new ConcurrencyConflictError();
}

async function executeDeliveryTransaction(
  facilityId: string,
  input: CreateDeliveryInput,
  userId: string,
): Promise<{ delivery: DeliveryChallan; summary: DeliverySummary }> {
  const idemKey = (input as Record<string, unknown>).idempotencyKey as string | null | undefined;
  const earlyReplay = await checkPreTransactionReplay(facilityId, input as never);
  if (earlyReplay) return earlyReplay;
  const session = await mongoose.startSession();
  let createdChallanDoc: DeliveryChallanDoc;
  let txReplay: { delivery: DeliveryChallan; summary: DeliverySummary } | null = null;

  try {
    await session.withTransaction(async () => {
      if (typeof idemKey === 'string' && idemKey.length > 0) {
        txReplay = await resolveIdempotentDeliveryTx(facilityId, idemKey, input as never, session);
        if (txReplay) return;
      }
      const grn = await GrnModel.findOneAndUpdate(
        { id: input.grnId, facilityId },
        { $set: { updatedAt: new Date() } },
        { session, new: true },
      ).lean().exec();

      if (!grn) {
        throw new Error(`GRN '${input.grnId}' not found in facility '${facilityId}'`);
      }
      if (grn.status === 'CLOSED') {
        throw new Error(`Cannot create delivery: GRN '${grn.grnNumber}' is CLOSED`);
      }
      if (grn.loanStatus === 'TAKEN') {
        const bondRef = grn.bondNumber ? `Bond ${grn.bondNumber} (GRN: ${grn.grnNumber})` : `GRN ${grn.grnNumber}`;
        throw new Error(`Outward blocked — Active loan hold against ${bondRef}`);
      }

      const deliveryDate = validateDeliveryDate(input.date, grn.date);
      const cutoff = toKolkataDateParts(grn.completedRentThrough);
      if (cutoff && (toKolkataDateParts(deliveryDate)?.ymd ?? '') < cutoff.ymd) {
        throw new Error('Delivery date cannot precede the last rent settlement');
      }
      const billedPeriods = toExcludedPeriodKeys(await rentExtensionRepository.findExtensionsByGrn(facilityId, grn.id, session));
      const { intake, configuredHamali } = await loadOutwardRates(grn, deliveryDate, session);
      grn.hamaliRate ??= intake;
      const plan = await resolveDeliveryPlan({
        facilityId, grn, input, deliveryDate, session, billedPeriods,
      });
      const {
        isHybrid, finalSmall, finalBig, withdrawnTotal, expectedRentCharge,
        available, hasUnclassifiedGenesis, hamaliIncludedInExpectedRent, hamaliAlreadySettled,
      } = plan;

      const { share: hamaliShare, outwardSnapshot } = await resolveFirstSeasonOutwardShare({
        facilityId, grn, configuredHamali, withdrawnTotal, expectedRentCharge, hamaliIncludedInExpectedRent, hamaliAlreadySettled, session,
      });
      const deliveryRentCharge = Number((expectedRentCharge + hamaliShare).toFixed(2));
      if (input.rentCharge != null && Math.abs(input.rentCharge - deliveryRentCharge) > 0.01) {
        throw new Error(`rentCharge mismatch: expected ₹${deliveryRentCharge.toLocaleString('en-IN')}, received ₹${input.rentCharge.toLocaleString('en-IN')}`);
      }
      // The full obligation input (W2): the gate cannot resolve a correct
      // balance from rentAmount alone, because rent for many GRNs is carried
      // on the outward challans rather than stored.
      const rentBalance = await assertRentAllowedForOutward(facilityId, { ...grn, rentAmount: grn.rentAmount ?? 0 }, session);

      const challanNumber = await counterService.generateDeliveryChallanNumber(facilityId, deliveryDate, session);
      const deliveryId = `del-${randomUUID()}`;
      const gpNumber = await resolveDeliveryGpNumber(facilityId, input.gpNumber, deliveryDate, session);

      createdChallanDoc = await persistOutwardChallanAndLedger({
        facilityId, grn, input, deliveryDate, challanNumber, deliveryId, gpNumber,
        deliveryRentCharge, outwardSnapshot, isHybrid, finalSmall, finalBig, withdrawnTotal,
        available, hasUnclassifiedGenesis, rentBalanceTotalPaid: rentBalance.totalPaid,
        idemKey, userId, session,
      });
    });
  } finally {
    await session.endSession();
  }

  if (txReplay) return txReplay;
  const delivery = toChallanEntity(createdChallanDoc!);
  const summary = await getDeliverySummary(facilityId, input.grnId);
  await logDeliveryIssuedAudit(facilityId, delivery, userId);

  return { delivery, summary };
}
