/**
 * Forensic reconciliation script for seasonal outward rent and payment settlement.
 *
 * Reconciles delivery challans and their linked rent payments to the authoritative
 * single-season Hamali accounting SSOT (where renewal seasons do not deduct Hamali).
 *
 * Defaults to DRY RUN. Pass `--apply` to commit changes to MongoDB.
 */
import mongoose from 'mongoose';
import { calculateOutwardSeasonalBreakdown } from '@cold-storage/contracts';
import { connectToDatabase } from '../database/connection.js';
import { logger } from '../utils/logger.js';

interface ChallanReconciliationPlan {
  challanId: string;
  challanNumber: string;
  grnNumber: string;
  currentRentCharge: number;
  correctRentCharge: number;
  paymentReceiptNumber?: string | null;
  currentAmountPaid?: number | null;
  correctAmountPaid?: number | null;
}

async function main() {
  const isApply = process.argv.includes('--apply');
  logger.info(`Starting Seasonal Hamali Payment Reconciliation [mode: ${isApply ? 'APPLY' : 'DRY RUN'}]...`);

  await connectToDatabase();
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection not established');
  }

  const challans = await db.collection('deliverychallans').find({}).toArray();
  const plans: ChallanReconciliationPlan[] = [];

  for (const c of challans) {
    const grn = await db.collection('grns').findOne({ id: c.grnId });
    if (!grn) continue;

    const commodity = await db.collection('commodities').findOne({ id: grn.commodityId });
    const rates = await db.collection('commodityrates').find({ commodityId: grn.commodityId }).toArray();
    const sRateDoc = rates.find((r) => r.rentType === 'Seasonal');
    const mRateDoc = rates.find((r) => r.rentType === 'Monthly');

    const sRates = {
      small: c.seasonalBagPrice ?? grn.smallBagPrice ?? sRateDoc?.smallRate ?? 0,
      big: grn.bigBagPrice ?? c.seasonalBagPrice ?? sRateDoc?.bigRate ?? 0,
    };
    const mRates = {
      small: c.monthlyBagPrice ?? mRateDoc?.smallRate ?? 0,
      big: c.monthlyBagPrice ?? mRateDoc?.bigRate ?? 0,
    };
    const hamaliRate = grn.hamaliRate ?? commodity?.hamaliRate ?? 0;

    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: new Date(grn.date),
      deliveryDate: new Date(c.date),
      smallBags: c.smallBags ?? 0,
      bigBags: c.bigBags ?? 0,
      seasonalRates: sRates,
      monthlyRates: mRates,
      hamaliRate,
      isRatesInclusiveOfHamali: true,
    });

    const diff = Math.abs((c.rentCharge ?? 0) - breakdown.totalAmount);
    if (diff > 0.01) {
      const payment = await db.collection('rentpayments').findOne({
        $or: [{ challanNumber: c.challanNumber }, { deliveryId: c.id }],
      });

      plans.push({
        challanId: c.id,
        challanNumber: c.challanNumber,
        grnNumber: c.grnNumber,
        currentRentCharge: c.rentCharge ?? 0,
        correctRentCharge: breakdown.totalAmount,
        paymentReceiptNumber: payment?.receiptNumber ?? null,
        currentAmountPaid: payment?.amountPaid ?? null,
        correctAmountPaid: payment && payment.amountPaid > 0 ? breakdown.totalAmount : payment?.amountPaid,
      });
    }
  }

  logger.info(`Identified ${plans.length} delivery challans requiring reconciliation.`);
  for (const p of plans) {
    logger.info(
      `  Challan ${p.challanNumber} (GRN ${p.grnNumber}): rentCharge ${p.currentRentCharge} -> ${p.correctRentCharge}` +
        (p.paymentReceiptNumber ? ` | Payment ${p.paymentReceiptNumber}: amountPaid ${p.currentAmountPaid} -> ${p.correctAmountPaid}` : ''),
    );
  }

  if (!isApply) {
    logger.info('DRY RUN complete. Pass --apply to commit these updates to the database.');
    await mongoose.disconnect();
    return;
  }

  for (const p of plans) {
    await db.collection('deliverychallans').updateOne(
      { id: p.challanId },
      { $set: { rentCharge: p.correctRentCharge, updatedAt: new Date() } },
    );
    if (p.paymentReceiptNumber && p.correctAmountPaid != null && p.correctAmountPaid !== p.currentAmountPaid) {
      await db.collection('rentpayments').updateOne(
        { receiptNumber: p.paymentReceiptNumber },
        { $set: { amountPaid: p.correctAmountPaid, updatedAt: new Date() } },
      );
    }
  }

  logger.info(`Successfully applied reconciliation to ${plans.length} delivery records and their linked payments.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  logger.error('Reconciliation failed', { error: err });
  process.exit(1);
});
