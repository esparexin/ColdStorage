import mongoose, { Schema, type Document, type Model } from 'mongoose';
import { hybridRenewalsSchema, type BagType, type Grn, type GrnStatus, type LoanStatus, type RentType } from '@cold-storage/contracts';

export interface GrnDoc extends Document {
  id: string;
  facilityId: string;
  grnNumber: string;
  inwardReceiptNumber: string;
  date: Date;
  customerId: string;
  customerName: string;
  commodityId: string;
  commodityName: string;
  /** Free-text physical chamber label; capped at 20 characters. */
  chamber: string;
  bags: number;
  bagType: BagType;
  /**
   * Fully-populated bag composition. A single-type GRN stores zero on the unused side rather
   * than null, so no reader has to branch on bagType to interpret a balance, and `bags` is
   * always exactly smallBags + bigBags.
   */
  smallBags: number;
  bigBags: number;
  /** Explicit flag: false = total-only S/B placeholder, not a verified all-small lot. */
  isCompositionVerified?: boolean;
  /** Sorting gate: true when lot confirmation and rent billing have succeeded. */
  isSorted?: boolean;
  sortedAt?: Date | null;
  /** Per-bag weight (kg per individual bag). S uses smallBagWeight, B uses bigBagWeight, S+B uses both. */
  smallBagWeight: number | null;
  bigBagWeight: number | null;
  totalBagsWeight: number | null;
  rentType: RentType;
  rentMonths: number | null;
  rentAmount: number;
  bagPrice: number | null;
  smallBagPrice: number | null;
  bigBagPrice: number | null;
  /** Inward hamali snapshot: written once at GRN creation, never updated after. Preferred read source in hamali-resolution. */
  hamaliRate?: number | null;
  hamaliAmount?: number | null;
  hybridRenewals?: Grn['hybridRenewals'];
  completedRentThrough?: Grn['completedRentThrough'];
  /** Latest repacking movement ID anchoring active bag lifecycle; null at initial intake. */
  activeMovementId?: string | null;
  /** Applicable Hamali rate (₹/bag) for the active repacked bags lifecycle. */
  activeHamaliRate?: number | null;
  gpNumber: string | null;
  storageMark: string | null;
  partyMark: string | null;
  marks: string | null;
  vehicleNumber: string | null;
  remarks: string | null;
  status: GrnStatus;
  bondNumber: string | null;
  isBondForLoan: boolean;
  loanStatus: LoanStatus;
  loanBankName: string | null;
  loanReferenceNumber: string | null;
  loanRemarks: string | null;
  loanTakenAt: Date | null;
  loanClearedAt: Date | null;
  loanSettlementAmount: number | null;
  loanSettlementMode: string | null;
  loanSettlementUtr: string | null;
  loanSettlementBankName: string | null;
  loanSettlementAccountNumber: string | null;
  loanSettlementIfsc: string | null;
  loanSettlementReceiverName: string | null;
  loanSettlementReceiverAadhaar: string | null;
  /** Surviving target of a merge; null unless this GRN was merged. Lifecycle status stays CLOSED. */
  mergedIntoGrnId: string | null;
  mergedIntoGrnNumber: string | null;
  mergedAt: Date | null;
  groupId: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const grnSchema = new Schema<GrnDoc>(
  {
    id: { type: String, required: true, unique: true },
    facilityId: { type: String, required: true },
    grnNumber: { type: String, required: true, index: true },
    inwardReceiptNumber: { type: String, required: true, index: true },
    date: { type: Date, required: true, index: true },
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    commodityId: { type: String, required: true, index: true },
    commodityName: { type: String, required: true, trim: true },
    chamber: { type: String, required: true, trim: true, maxlength: 20, index: true },
    bags: { type: Number, required: true, min: 1 },
    bagType: { type: String, required: true, enum: ['S', 'B', 'S+B', 'S/B', 'Hybrid'], default: 'S/B' },
    smallBagWeight: { type: Number, default: null },
    bigBagWeight: { type: Number, default: null },
    totalBagsWeight: { type: Number, default: null },
    rentType: { type: String, required: true, enum: ['Monthly', 'Seasonal', 'Seasonal_3M'] },
    /** Seasonal is always the fixed 10-month period; Monthly carries the operator's count. */
    rentMonths: { type: Number, default: null },
    rentAmount: { type: Number, default: null, min: 0 },
    bagPrice: { type: Number, min: 0, default: null },
    smallBagPrice: { type: Number, min: 0, default: null },
    bigBagPrice: { type: Number, min: 0, default: null },
    // Inward hamali snapshot columns: written once at creation
    // (create-grn.handler), never updated afterwards. Read as the preferred
    // source by hamali-resolution; live commodity config is the fallback.
    hamaliRate: { type: Number, min: 0 },
    hamaliAmount: { type: Number, min: 0 },
    hybridRenewals: {
      type: [new Schema({
        start: String, rate: Number, hamaliRate: Number,
        confirmedBy: String, confirmedAt: Date,
      }, { _id: false, strict: 'throw' })],
      default: undefined,
      validate: (value: unknown) => hybridRenewalsSchema.safeParse(value).success,
    },
    completedRentThrough: { type: Date, default: undefined },
    activeMovementId: { type: String, default: null },
    activeHamaliRate: { type: Number, min: 0, default: null },
    smallBags: { type: Number, required: true, min: 0 },
    bigBags: { type: Number, required: true, min: 0 },
    isCompositionVerified: { type: Boolean, default: null },
    isSorted: { type: Boolean, default: false },
    sortedAt: { type: Date, default: null },
    gpNumber: { type: String, trim: true, default: null },
    storageMark: { type: String, trim: true, maxlength: 20, default: null },
    partyMark: { type: String, trim: true, maxlength: 20, default: null },
    marks: { type: String, trim: true, default: null },
    vehicleNumber: { type: String, trim: true, uppercase: true, default: null },
    remarks: { type: String, trim: true, default: null },
    status: { type: String, required: true, enum: ['OPEN', 'CLOSED'], default: 'OPEN' },
    bondNumber: { type: String, trim: true, default: null },
    isBondForLoan: { type: Boolean, default: false },
    loanStatus: {
      type: String,
      required: true,
      enum: ['NONE', 'NOT_TAKEN', 'TAKEN', 'CLEARED'],
      default: 'NONE',
      index: true,
    },
    loanBankName: { type: String, trim: true, default: null },
    loanReferenceNumber: { type: String, trim: true, default: null },
    loanRemarks: { type: String, trim: true, default: null },
    loanTakenAt: { type: Date, default: null },
    loanClearedAt: { type: Date, default: null },
    loanSettlementAmount: { type: Number, min: 0, default: null },
    loanSettlementMode: {
      type: String,
      enum: ['Cash', 'UPI', 'Bank Transfer', null],
      default: null,
    },
    loanSettlementUtr: { type: String, trim: true, default: null },
    loanSettlementBankName: { type: String, trim: true, default: null },
    loanSettlementAccountNumber: { type: String, trim: true, default: null },
    loanSettlementIfsc: { type: String, trim: true, default: null },
    loanSettlementReceiverName: { type: String, trim: true, default: null },
    loanSettlementReceiverAadhaar: { type: String, trim: true, default: null },
    mergedIntoGrnId: { type: String, default: null },
    mergedIntoGrnNumber: { type: String, trim: true, default: null },
    mergedAt: { type: Date, default: null },
    groupId: { type: String, default: null },
    createdBy: { type: String, required: true },
  },
  {
    timestamps: true,
  },
);

grnSchema.index({ facilityId: 1, grnNumber: 1 }, { unique: true });
grnSchema.index({ facilityId: 1, inwardReceiptNumber: 1 }, { unique: true });
// Bond numbers are unique per facility, but only for GRNs that actually carry
// one. A partial index is required so non-bond GRNs (bondNumber null) are
// excluded from the constraint.
//
// `sparse` and `partialFilterExpression` must NOT be combined: MongoDB
// rejects the pair ("You cannot specify both the 'partialFilterExpression'
// option and the 'sparse' option"), so the previous declaration here was
// silently never created and per-facility duplicate bond numbers were possible.
// Verified against production: facilityId_1_bondNumber_1 was absent.
grnSchema.index(
  { facilityId: 1, bondNumber: 1 },
  { unique: true, partialFilterExpression: { bondNumber: { $type: 'string' } } },
);
grnSchema.index({ facilityId: 1, date: -1, createdAt: -1, id: -1 });
grnSchema.index({ facilityId: 1, status: 1, date: -1, createdAt: -1, id: -1 });
grnSchema.index({ facilityId: 1, isBondForLoan: 1, date: -1, createdAt: -1, id: -1 });
grnSchema.index({ facilityId: 1, mergedIntoGrnId: 1 });
grnSchema.index({ facilityId: 1, mergedIntoGrnNumber: 1 });
grnSchema.index({ customerId: 1, facilityId: 1 });
grnSchema.index({ facilityId: 1, loanStatus: 1 });
grnSchema.index({ facilityId: 1, groupId: 1 });

// `bags` is authoritative; when composition is verified, smallBags + bigBags must match.
// Unverified lots (isCompositionVerified: false) and Hybrid lots store 0,0 placeholder.
grnSchema.pre('validate', function assertCompositionMatchesTotal(next) {
  const doc = this as GrnDoc;
  if (doc.isCompositionVerified === false && doc.smallBags === 0 && doc.bigBags === 0) {
    return next();
  }
  if (doc.bagType === 'Hybrid' && doc.smallBags === 0 && doc.bigBags === 0) {
    return next();
  }
  if (doc.smallBags + doc.bigBags !== doc.bags) {
    next(
      new Error(
        `GRN composition (${doc.smallBags} small + ${doc.bigBags} big) must sum to the declared total of ${doc.bags} bags`,
      ),
    );
    return;
  }
  next();
});

export const GrnModel: Model<GrnDoc> =
  (mongoose.models.Grn as Model<GrnDoc>) || mongoose.model<GrnDoc>('Grn', grnSchema);
