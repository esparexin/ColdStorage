import { formatDisplayBagType, isRepackLaborBillId, type RentReceiptDocumentDto, type RentReceiptPreviewDto } from '@cold-storage/contracts';
import { escapeHtml, renderBaseLayout } from './base.layout.js';

export function renderRentReceiptTemplate(
  dto: RentReceiptDocumentDto | RentReceiptPreviewDto,
): string {
  const isPreview = 'isPreview' in dto && Boolean(dto.isPreview);
  const hasSettlement = dto.creditedChallans?.some((bill) => !bill.gpNumber);
  const isMultiOutward = Boolean(dto.creditedChallans && dto.creditedChallans.length > 1);
  const isRepackingReceipt = Boolean(
    dto.movementType === 'REPACKING' ||
    isRepackLaborBillId(dto.deliveryId) ||
    dto.operationDescription?.toLowerCase().startsWith('repacking'),
  );
  const isHamaliReceipt = Boolean(
    !isRepackingReceipt &&
    (dto.operationDescription?.includes('Hamali') ||
    (dto.notes && dto.notes.includes('Consignment Merge Hamali Labor'))),
  );

  const hasSplitPrices =
    (dto.smallBagPrice != null && dto.smallBagPrice > 0) ||
    (dto.bigBagPrice != null && dto.bigBagPrice > 0);
  const priceStr = hasSplitPrices
    ? `Small: ₹${(dto.smallBagPrice ?? 0).toFixed(2)} | Big: ₹${(dto.bigBagPrice ?? 0).toFixed(2)}`
    : dto.bagPrice != null && dto.bagPrice > 0
      ? `₹${dto.bagPrice.toFixed(2)} / bag`
      : '—';
  const defaultOperation = isMultiOutward
    ? 'Consolidated Settlement'
    : !hasSettlement && dto.creditedChallans?.length === 1
      ? 'Outward Settlement'
      : 'Rent Settlement';

  const itemizedDeliveriesSection =
    dto.creditedChallans && dto.creditedChallans.length > 0
      ? `
    <div style="margin-top: 10px;">
      <div style="font-size: 8px; font-weight: bold; margin-bottom: 4px; color: #1e293b;">
        ${hasSettlement ? 'Settlement Details:' : isMultiOutward ? 'Settled Outward Deliveries Breakdown (విడతల వారీ డెలివరీల వివరాలు):' : 'Outward Delivery Details:'}
      </div>
      <table class="data-table">
        <thead>
          <tr style="background: #f8fafc;">
            <th style="width: 25%;">Challan / Gate Pass</th>
            <th style="width: 20%;">Date</th>
            <th style="width: 15%; text-align: right;">Bags</th>
            <th style="width: 20%; text-align: right;">Rent Billed</th>
            <th style="width: 20%; text-align: right;">Credited / Paid</th>
          </tr>
        </thead>
        <tbody>
          ${dto.creditedChallans
            .map(
              (c) => `
            <tr>
              <td><strong>${escapeHtml(c.challanNumber)}</strong>${c.gpNumber ? `<br/><small style="color: #64748b;">GP: ${escapeHtml(c.gpNumber)}</small>` : ''}</td>
              <td>${new Date(c.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
              <td style="text-align: right;">${c.bags.toLocaleString('en-IN')}</td>
              <td style="text-align: right;">₹${c.rentCharge.toFixed(2)}</td>
              <td style="text-align: right; color: #166534;"><strong>₹${c.amountCredited.toFixed(2)}</strong></td>
            </tr>
          `,
            )
            .join('')}
        </tbody>
      </table>
    </div>`
      : '';

  const bodyContent = `
    <table class="data-table">
      <tr>
        <th style="width: 25%;">Customer Name</th>
        <td style="width: 25%;"><strong>${escapeHtml(dto.customerName)}</strong></td>
        <th style="width: 25%;">Chamber</th>
        <td style="width: 25%;"><strong>${escapeHtml(dto.chamber)}</strong></td>
      </tr>
      <tr>
        <th>Inward Receipt / GRN</th>
        <td>${dto.inwardReceiptNumber ? `${escapeHtml(dto.inwardReceiptNumber)} / ` : ''}<strong>${escapeHtml(dto.grnNumber)}</strong></td>
        <th>Commodity &amp; Bag Type</th>
        <td>${escapeHtml(dto.commodityName)} (${escapeHtml(formatDisplayBagType({ bagType: dto.bagType }))})</td>
      </tr>
      ${
        dto.challanNumber
          ? `<tr>
        <th>Delivery Challan / Gate Pass</th>
        <td><strong>${escapeHtml(dto.challanNumber)}${dto.gpNumber ? ` (${escapeHtml(dto.gpNumber)})` : ''}</strong></td>
        <th>Dispatched Bags</th>
        <td><strong>${(dto.deliveryBags ?? 0).toLocaleString('en-IN')} bags</strong>${dto.deliveryDate ? ` · ${new Date(dto.deliveryDate).toLocaleDateString('en-IN')}` : ''}</td>
      </tr>`
          : ''
      }
      ${
        dto.operationDescription || dto.movementType || dto.traceDetails
          ? `<tr>
        <th>Operation / Movement</th>
        <td colspan="3"><strong>${escapeHtml(dto.operationDescription || dto.movementType || defaultOperation)}</strong>${dto.traceDetails ? ` · ${escapeHtml(dto.traceDetails)}` : ''}${dto.confirmedComposition ? ` · Composition: ${escapeHtml(dto.confirmedComposition)}` : ''}${dto.previousStockBags != null ? ` · Prev Stock: ${dto.previousStockBags} bags` : ''}</td>
      </tr>`
          : ''
      }
      <tr>
        <th>Inward Bags</th>
        <td><strong>${(dto.inwardBags ?? 0) > 0 ? (dto.inwardBags ?? 0).toLocaleString('en-IN') : '—'}</strong></td>
        <th>Delivered / Balance Bags</th>
        <td>Del: ${(dto.deliveredBags ?? 0).toLocaleString('en-IN')} | Bal: <strong>${(dto.remainingBags ?? 0) > 0 ? (dto.remainingBags ?? 0).toLocaleString('en-IN') : '—'}</strong></td>
      </tr>
      <tr>
        <th>Bag Price / Rate</th>
        <td>${priceStr}</td>
        <th>Billing Cycle / Term</th>
        <td>${escapeHtml(dto.billingCyclePeriod || (dto.rentType ? `${dto.rentType}${dto.rentMonths ? ` (${dto.rentMonths}m)` : ''}` : 'Season total (Mar–Dec)'))}</td>
      </tr>
      <tr>
        <th>${isRepackingReceipt ? 'Total Repacking Bill' : isHamaliReceipt ? 'Total Hamali Obligation' : 'Total Rent Obligation'}</th>
        <td>${dto.totalRentObligation > 0 ? `₹${escapeHtml(dto.totalRentObligation.toFixed(2))}` : (dto.rentType === 'Monthly' ? 'Dynamic (Cycle Billing)' : '₹0.00')}</td>
        <th>Payment Mode</th>
        <td><strong>${escapeHtml(dto.paymentMode)}</strong></td>
      </tr>
      <tr>
        <th>Amount Paid</th>
        <td><strong style="font-size: 10px; color: #0056b3;">₹${escapeHtml(dto.amountPaid.toFixed(2))}</strong></td>
        <th>Payment Status</th>
        <td><strong>${escapeHtml(dto.paymentStatus)}</strong></td>
      </tr>
      <tr>
        <th>${isRepackingReceipt || isHamaliReceipt ? 'Remaining Balance' : 'Remaining Rent Balance'}</th>
        <td colspan="3"><strong style="color: ${dto.remainingBalance === 0 ? '#28a745' : '#c00'};">₹${escapeHtml(dto.remainingBalance.toFixed(2))}</strong></td>
      </tr>
      ${
        'notes' in dto && dto.notes
          ? `<tr>
        <th>Notes / Remarks</th>
        <td colspan="3">${escapeHtml(dto.notes)}</td>
      </tr>`
          : ''
      }
    </table>

    ${itemizedDeliveriesSection}

    ${
      isPreview
        ? `<div style="margin-top: 6px; font-size: 7.5px; line-height: 1.25; color: #856404; background: #fff3cd; border: 1px dashed #e0c878; padding: 4px 6px; border-radius: 3px;">
      <strong>Notice:</strong> This is an uncommitted draft preview. Formal receipt numbering and balance mutation occur upon payment confirmation.
    </div>`
        : ''
    }
  `;

  const docTitle = isRepackingReceipt
    ? 'CASH MEMO / REPACKING RECEIPT'
    : isHamaliReceipt
    ? 'CASH MEMO / HAMALI PAYMENT RECEIPT'
    : isMultiOutward
      ? 'CONSOLIDATED RENT PAYMENT RECEIPT'
      : 'CASH MEMO / RENT PAYMENT RECEIPT';
  const pageTitle = isRepackingReceipt
    ? 'Cash Memo / Repacking Receipt'
    : isHamaliReceipt
    ? 'Cash Memo / Hamali Receipt'
    : isMultiOutward
      ? 'Consolidated Rent Receipt'
      : 'Cash Memo / Rent Receipt';

  return renderBaseLayout({
    title: `${pageTitle}${isPreview ? ' [PREVIEW]' : ''} - ${dto.receiptNumber}`,
    organization: dto.organization,
    facility: dto.facility,
    documentTitle: `${docTitle}${isPreview ? ' [PREVIEW]' : ''}`,
    documentNumber: dto.receiptNumber,
    documentNumberLabel: 'Receipt #',
    documentDate:
      dto.date instanceof Date ? dto.date.toISOString().split('T')[0] : String(dto.date),
    generatedAt:
      dto.generatedAt instanceof Date ? dto.generatedAt.toISOString() : String(dto.generatedAt),
    generatedBy: dto.generatedBy,
    bodyContent,
    traceDetails: dto.traceDetails || (dto.movementType ? `Operation: ${dto.movementType} | Lot: ${dto.grnNumber}` : undefined),
    watermarkNotice: isPreview
      ? 'PREVIEW ONLY — UNCOMMITTED'
      : undefined,
  });
}
