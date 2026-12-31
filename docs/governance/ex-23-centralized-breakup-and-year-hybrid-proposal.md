# EX-23 — Centralized Rental Breakup, Year-Wise Hybrid Rates, Billing Symmetry & Phase 7E Index Fix

Branch `fix/hybrid-ssot-and-jan-feb-breakdown` · Trusted Base `aa891317` → Frozen Application HEAD `83270b80`

Owner-authorized consolidated governance exception (`expiry 2027-02-28T00:00:00Z`).

## 1. Scope Summary

1. **Year-Wise Hybrid Rate Adjustment & Carry-Forward:** Dynamic `@cold-storage/contracts` SSOT with previous-year carry-forward, agreed-period rate locks (`seasonal-periods.ts` untouched), and reusable frontend rate-adjustment controls.
2. **Centralized Rental Breakup & Snapshot Persistence:** Consistent preview, backend validation, optional non-null `periodRatesByKey`/`yearlyHybridRates` snapshot persistence, honest historical rendering, and consolidated/Cash Memo billing UI with accurate payment scope.
3. **Phase 7E Index Remediation:** Remove competing single-field `index: true` on `grnId` in `delivery-challan.model.ts` while preserving all compound indexes, query shapes, unweakened regression assertions, and live Atlas indexes.
4. **Consolidation & Retirement:** Authorizes the exact `28` remaining protected transitions (`aa891317 → 83270b80`) alongside the `13` valid [EX-22](ex-22-hybrid-ssot-and-jan-feb-proposal.md) transitions (`41` locked files total; intermediate `ex23LocalTransitions` removed). Retire both `EX-22` and `EX-23` after `fix/hybrid-ssot-and-jan-feb-breakdown` merges to `main`, or at expiry (`2027-02-28T00:00:00Z`).

## 2. Exact Locked Transitions (`ex23PrTransitions` — 28 Protected Files)

