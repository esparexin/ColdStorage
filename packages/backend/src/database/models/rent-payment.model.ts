import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { PaymentMode } from '@cold-storage/contracts';

export interface RentPaymentDoc extends Document {
  id: string;
  facilityId: string;
  grnId: string;
  grnNumber: string;
  customerId?: string | null;
  customerName?: string | null;
  deliveryId?: string | null;
  challanNumber?: string | null;
  gpNumber?: string | null;
  receiptNumber: string;
  requestHash?: string;
  amountPaid: number;
  paymentMode: PaymentMode;
  paymentDate: Date;
  notes: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const rentPaymentSchema = new Schema<RentPaymentDoc>(
  {
    id: { type: String, required: true, unique: true, index: true },
    facilityId: { type: String, required: true },
    grnId: { type: String, required: true, index: true },
    grnNumber: { type: String, required: true, index: true },
    customerId: { type: String, default: null, index: true },
    customerName: { type: String, trim: true, default: null },
    deliveryId: { type: String, default: null, index: true },
    challanNumber: { type: String, default: null, index: true },
    gpNumber: { type: String, default: null, index: true },
    requestHash: { type: String },
    receiptNumber: { type: String, required: true, index: true },
    amountPaid: { type: Number, required: true, min: 0 },
    paymentMode: { type: String, required: true, enum: ['Cash', 'UPI'], index: true },
    paymentDate: { type: Date, required: true, index: true },
    notes: { type: String, default: null },
    createdBy: { type: String, required: true, index: true },
  },
  {
    timestamps: true,
  },
);

// Compound indexes for fast ledger aggregation and deterministic sorting
rentPaymentSchema.index({ facilityId: 1, grnId: 1, paymentDate: -1, _id: -1 });
rentPaymentSchema.index({ facilityId: 1, deliveryId: 1 });
rentPaymentSchema.index({ facilityId: 1, receiptNumber: 1 }, { unique: true });
rentPaymentSchema.index({ facilityId: 1, paymentDate: -1, _id: -1 });

// Immutability enforcement (P12 Architecture Lock — identical to P10 AuditLogModel)
function throwImmutabilityError(operation: string): never {
  throw new Error(
    `RENT_PAYMENT_IMMUTABLE: ${operation} operation is strictly prohibited on confirmed RentPayment`,
  );
}

rentPaymentSchema.pre('updateOne', function () {
  throwImmutabilityError('updateOne');
});
rentPaymentSchema.pre('updateMany', function () {
  throwImmutabilityError('updateMany');
});
rentPaymentSchema.pre('findOneAndUpdate', function () {
  throwImmutabilityError('findOneAndUpdate');
});
rentPaymentSchema.pre('replaceOne', function () {
  throwImmutabilityError('replaceOne');
});
rentPaymentSchema.pre('deleteOne', function () {
  throwImmutabilityError('deleteOne');
});
rentPaymentSchema.pre('deleteMany', function () {
  throwImmutabilityError('deleteMany');
});
rentPaymentSchema.pre('findOneAndDelete', function () {
  throwImmutabilityError('findOneAndDelete');
});

rentPaymentSchema.pre('save', function (next) {
  if (!this.isNew) {
    next(
      new Error(
        'RENT_PAYMENT_IMMUTABLE: Modification of existing RentPayment document is prohibited',
      ),
    );
    return;
  }
  next();
});

export const RentPaymentModel: Model<RentPaymentDoc> =
  (mongoose.models.RentPayment as Model<RentPaymentDoc>) ||
  mongoose.model<RentPaymentDoc>('RentPayment', rentPaymentSchema);
