import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type {
  ChallanBillScope,
  DeliveryStatus,
  ConfirmedDispatchAllocation,
  PeriodRatesByKey,
  RepackBillingDecision,
  UnclassifiedDispatchAllocation,
  YearlyHybridRates,
} from '@cold-storage/contracts';

export interface DeliveryChallanDoc extends Document {
  id: string;
  facilityId: string;
  challanNumber: string;
  date: Date;
  grnId: string;
  grnNumber: string;
  customerId: string;
  customerName: string;
  commodityId: string;
  commodityName: string;
  /** Free-text chamber label copied from the owning GRN. */
  chamber: string;
  /** Informational bag type label ('S', 'B', 'S+B', or 'S/B') from the source GRN. */
  bagType?: string | null;
  /** Outward bag category ('Small & Big', 'Hybrid', etc.). */
  bagCategory?: string | null;
  /** Manual per-bag price for Hybrid outward movements. */
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  yearlyHybridRates?: YearlyHybridRates;
  periodRatesByKey?: PeriodRatesByKey;
  /** Bag composition dispatched. The total is their sum and is never stored. */
  smallBags: number;
  bigBags: number;
  marks: string | null;
  gpNumber: string | null;
  vehicleNumber: string | null;
  driverName: string | null;
  weight: number | null;
  remarks: string | null;
  rentCharge?: number;
  /** @deprecated Legacy columns: never written by create-delivery, never returned. Do not use. */
  hamaliRate?: number | null;
  /** @deprecated Legacy columns: never written by create-delivery, never returned. Do not use. */
  hamaliCharge?: number;
  status: DeliveryStatus;
  issuedBy: string;
  /** Stable client retry key: same key + same payload returns original; different payload rejected. */
  idempotencyKey?: string | null;
  unclassifiedDispatch?: UnclassifiedDispatchAllocation | null;
  confirmedDispatch?: ConfirmedDispatchAllocation | null;
  movementId?: string | null;
  billScope?: ChallanBillScope | null;
  hamaliGenerationMode?: RepackBillingDecision | null;
  billedSmallRate?: number | null;
  billedBigRate?: number | null;
  billedHamaliRate?: number | null;
  billedHamaliBags?: number | null;
  billedNetRentAmount?: number | null;
  billedHamaliAmount?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const deliveryChallanSchema = new Schema<DeliveryChallanDoc>(
  {
    id: { type: String, required: true, unique: true, index: true },
    facilityId: { type: String, required: true },
    challanNumber: { type: String, required: true, index: true },
    date: { type: Date, required: true, index: true },
    grnId: { type: String, required: true, index: true },
    grnNumber: { type: String, required: true, trim: true },
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    commodityId: { type: String, required: true, index: true },
    commodityName: { type: String, required: true, trim: true },
    chamber: { type: String, required: true, trim: true, maxlength: 20 },
    bagType: { type: String, trim: true, default: null },
    bagCategory: { type: String, trim: true, default: null },
    bagPrice: { type: Number, min: 0, default: null },
    seasonalBagPrice: { type: Number, min: 0, default: null },
    monthlyBagPrice: { type: Number, min: 0, default: null },
    yearlyHybridRates: { type: Schema.Types.Mixed },
    periodRatesByKey: { type: Schema.Types.Mixed },
    smallBags: { type: Number, required: true, min: 0 },
    bigBags: { type: Number, required: true, min: 0 },
    marks: { type: String, trim: true, default: null },
    gpNumber: { type: String, trim: true, default: null },
    vehicleNumber: { type: String, trim: true, uppercase: true, default: null },
    driverName: { type: String, trim: true, default: null },
    weight: { type: Number, default: null },
    remarks: { type: String, trim: true, default: null },
    rentCharge: { type: Number, default: 0, min: 0 },
    // @deprecated Legacy hamali columns: never written, never returned. No
    // defaults so new challans carry no hamali values; old values stay readable.
    hamaliRate: { type: Number, min: 0 },
    hamaliCharge: { type: Number, min: 0 },
    status: { type: String, required: true, enum: ['ISSUED', 'REVERSED'], default: 'ISSUED' },
    issuedBy: { type: String, required: true },
    idempotencyKey: { type: String, trim: true, default: null },
    unclassifiedDispatch: { type: Schema.Types.Mixed, default: null },
    confirmedDispatch: { type: Schema.Types.Mixed, default: null },
    movementId: { type: String, default: null, index: true },
    billScope: { type: String, enum: ['PRIOR_STOCK', 'REPACK_NEW_BAGS', 'OUTWARD', 'MOVEMENT_SETTLEMENT'], default: null },
    hamaliGenerationMode: { type: String, enum: ['GENERATE', 'DEFER'], default: null },
    billedSmallRate: { type: Number, min: 0, default: null },
    billedBigRate: { type: Number, min: 0, default: null },
    billedHamaliRate: { type: Number, min: 0, default: null },
    billedHamaliBags: { type: Number, min: 0, default: null },
    billedNetRentAmount: { type: Number, min: 0, default: null },
    billedHamaliAmount: { type: Number, min: 0, default: null },
  },
  {
    timestamps: true,
  },
);

// A challan that dispatched nothing is not a movement record. Guarded here so no caller can
// write one, which would otherwise net to zero in every balance and hide a lost delivery.
deliveryChallanSchema.pre('validate', function assertChallanIsNotEmpty(next) {
  const doc = this as DeliveryChallanDoc;
  if (doc.smallBags + doc.bigBags <= 0) {
    next(new Error('DeliveryChallan must dispatch at least one bag'));
    return;
  }
  next();
});

deliveryChallanSchema.index({ facilityId: 1, challanNumber: 1 }, { unique: true });
deliveryChallanSchema.index(
  { facilityId: 1, gpNumber: 1 },
  { unique: true, partialFilterExpression: { gpNumber: { $type: 'string' } } },
);
deliveryChallanSchema.index(
  { facilityId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
deliveryChallanSchema.index({ facilityId: 1, grnId: 1, status: 1, date: 1, createdAt: 1 });
deliveryChallanSchema.index({ facilityId: 1, status: 1, date: 1, createdAt: 1 });
deliveryChallanSchema.index({ facilityId: 1, billScope: 1, date: -1, createdAt: -1 });
deliveryChallanSchema.index({ facilityId: 1, date: -1 });
deliveryChallanSchema.index({ customerId: 1, facilityId: 1 });

export const DeliveryChallanModel: Model<DeliveryChallanDoc> =
  (mongoose.models.DeliveryChallan as Model<DeliveryChallanDoc>) ||
  mongoose.model<DeliveryChallanDoc>('DeliveryChallan', deliveryChallanSchema);