| Locked Path | Before Blob (`aa891317`) | After Blob (`83270b80`) |
| --- | --- | --- |
| `packages/backend/src/database/models/delivery-challan.model.ts` | `17be0e1f29094ae6aea3e143509ed6235f7d606e` | `36c954371a081f634c77467fcb543d0c36f904c8` |
| `packages/backend/src/modules/delivery/delivery.mappers.ts` | `a3927e3926d7cb3f8e711af0ed2f96f65ec501be` | `08e8e36c14f33089b3cb661bd40af401d8dc1d68` |
| `packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts` | `50e983d9fe5145bbbf2d7449d9d1527b4f7fe708` | `ff62c86ac03c1c3b20c7585bf154f14dc33731b9` |
| `packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts` | `c5f8e63dabb8101e447de73757503b2d82425aec` | `5e967fa57e64fb83cd3594dc44fe5752238b5584` |
| `packages/backend/src/modules/delivery/handlers/delivery-plan.helper.ts` | `66cf6c44545f6570c0593913898944a85b329101` | `f0a4f5530d9d2d96b424f5badd1cc985e0e6bd87` |
| `packages/backend/src/modules/delivery/handlers/delivery-renewal-rates.helper.ts` | `d23cdd37acf28692e59cf745aeddf69bb628e5da` | `86e4d40dbbd8fde33d6eaf6818023a9495e72d64` |
| `packages/backend/src/modules/delivery/handlers/delivery-rent.helper.ts` | `8114b8dd4758f31cb7d8c5df72ecc231a413a5df` | `f9011c536326b7cea9f3792507410a79646679a4` |
| `packages/backend/src/modules/delivery/handlers/dual-section-rent.helper.ts` | `2e5a6d0d1731a0fcef1ccc5210ee0f489cda9457` | `fb237c77d3844be8b6a1402052696191ca9bbcc5` |
| `packages/contracts/src/challan-kind.ts` | `9a58099bf8711d5af333a323dc745ddfd10c0bda` | `4ddd71ff641b7491f1513fe422cfa8d17a997c8e` |
| `packages/contracts/src/delivery.ts` | `10cca2725d4ccebe4fd2b332d406bcba1b5b689d` | `9cca811df8693b5c3a40b757920b5ab26dc32e86` |
| `packages/contracts/src/monthly-boundary-pricing.ts` | `3fa93f234b7f598faab5cc13b2cac773b52893da` | `e668828a53800963e946a361c4217993b029c85b` |
| `packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.tsx` | `7a6a255e80511aa9d2c07604439daa3cbd789a77` | `4b41c2556f27fd57a6d7b2d905fc1a0558d75dfe` |
| `packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx` | `34a7b7445e8ab7bd19a99a03eaaec8ba6cf06ede` | `b2628ff9ef3e3d323de4f1dbed71030363f18fdf` |
| `packages/frontend/src/app/deliveries/components/OutwardRentBreakdown.tsx` | `935309fa7aa16b5fa0d24a09363ea364fc62f69f` | `21a9eda551d4419b2af278c1d87ba6a3b1948061` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.optionA.test.ts` | `4041647224e68cc4fc20191a6e02691b418426b3` | `01eb6587730c10a28a9e3210a496e2053ab0fc7a` |
| `packages/frontend/src/app/deliveries/components/outwardRentBreakdown.helper.ts` | `e2a2c3908beae370f654c85827ce270f36738bb3` | `c7b8fa310756cf07607b411b577364691dd78fb1` |
| `packages/frontend/src/app/deliveries/components/outwardRentBreakdownRows.helper.ts` | `494974d68c52aacdd7223e735e642d7f2c963dd4` | `c23aa58e949f136b79ec860f93c111e8e3248bd8` |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts` | `3af39de484a2466b4bd3655f7ce1acb966262e91` | `9d3d7e2595a9208c6b71562ea8baccc880e3dd77` |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormValidation.helper.ts` | `03d4ec91a2245f5b2b9ec0b5558a26653c923523` | `32580b0f755fd6f54fdc3b76399cba33285b843b` |
| `packages/frontend/src/app/deliveries/hooks/deliveryPayload.helper.ts` | `a4055dcfdb34410b924229253789f517af5ad63f` | `4314c4178752586a68560d5853800ab0eca16423` |
| `packages/frontend/src/app/deliveries/hooks/deliveryRenewalRates.helper.ts` | `4227b370fe0ca53be2e032d138f8f3378f35049c` | `2eb2ef6d1d9eab60a68cd211e6fe122a5a40be40` |
| `packages/frontend/src/app/deliveries/hooks/deliveryRent.helper.ts` | `ac96ab78f5923a05d88cf88ce7323dc96308c1eb` | `552efb1aa76d90a09ae62973b54f8b88fcec6403` |
| `packages/frontend/src/app/deliveries/hooks/useCreateDeliveryForm.ts` | `bf0720d16b6aa9bacdec25a8f476ddbb08ce378d` | `76aa63f0179966760eca9456de77028a27e01c89` |
| `packages/frontend/src/app/rent/components/GatePassRentBillCard.tsx` | `45d4e0b6edcb9f1a975775bfb433c74bdeb62102` | `5a85ed9ca01dcbc72828dbd2b9eb2cbdca32f373` |
| `packages/frontend/src/app/rent/components/OutwardTransactionCard.tsx` | `85605875f2e02ae514889de0bdd52a99205d3093` | `73fa1b0bb17a738cd49668169ea75935463f8bea` |
| `packages/frontend/src/app/rent/components/RentBillingChargesSection.tsx` | `9790c8b4da1fe581bd9620c1fcbe3b3d5a29cf28` | `11962381fa4ab52c4afd5acff94ea65031c6f085` |
| `packages/frontend/src/app/rent/components/RentOutwardHistoryTab.tsx` | `fc55872b559c32788c6560ba9e84bd7171e52f3b` | `ca2c8851114e738ce8ff8caf6e8024f8d787b60e` |
| `packages/frontend/src/app/rent/hooks/rentDeliveries.helper.ts` | `6dd86b95741e27af9552ab272c524a6ec8890a9f` | `d940276c5e5702d24e507857ef9b2f34fa228ae0` |

## 3. Authorized Local Pre-Commit Amendment (`ex23LocalTransitions`)

- `packages/contracts/src/challan-kind.ts`: permits only the local pre-commit transition `8ad6796eaabe8f97fc7c04ec12b8f40871d636e9` → `4ddd71ff641b7491f1513fe422cfa8d17a997c8e` (`HEAD` `65b79d29` → staged CodeQL #150 fix, before `2027-02-28T00:00:00Z`).
- GitHub PR mode (`ex23PrTransitions`) continues enforcing strictly `9a58099bf8711d5af333a323dc745ddfd10c0bda` → `4ddd71ff641b7491f1513fe422cfa8d17a997c8e`. Retire together with `EX-22` and `EX-23` after PR #394 merges.
