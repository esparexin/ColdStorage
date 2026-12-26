import { resolveEffectiveGrnRentType, type Grn, type GrnAcknowledgement, type RentType } from '@cold-storage/contracts';

export function toGrnEntity(doc: {
  id: string;
  facilityId: string;
  grnNumber: string;
  inwardReceiptNumber: string;
  date: Date;
  customerId: string;
  customerName: string;
  commodityId: string;
  commodityName: string;
  chamber: string;
  bags: number;
  bagType: string;
  smallBagWeight?: number | null;
  bigBagWeight?: number | null;
  totalBagsWeight?: number | null;
  rentType: string;
  rentMonths?: number | null;
  rentAmount: number;
  hybridRenewals?: import('@cold-storage/contracts').HybridRenewal[];
  activeNetRent?: number | null;
  completedRentThrough?: Date | null;
  bagPrice?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  hamaliRate?: number | null;
  hamaliAmount?: number | null;
  activeMovementId?: string | null;
  activeHamaliRate?: number | null;
  smallBags: number;
  bigBags: number;
  isCompositionVerified?: boolean | null;
  gpNumber?: string | null;
  storageMark?: string | null;
  partyMark?: string | null;
  marks?: string | null;
  vehicleNumber?: string | null;
  remarks?: string | null;
  status: string;
  bondNumber?: string | null;
  isBondForLoan?: boolean;
  loanStatus?: string;
  loanBankName?: string | null;
  loanReferenceNumber?: string | null;
  loanRemarks?: string | null;
  loanTakenAt?: Date | null;
  loanClearedAt?: Date | null;
  mergedIntoGrnId?: string | null;
  mergedIntoGrnNumber?: string | null;
  createdBy: string;
  createdAt?: Date;
  updatedAt?: Date;
  netDeliveredBags?: number;
  closingBags?: number;
  rentPaymentStatus?: 'Settled' | 'Not Settled';
  rentRemainingBalance?: number;
}, extras?: {
  netDeliveredBags?: number;
  closingBags?: number;
  rentPaymentStatus?: 'Settled' | 'Not Settled';
  rentRemainingBalance?: number;
}): Grn {
  // Both figures are derived at read time from the ledger-sourced extras the caller passes.
  // There is no stored snapshot to fall back to: the model no longer carries either field.
  const netDelivered = extras?.netDeliveredBags ?? 0;
  const isMergedSource = Boolean(
    (doc as Record<string, unknown>).mergedIntoGrnId ||
    (doc as Record<string, unknown>).mergedIntoGrnNumber,
  );
  const closing = extras?.closingBags ?? (isMergedSource ? 0 : Math.max(0, doc.bags - netDelivered));
  return {
    id: doc.id,
    facilityId: doc.facilityId,
    grnNumber: doc.grnNumber,
    inwardReceiptNumber: doc.inwardReceiptNumber,
    // SSOT alias (F07 verified intentional): input.billNumber is accepted at the
    // create boundary and mapped to inwardReceiptNumber; the read model exposes
    // both names pointing at the same stored value. No separate column exists.
    billNumber: doc.inwardReceiptNumber,
    date: doc.date,
    customerId: doc.customerId,
    customerName: doc.customerName,
    commodityId: doc.commodityId,
    commodityName: doc.commodityName,
    chamber: doc.chamber,
    bags: doc.bags,
    bagType: doc.bagType as Grn['bagType'],
    smallBagWeight: doc.smallBagWeight ?? null,
    bigBagWeight: doc.bigBagWeight ?? null,
    totalBagsWeight: doc.totalBagsWeight ?? null,
    rentType: resolveEffectiveGrnRentType({
      rentType: doc.rentType as RentType,
      inwardDate: doc.date,
    }),
    rentMonths: doc.rentMonths ?? null,
    rentAmount: doc.rentAmount,
    hybridRenewals: doc.hybridRenewals,
    activeNetRent: doc.activeNetRent, completedRentThrough: doc.completedRentThrough,
    bagPrice: doc.bagPrice ?? null,
    smallBagPrice: doc.smallBagPrice ?? null,
    bigBagPrice: doc.bigBagPrice ?? null,
    hamaliRate: doc.hamaliRate ?? null,
    hamaliAmount: doc.hamaliAmount ?? null,
    activeMovementId: (doc as Record<string, unknown>).activeMovementId as string | null ?? null,
    activeHamaliRate: (doc as Record<string, unknown>).activeHamaliRate != null ? Number((doc as Record<string, unknown>).activeHamaliRate) : null,
    smallBags: doc.smallBags,
    bigBags: doc.bigBags,
    isCompositionVerified:
      (((doc as unknown as Record<string, unknown>).isCompositionVerified as boolean | null | undefined) ?? null) as boolean | undefined,
    isSorted: ((doc as unknown as Record<string, unknown>).isSorted as boolean | undefined) ?? false,
    sortedAt: (doc as unknown as Record<string, unknown>).sortedAt
      ? new Date((doc as unknown as Record<string, unknown>).sortedAt as string | Date)
      : null,
    gpNumber: doc.gpNumber ?? null,
    storageMark: doc.storageMark ?? null,
    partyMark: doc.partyMark ?? null,
    marks: doc.marks ?? null,
    vehicleNumber: doc.vehicleNumber ?? null,
    remarks: doc.remarks ?? null,
    status: (
      doc.status === 'CLOSED' ||
      (isMergedSource && closing === 0) ||
      (closing === 0 && extras?.rentRemainingBalance === 0)
    )
      ? 'CLOSED'
      : (doc.status as Grn['status']),
    bondNumber: ((doc as Record<string, unknown>).bondNumber as string | null) ?? null,
    isBondForLoan: (doc as Record<string, unknown>).isBondForLoan === true,
    loanStatus: ((doc as Record<string, unknown>).loanStatus as Grn['loanStatus']) || 'NONE',
    loanBankName: ((doc as Record<string, unknown>).loanBankName as string | null) ?? null,
    loanReferenceNumber: ((doc as Record<string, unknown>).loanReferenceNumber as string | null) ?? null,
    loanRemarks: ((doc as Record<string, unknown>).loanRemarks as string | null) ?? null,
    loanTakenAt: ((doc as Record<string, unknown>).loanTakenAt as Date | null) ?? null,
    loanClearedAt: ((doc as Record<string, unknown>).loanClearedAt as Date | null) ?? null,
    mergedIntoGrnId: ((doc as Record<string, unknown>).mergedIntoGrnId as string | null) ?? null,
    mergedIntoGrnNumber:
      ((doc as Record<string, unknown>).mergedIntoGrnNumber as string | null) ?? null,
    mergedAt: ((doc as Record<string, unknown>).mergedAt as Date | null) ?? null,
    loanSettlementAmount: ((doc as Record<string, unknown>).loanSettlementAmount as number | null) ?? null,
    loanSettlementMode: ((doc as Record<string, unknown>).loanSettlementMode as Grn['loanSettlementMode']) ?? null,
    loanSettlementUtr: ((doc as Record<string, unknown>).loanSettlementUtr as string | null) ?? null,
    loanSettlementBankName: ((doc as Record<string, unknown>).loanSettlementBankName as string | null) ?? null,
    loanSettlementAccountNumber: ((doc as Record<string, unknown>).loanSettlementAccountNumber as string | null) ?? null,
    loanSettlementIfsc: ((doc as Record<string, unknown>).loanSettlementIfsc as string | null) ?? null,
    loanSettlementReceiverName: ((doc as Record<string, unknown>).loanSettlementReceiverName as string | null) ?? null,
    loanSettlementReceiverAadhaar: ((doc as Record<string, unknown>).loanSettlementReceiverAadhaar as string | null) ?? null,
    netDeliveredBags: netDelivered,
    closingBags: closing,
    rentPaymentStatus: extras?.rentPaymentStatus,
    rentRemainingBalance: extras?.rentRemainingBalance,
    groupId: ((doc as Record<string, unknown>).groupId as string | null) ?? null,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toGrnAcknowledgement(grn: Grn): GrnAcknowledgement {
  return {
    grnId: grn.id,
    facilityId: grn.facilityId,
    grnNumber: grn.grnNumber,
    inwardReceiptNumber: grn.inwardReceiptNumber,
    inwardDate: grn.date,
    customer: {
      id: grn.customerId,
      name: grn.customerName,
    },
    commodity: {
      id: grn.commodityId,
      name: grn.commodityName,
    },
    storageLocation: {
      chamber: grn.chamber,
    },
    bagAccounting: {
      bags: grn.bags,
      bagType: grn.bagType,
      bagPrice: grn.bagPrice ?? null,
      smallBagPrice: grn.smallBagPrice ?? null,
      bigBagPrice: grn.bigBagPrice ?? null,
      smallBags: grn.smallBags,
      bigBags: grn.bigBags,
      smallBagWeight: grn.smallBagWeight,
      bigBagWeight: grn.bigBagWeight,
    },
    rentTerms: {
      rentType: grn.rentType,
      rentMonths: grn.rentMonths,
      rentAmount: grn.rentAmount,
    },
    transport: {
      gpNumber: grn.gpNumber,
      storageMark: grn.storageMark,
      partyMark: grn.partyMark,
      marks: grn.marks,
      vehicleNumber: grn.vehicleNumber,
    },
    remarks: grn.remarks,
    status: grn.status,
    bondNumber: grn.bondNumber ?? null,
    isBondForLoan: grn.isBondForLoan,
    issuedBy: grn.createdBy,
    issuedAt: grn.createdAt ?? new Date(),
  };
}
