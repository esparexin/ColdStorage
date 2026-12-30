# EX-22 — Unified Hybrid Outward SSOT & Jan–Feb Breakdown Row Grouping

Branch `fix/hybrid-ssot-and-jan-feb-breakdown` · Base commit `aa891317`

Owner-authorized governance exception for `fix/hybrid-ssot-and-jan-feb-breakdown` (expiry `2027-02-28T00:00:00Z`).

## 1. Scope & Owner Authorization Summary

1. **Unify Hybrid onto Centralized S/B Outward SSOT (`delivery-hybrid-rent.helper.ts`, `delivery-persistence.helper.ts`, `deliveryFormDerived.helper.ts`, `deliveryRent.helper.ts`, `outwardRentBreakdownRows.helper.ts`, `DeliveryBagCompositionFields.tsx`):**
   Removes the separate `hybridSubscriptions` single-period outward override so Hybrid deliveries use the exact same centralized `@cold-storage/contracts` multi-period SSOT (`calculateOutwardSeasonalBreakdown`, `computeBoundaryMonthlyOutwardRent`, `calculateRentAmount`) with Hybrid manual/agreed rates (`resolveOutwardHybridAgreement`, `validateOutwardHybridRates`), preserving one-time Hamali, Without-Repacking GRN isolation, and With-Repacking rate persistence.
2. **Group Consecutive `Jan` + `Feb` Rows (`outwardRentBreakdown.helper.ts`):**
   Combines consecutive `JANUARY` and `FEBRUARY` periods of the same year into a single `Jan - Feb <year>` row (showing `× 2` when rates match and itemized `Jan: ... | Feb: ...` when rates differ, while leaving standalone `Jan <year>` / `Feb <year>` rows unchanged), preserving exact total rent across `S/B` and `Hybrid`.
3. **Companion Unlocked Files:**
   - `.agents/rules/seasonal-hamali-accounting-lock.md` (§1.4 aligned with owner decision)
   - `packages/backend/src/modules/internal-movement/handlers/merge-grn.handler.ts` (advance `completedRentThrough` when pre-assessed `rentAmount > 0` covers completed periods before merge)
   - `packages/backend/src/__tests__/subscription-movement-pricing.test.ts` & `packages/backend/src/__tests__/merge-repack-hybrid-rate-persistence.test.ts` (aligned Hybrid multi-period assertions)
4. **Retirement Criteria:** Retire `EX-22` after `fix/hybrid-ssot-and-jan-feb-breakdown` merges to `main`, or at expiry (`2027-02-28T00:00:00Z`).

## 2. Exact Locked Transitions (21 Protected Files)

| Locked Path | Before Blob (`aa891317`) | After Blob |
| --- | --- | --- |
| `packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts` | `13ba9dcf18794f6ed7d8264c58b3185afe1665e9` | `6cfe76e8ecae01c07449209f065a68facf2f5810` |
| `packages/backend/src/__tests__/delivery-hybrid-manual-rate.test.ts` | `242ed7672883dbba341dc476eb2ac2fc77bb140a` | `65eda57e817819232ba4e8da350cf27793327560` |
| `packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts` | `656b49aca0a2f47847239e2093bf0f404e3819a8` | `62237b2cf9cf96c5c32ce7b1b51176f5b4a9d436` |
| `packages/backend/src/__tests__/delivery-modern-size.test.ts` | `4ac1db9ecfa8160d6eebe22580774cf111b5ec32` | `4da7d967eb05ebbcfa7d227ceed011047c9cc2c0` |
| `packages/backend/src/__tests__/delivery-pre-season-transition.test.ts` | `37189303664b833564b7b9f8fdc482ac1e9a845b` | `762bbf4f5966f05ae967969eca0d1c0a98674015` |
| `packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts` | `a8611bc45dd5bde996a202fdef0a36a9aa6b08e1` | `93c16cc3b63b5ed47e58bd9651b3ca71fb859fa8` |
| `packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts` | `a80e5584126c9729dcb0776bb30325fcca3cf72a` | `e86f641d99681e3d70b661332eafe8d820766389` |
| `packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts` | `50e983d9fe5145bbbf2d7449d9d1527b4f7fe708` | `8cadc783f684b8eeee9dbccf03685161165a665c` |
| `packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts` | `c5f8e63dabb8101e447de73757503b2d82425aec` | `058f4b32dfe227fd736c6fa0996a49c5c22b0e3f` |
| `packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.tsx` | `7a6a255e80511aa9d2c07604439daa3cbd789a77` | `2d70fb4cfb6414c696b1c51ae5ee14a47e412f04` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.audit.test.ts` | `944ddb8071d7c921a8408278fda02bb0a33c8f9d` | `8e2e30f9fb2961fe88f0f4e75e585df7729c85da` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.display.test.ts` | `0db9f39b2bfede44cb121e1bfe22eb8738ca5111` | `d164ba6acd21af84ef3947727cee558019677271` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.gatepass.test.ts` | `60d7f2e5a72524f6197628ccabd82dc8fea86ad6` | `bb2e47f830f5d9e2b5ec2fb75ef1c610057cd416` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.helper.test.ts` | `f5a9fe4d713167014f00fdd8a5546caeb280e8d1` | `84127c60554249ab1ceb33f7e8ad912186f8b066` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.optionA.test.ts` | `4041647224e68cc4fc20191a6e02691b418426b3` | `1b0ec07e5af7302f4719f4404dc2f54a48a7da5d` |
| `packages/frontend/src/app/deliveries/components/outwardRentBreakdown.helper.ts` | `e2a2c3908beae370f654c85827ce270f36738bb3` | `2e392776afabdc7acebf6a33fdb6c16de7e52637` |
| `packages/frontend/src/app/deliveries/components/outwardRentBreakdownRows.helper.ts` | `494974d68c52aacdd7223e735e642d7f2c963dd4` | `45cf51761367d77868a4afde072f0b5ae30f26bb` |
| `packages/frontend/src/app/deliveries/hooks/__tests__/grn0005SeasonalTransition.test.ts` | `03057c125a273df8a4839b8414ed4532778483db` | `b15ae3ae1d6e264e9d024f6366b0ee7a7c7fd2b4` |
| `packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts` | `32935e3f22b3685cee679f694900796c873dd7bf` | `5a062a68e9906ed1312949569689624096a4cd88` |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts` | `3af39de484a2466b4bd3655f7ce1acb966262e91` | `b1ad02e5e971bc0882d9fa8a7e7907ec69933824` |
| `packages/frontend/src/app/deliveries/hooks/deliveryRent.helper.ts` | `ac96ab78f5923a05d88cf88ce7323dc96308c1eb` | `a33f8241b7e17c35bb9e48277f4211860f7f02e5` |
