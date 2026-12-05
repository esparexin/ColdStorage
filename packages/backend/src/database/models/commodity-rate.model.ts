import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { CommodityRentType } from '@cold-storage/contracts';

export interface CommodityRateVersionEntry {
  version: number;
  smallRate: number;
  bigRate: number;
  hamaliRate?: number | null;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
}

export interface CommodityRateDoc extends Document {
  id: string;
  commodityId: string;
  rentType: CommodityRentType;
  smallRate: number;
  bigRate: number;
  /**
   * @deprecated Persisted but never consumed: hamali-resolution reads only the
   * Commodity master (isHamaliApplicable + hamaliRate). Retained for historical
   * rows; do not read for calculations and do not add new readers.
   */
  hamaliRate?: number;
  /** Authoritative snapshot of Commodity hamaliRate effective for this rate version. */
  hamaliSnapshot?: number | null;
  isActive: boolean;
  effectiveFrom?: Date;
  rateHistory?: CommodityRateVersionEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const commodityRateVersionSchema = new Schema<CommodityRateVersionEntry>(
  {
    version: { type: Number, required: true, min: 1 },
    smallRate: { type: Number, required: true, min: 0 },
    bigRate: { type: Number, required: true, min: 0 },
    hamaliRate: { type: Number, min: 0, default: null },
    effectiveFrom: { type: Date, required: true },
    effectiveTo: { type: Date, default: null },
  },
  { _id: false },
);

const commodityRateSchema = new Schema<CommodityRateDoc>(
  {
    id: { type: String, required: true, unique: true, index: true },
    commodityId: { type: String, required: true, index: true },
    rentType: { type: String, required: true, enum: ['Monthly', 'Seasonal'], index: true },
    smallRate: { type: Number, required: true, min: 0 },
    bigRate: { type: Number, required: true, min: 0 },
    // @deprecated Never consumed by hamali-resolution; retained for historical rows.
    hamaliRate: { type: Number, min: 0, default: 0 },
    hamaliSnapshot: { type: Number, min: 0, default: null },
    isActive: { type: Boolean, required: true, default: true, index: true },
    effectiveFrom: { type: Date, default: Date.now },
    rateHistory: { type: [commodityRateVersionSchema], default: [] },
  },
  {
    timestamps: true,
  },
);

// One authoritative active rate row per (commodity, rent type): seasonal and
// monthly rates stay distinct even when numerically equal.
commodityRateSchema.index({ commodityId: 1, rentType: 1 }, { unique: true });

export const CommodityRateModel: Model<CommodityRateDoc> =
  (mongoose.models.CommodityRate as Model<CommodityRateDoc>) ||
  mongoose.model<CommodityRateDoc>('CommodityRate', commodityRateSchema);
