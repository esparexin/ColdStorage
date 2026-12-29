# EX-20 — Manual Hybrid Outward Rate Visibility, Independence & Contract Alignment

Branch `chore/authorize-manual-hybrid-outward-fix` · Base commit `4350ca60`

Narrowly scoped governance exception supporting `fix/manual-hybrid-outward-rates` (expiry `2027-02-28T00:00:00Z`). Per repository governance, no redundant `.patch` artifact is stored in `docs/governance/`.

## 1. Investigation & Scope Justification

Out of the 9 files investigated in Phase 0, 7 require modification (`deliveryFormLoader.helper.ts` and `deliveryPayload.helper.ts` require zero changes and remain untouched), plus `DeliveryHybridFields.tsx` (Phase 5 UI primitive alignment), `delivery.routes.ts` (Phase 3 response Zod schema symmetry), `hybrid-subscription.ts` (unlocked companion contract), and 3 regression test files:

1. **Visibility Deadlock Resolution (`IssueDeliveryFormFields.tsx`, `deliveryFormDerived.helper.ts`):** Separates `hybridRateError` (`plan?.error`) from non-Hybrid `rateGap` (`subscriptionRateGap`), keeping `DeliveryBagCompositionFields` / `DeliveryHybridFields` mounted when Hybrid rates are missing or invalid while keeping the `S/B` missing-commodity-rate restriction enforced.
2. **Independent Rate Resolution & Clear Semantics (`discriminated-pricing.ts`, `hybrid-subscription.ts`, `delivery-hybrid-rent.helper.ts`, `useCreateDeliveryForm.ts`, `deliveryFormDerived.helper.ts`, `deliveryFormValidation.helper.ts`):** Introduces `resolveOutwardHybridAgreement` and `validateOutwardHybridRates` in `@cold-storage/contracts` so Seasonal and Monthly Hybrid rates never cross-fill, explicitly cleared inputs (`null`) do not snap back to stored GRN rates, raw controlled inputs are never overwritten by `derived.hybridPrices`, and GRN switches reset Hybrid input state cleanly.
3. **Contract Symmetry & UI Refinement (`delivery.routes.ts`, `DeliveryHybridFields.tsx`):** Enforces `deliveryChallanSchema.parse` and `deliverySummarySchema.parse` on `POST /facilities/:facilityId/deliveries` responses, and aligns `DeliveryHybridFields.tsx` with canonical `@/components/ui` `Input` primitives (`step="0.01"`).
4. **Business & Financial Invariants Preserved:** Preserves all Physical Outward rent/Hamali calculations, Without-Repacking GRN rate isolation, With-Repacking rate persistence, Loan Hold and stock checks, Four-Bucket inventory ledger semantics, and existing historical bills/payments/receipts.
5. **Retirement Criteria:** Retire `EX-20` on `chore/retire-manual-hybrid-outward-exception` immediately after `fix/manual-hybrid-outward-rates` merges to `main`, or at expiry (`2027-02-28T00:00:00Z`).

## 2. Exact Locked Transitions for Governance Review (11 Protected Files)

| Locked Path | Before Blob (`4350ca60`) | After Blob | Change Summary |
| --- | --- | --- | --- |
| `packages/contracts/src/discriminated-pricing.ts` | `177e8871373d9f0c261600f8e3b3c8d24aa2e0a1` | `85c71bda7508927d586063ec1803c270a18231df` | Add `resolveOutwardHybridAgreement` & `validateOutwardHybridRates` SSOT |
| `packages/contracts/src/__tests__/hybrid-outward-rates.contracts.test.ts` | `null` | `dc6d24f49cc7d7e383631e7f692a19e749ac42d8` | Add contract unit tests for independent Hybrid rates & explicit clear |
| `packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts` | `14d493a2066ca2ff14622c0b22448700b1639bb0` | `50e983d9fe5145bbbf2d7449d9d1527b4f7fe708` | Use shared outward agreement & visibility-aware Hamali rate validation |
| `packages/backend/src/routes/delivery.routes.ts` | `be02623d5f99183306821e3c51f6d745295a1fec` | `93bbdd0d32aeed4d1244f7c22e9922bb654df191` | Parse `delivery` and `summary` responses via shared Zod schemas |
| `packages/backend/src/__tests__/delivery-hybrid-manual-rate.test.ts` | `null` | `242ed7672883dbba341dc476eb2ac2fc77bb140a` | Add Supertest/MongoDB API & persistence regression tests |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts` | `74e5bf6824a9358f9e4bd19a75325e632c734282` | `3af39de484a2466b4bd3655f7ce1acb966262e91` | Separate `hybridRateError` from `rateGap`; use `resolveOutwardHybridAgreement` |
| `packages/frontend/src/app/deliveries/hooks/useCreateDeliveryForm.ts` | `2e00753d7bfacfbdcc2b33a87662de8f0579b95f` | `bf0720d16b6aa9bacdec25a8f476ddbb08ce378d` | Keep raw controlled rate inputs; track explicit clear; reset on GRN switch |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormValidation.helper.ts` | `e0b221a3671e242918d7c4d57bfe9b433d44c8f0` | `03d4ec91a2245f5b2b9ec0b5558a26653c923523` | Delegate Hybrid validation to shared `validateOutwardHybridRates` |
| `packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx` | `64e32f322566243e649ec73ea949aae0d50a453d` | `34a7b7445e8ab7bd19a99a03eaaec8ba6cf06ede` | Keep Hybrid composition fields mounted when `isHybridBagCategory` is true |
| `packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx` | `a307ce3572671f21bc4a2094cd5fe88b7b7a28c4` | `79e0c99fc5aad0859ab95c266be33c04be5eb273` | Use canonical `@/components/ui` `Input` primitives with decimal step |
| `packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts` | `85671c5570fe7d76c65e42f7caee7a8426926ce0` | `32935e3f22b3685cee679f694900796c873dd7bf` | Add regression assertions for visibility, cross-fill prevention & clear |

*Companion unlocked contract file (outside `governance-pr-outward-lock.cjs` `paths`): `packages/contracts/src/hybrid-subscription.ts` (`e151fba647b7e50fd470e657f038102b39305996` -> `53f801d88eb4d4338cc0ac4deb0ee49cc20ea5d9`).*
