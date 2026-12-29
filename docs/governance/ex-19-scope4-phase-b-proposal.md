# EX-19 — Scope 4 Phase B Protected Reporting & Display Alignment

Branch `chore/ex-19-governance-exception` · Base commit `66ea106e`

Narrowly scoped governance exception supporting Scope 4 Phase B (expiry `2027-02-28T00:00:00Z`).

## 1. Purpose & Business Justification (5 Protected Files Only)

1. **Historical Rate Fallback Integrity (`rent.service.ts`):** Replaces live active-rate fallback (`rateDoc?.smallRate ?? 0`, `rateDoc?.bigRate ?? 0`) with `resolveCommodityRateAtDate(rateDoc, grn.date)` from `@cold-storage/contracts` for display-only `RentSummaryDto` rate subtitles (`smallBagPrice`/`bigBagPrice`), preventing later commodity rates from projecting backward onto historical GRNs with unpopulated agreed rates. Does not modify `totalDue`, `totalPaid`, `remainingBalance`, challan `rentCharge`, payments, or Outward rate calculation.
2. **Historical Receipt Integrity (`rent.service.ts`):** Normalizes `renderReceipt` `docDto.rentType` using `resolveEffectiveGrnRentType({ rentType: grn.rentType as RentType, inwardDate: grn.date, asOfDate: delInfo.deliveryDate ?? payment.paymentDate })` so pre-March-1 receipts on legacy Monthly GRNs keep their original Monthly representation while post-March-1 receipts reflect the transitioned Seasonal period.
3. **Kolkata March-1 Occupancy Consistency (`occupancy-rent.ts`):** Uses `@cold-storage/contracts` (`shouldEvaluateSeasonalBreakdown`, `toKolkataDateParts`, `resolveEffectiveGrnRentType`) instead of server-local timezone `getMonth()` while preserving pre-March Monthly capping (`effectiveAsOf`) so merge settlement amounts are unchanged.
4. **Hybrid & Historical S/B Delivery Display Precedence (`rentDeliveries.helper.ts`, `GatePassRentBillCard.tsx`, `OutwardTransactionCard.tsx`):** Adds `resolveOutwardEffectiveBagType` so explicit `delivery.bagCategory`/`delivery.bagType` (Small-only, Big-only, Small+Big, Hybrid) and legacy `smallBags > 0` records take precedence over current GRN `bagType`, while rendering Hybrid deliveries as `Hybrid` / `N Hybrid bags` / `N (Hybrid)` instead of `0 Small / N Big`.

## 2. Exact Locked Transitions for Governance Review (5 Files Only)

| Locked Path | Before Blob (`66ea106e`) | After Blob | Change Summary |
| --- | --- | --- | --- |
| `packages/backend/src/modules/common/occupancy-rent.ts` | `064d851eee5ec7c0bf00eb982341a094f2ba25cf` | `ff2fc0f263a09ea9c7b3d4a52953fab89619110c` | Align Kolkata March-1 occupancy transition via `@cold-storage/contracts` SSOT |
| `packages/backend/src/modules/rent/rent.service.ts` | `d377f193b8d80fedbb35be807071c4ae54043720` | `150314bf45f987bbb9298b184fab0a0a3281f49a` | Use `resolveCommodityRateAtDate` fallback and `asOfDate`-scoped `renderReceipt` `rentType` |
| `packages/frontend/src/app/rent/components/GatePassRentBillCard.tsx` | `c21393a96894f2692e842086f6cbe409b5413e1f` | `45d4e0b6edcb9f1a975775bfb433c74bdeb62102` | Format Hybrid gate-pass bag summary via `formatGatePassBagSummary` |
| `packages/frontend/src/app/rent/components/OutwardTransactionCard.tsx` | `d022154b34affda3e9f94d58dafd00831b95a525` | `85605875f2e02ae514889de0bdd52a99205d3093` | Pass delivery-precedence bag type to outward category & breakdown helpers |
| `packages/frontend/src/app/rent/hooks/rentDeliveries.helper.ts` | `7a3405003696348e0070a14bc5fd3f58d8d40a53` | `6dd86b95741e27af9552ab272c524a6ec8890a9f` | Add `resolveOutwardEffectiveBagType` & `formatGatePassBagSummary` with Hybrid/S/B precedence |
