# EX-17 — Hybrid Outward Lifecycle Alignment & Obsolete EX-13 Retirement

Branch `chore/ex-17-governance-exception` · Base commit `58b3f3a9`

Narrowly scoped governance exception supporting `fix/group-a-calendar-hybrid-integrity`. Per repository governance, no redundant `.patch` artifact is stored in `docs/governance/`.

## 1. EX-13 Retirement Verification

- **PR #364** (`chore/ex-13-outward-lock`) merged `2026-12-26T09:59:02Z` to authorize **PR #363** (`feat/centralized-audit-integration`).
- **PR #363** merged `2026-12-26T10:27:38Z` onto `main`.
- **Obsolescence Verified:** `0` of `90` `ex13PrTransitions` and `0` of `46` `ex13LocalTransitions` `beforeBlob` values match `main` (`58b3f3a9`). Although its `2026-12-31T00:00:00Z` expiry date has not passed yet, EX-13 is consumed and obsolete and is retired to keep `scripts/governance-pr-outward-lock.cjs` well under the `250`-line limit.

## 2. Purpose & Business Justification (11 Protected Files Only)

1. **Remove GRN-Details Hybrid Renewal Blocking:** Eliminates legacy `hybridRenewals` confirmation requirements in `delivery-hybrid-rent.helper.ts`, `delivery-persistence.helper.ts`, `deliveryFormDerived.helper.ts`, and `IssueDeliveryFormFields.tsx` so already-confirmed / agreed Hybrid rates continue automatically without mandatory annual confirmation in GRN details.
2. **Preserve Physical Outward Without-Repacking Semantics:** Keeps per-challan Without-Repacking Outward rates isolated without overwriting running GRN subscription rates, while preserving Physical Outward Hamali, completed rent settlements, finalized bills, payments, receipts, and stock ledgers.
3. **Align Outward Test Expectations:** Updates the 7 protected Outward test suites to match the approved Hybrid lifecycle and non-multiplied subscription pricing.

## 3. Exact Locked Transitions for Governance Review (11 Files Only)

| Locked Path | Before Blob (`58b3f3a9`) | After Blob | Change Summary |
| --- | --- | --- | --- |
| `packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts` | `6eecd5146263a53697faaa18b5bc5705c0885f41` | `13ba9dcf18794f6ed7d8264c58b3185afe1665e9` | Remove legacy `hybridRenewals` expectation in centralized Hamali/Hybrid suite |
| `packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts` | `612071ab80f615988ca8fd365ea582818269753c` | `656b49aca0a2f47847239e2093bf0f404e3819a8` | Align Hybrid cycle test with non-blocking continuation |
| `packages/backend/src/__tests__/delivery-modern-size.test.ts` | `8d9306925b04b56393a00d92c4da3686b709480c` | `4ac1db9ecfa8160d6eebe22580774cf111b5ec32` | Align modern-size delivery expectation with Hybrid lifecycle |
| `packages/backend/src/__tests__/delivery-pre-season-transition.test.ts` | `8d7053c95b7b339681c53d25cfd3997eed869432` | `37189303664b833564b7b9f8fdc482ac1e9a845b` | Remove obsolete GRN renewal assertion in pre-season transition test |
| `packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts` | `b06f121af36d94e7eeca7368478f3fe11956c993` | `a8611bc45dd5bde996a202fdef0a36a9aa6b08e1` | Align monthly repack Outward unit expectation |
| `packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts` | `5fbb8ec3cf0b12ab4d071ba5375653449b5e12e5` | `a80e5584126c9729dcb0776bb30325fcca3cf72a` | Update parity fixture after removing renewal gate |
| `packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts` | `0a99e9f495fa3f1c0ed21d9bb4980e4919f34805` | `14d493a2066ca2ff14622c0b22448700b1639bb0` | Resolve Hybrid Outward rent without GRN renewal confirmation gate |
| `packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts` | `187aba205bbfdf8385f59e699025437d04226403` | `c5f8e63dabb8101e447de73757503b2d82425aec` | Preserve GRN running rate during Without-Repacking Outward |
| `packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx` | `1797971f8d9057eedba5e3d31644e347ec28bcbc` | `64e32f322566243e649ec73ea949aae0d50a453d` | Remove GRN-details renewal prompt from Outward form fields |
| `packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts` | `43cacff4986c7039820402c740ac5037a73d2699` | `85671c5570fe7d76c65e42f7caee7a8426926ce0` | Align frontend subscription pricing unit tests |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts` | `bc2e5f6b4577f35c465b5d267c5544495ee78529` | `38248f76eed4963db85c4cbc50adb5ba5ea0358a` | Remove renewal-confirmation block from derived Outward form state |
