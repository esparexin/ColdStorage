# EX-22 — Unified Hybrid Outward SSOT & Jan–Feb Breakdown Row Grouping

Branch `fix/hybrid-ssot-and-jan-feb-breakdown` · Trusted Base `aa891317` → Frozen Application HEAD `83270b80`

Owner-authorized governance exception for `fix/hybrid-ssot-and-jan-feb-breakdown` (expiry `2027-02-28T00:00:00Z`).

## 1. Scope Summary

1. **Unify Hybrid onto Centralized S/B Outward SSOT:** Removes the separate `hybridSubscriptions` single-period outward override so Hybrid deliveries use the centralized `@cold-storage/contracts` multi-period SSOT while preserving one-time Hamali, Without-Repacking GRN isolation, and With-Repacking rate persistence.
2. **Group Consecutive `Jan` + `Feb` Rows:** Combines consecutive `JANUARY` and `FEBRUARY` periods of the same year into a single `Jan - Feb <year>` display row without altering total rent.
3. **Consolidated Pinning:** Of the `21` original EX-22 transitions, **`13` test transitions** remain unchanged at `83270b80` and stay pinned under `ex22PrTransitions` below; the `8` files further updated under EX-23 / Phases 7A–7B (`delivery-hybrid-rent.helper.ts`, `delivery-persistence.helper.ts`, `DeliveryBagCompositionFields.tsx`, `outwardRentBreakdown.optionA.test.ts`, `outwardRentBreakdown.helper.ts`, `outwardRentBreakdownRows.helper.ts`, `deliveryFormDerived.helper.ts`, `deliveryRent.helper.ts`) are pinned at their final `aa891317 → 83270b80` hashes under [EX-23](ex-23-centralized-breakup-and-year-hybrid-proposal.md).
4. **Retirement Criteria:** Retire `EX-22` after `fix/hybrid-ssot-and-jan-feb-breakdown` merges to `main`, or at expiry (`2027-02-28T00:00:00Z`).

## 2. Exact Locked Transitions (`ex22PrTransitions` — 13 Protected Files)

| Locked Path | Before Blob (`aa891317`) | After Blob (`83270b80`) |
| --- | --- | --- |
| `packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts` | `13ba9dcf18794f6ed7d8264c58b3185afe1665e9` | `6cfe76e8ecae01c07449209f065a68facf2f5810` |
| `packages/backend/src/__tests__/delivery-hybrid-manual-rate.test.ts` | `242ed7672883dbba341dc476eb2ac2fc77bb140a` | `65eda57e817819232ba4e8da350cf27793327560` |
| `packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts` | `656b49aca0a2f47847239e2093bf0f404e3819a8` | `62237b2cf9cf96c5c32ce7b1b51176f5b4a9d436` |
| `packages/backend/src/__tests__/delivery-modern-size.test.ts` | `4ac1db9ecfa8160d6eebe22580774cf111b5ec32` | `4da7d967eb05ebbcfa7d227ceed011047c9cc2c0` |
| `packages/backend/src/__tests__/delivery-pre-season-transition.test.ts` | `37189303664b833564b7b9f8fdc482ac1e9a845b` | `762bbf4f5966f05ae967969eca0d1c0a98674015` |
| `packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts` | `a8611bc45dd5bde996a202fdef0a36a9aa6b08e1` | `93c16cc3b63b5ed47e58bd9651b3ca71fb859fa8` |
| `packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts` | `a80e5584126c9729dcb0776bb30325fcca3cf72a` | `e86f641d99681e3d70b661332eafe8d820766389` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.audit.test.ts` | `944ddb8071d7c921a8408278fda02bb0a33c8f9d` | `8e2e30f9fb2961fe88f0f4e75e585df7729c85da` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.display.test.ts` | `0db9f39b2bfede44cb121e1bfe22eb8738ca5111` | `d164ba6acd21af84ef3947727cee558019677271` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.gatepass.test.ts` | `60d7f2e5a72524f6197628ccabd82dc8fea86ad6` | `bb2e47f830f5d9e2b5ec2fb75ef1c610057cd416` |
| `packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.helper.test.ts` | `f5a9fe4d713167014f00fdd8a5546caeb280e8d1` | `84127c60554249ab1ceb33f7e8ad912186f8b066` |
| `packages/frontend/src/app/deliveries/hooks/__tests__/grn0005SeasonalTransition.test.ts` | `03057c125a273df8a4839b8414ed4532778483db` | `b15ae3ae1d6e264e9d024f6366b0ee7a7c7fd2b4` |
| `packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts` | `32935e3f22b3685cee679f694900796c873dd7bf` | `5a062a68e9906ed1312949569689624096a4cd88` |
