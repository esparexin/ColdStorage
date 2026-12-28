# EX-18 — Four-Bucket Outward UI Alignment & Pay Rent Now Banner Cleanup

Branch `chore/ex-18-governance-exception` · Base commit `5078e89c`

Narrowly scoped governance exception supporting `fix/four-bucket-stock-and-outward-ui` (expiry `2027-02-28T00:00:00Z`).

## 1. Purpose & Business Justification (9 Protected Files Only)

1. **Four-Bucket Inventory Stock Totals in Outward UI:** Delegates `sumGrnAvailableBags` to the canonical `sumLedgerBuckets` helper in `@cold-storage/contracts` so Outward GRN selection, composition derivation, and form validation sum all four buckets (`availableSmallBags`, `availableBigBags`, `availableHybridBags`, `availableUnclassifiedBags`) without inflating `availableSmall` or `availableBig` on unverified `S/B` lots.
2. **Remove Unrelated `Pay Rent Now` Error-Banner Action & Dead Props:** Pending rent does not block Physical Outward. Removing the stray `Pay Rent Now` button from `IssueDeliveryChallanModal.tsx`'s non-payment error banner—along with its dead `onPayRent`, `canPayRent`, and `rentPaidTick` callbacks/props across `IssueDeliveryChallanPanel.tsx`, `deliveries/page.tsx`, and `useDeliveriesPageController.ts`—preserves legitimate payment functionality (`Collect Rent Now` after issuing a challan and Delivery Listing payment collection).
3. **Align Outward Unclassified & Hybrid Unit Tests:** Covers Unclassified (`10` bags), Hybrid (`12` bags), and Dual-Section (`3S + 2B + 10 Unclassified`) ledger summaries in `DeliveryStandardSbFields.unclassified.test.ts`.

## 2. Exact Locked Transitions for Governance Review (9 Files Only)

| Locked Path | Before Blob (`5078e89c`) | After Blob | Change Summary |
| --- | --- | --- | --- |
| `packages/frontend/src/app/deliveries/components/IssueDeliveryChallanModal.tsx` | `59d32bdfded672afb1226163aa1c7354dcadc7b8` | `afcbd9fda420edd6b77bf95fd2f744a352c296b4` | Remove unrelated `Pay Rent Now` error-banner action and dead props |
| `packages/frontend/src/app/deliveries/components/IssueDeliveryChallanPanel.tsx` | `8f5d3e5be9a231e9b73e55a68f89b044cc87421f` | `22f1cd02d778605529d6e8a915c776d052c4b5ec` | Remove dead `onPayRent`, `canPayRent`, and `rentPaidTick` pass-through |
| `packages/frontend/src/app/deliveries/components/__tests__/DeliveryStandardSbFields.unclassified.test.ts` | `7ec73994c67c2838e968192d2595d5705a4933a9` | `72b49cb5451406bc4eb189fbc40fddc67294e4e2` | Add 4-bucket Unclassified, Hybrid, and Dual-Section regression tests |
| `packages/frontend/src/app/deliveries/components/deliveryBagComposition.helper.ts` | `c2264ff9849ace7ab15ddd9e0f6033f5fdfbf0d2` | `1795af065ed2cd9d713166659462761b8d65d3be` | Use `sumGrnAvailableBags(summary)` for `availableTotal` |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts` | `38248f76eed4963db85c4cbc50adb5ba5ea0358a` | `74e5bf6824a9358f9e4bd19a75325e632c734282` | Use `sumGrnAvailableBags` for `availableStock` & `totalAvail`; keep true per-side counts |
| `packages/frontend/src/app/deliveries/hooks/deliveryFormLoader.helper.ts` | `fd72721546d890bbc94593dcf718fe72af7b9506` | `36ae65ea907eb36ffbb48f15b0bf076d843f23da` | Keep `availableSmall` / `availableBig` at exact ledger counts |
| `packages/frontend/src/app/deliveries/hooks/eligibleGrn.helper.ts` | `0cdb273cc2754e90cf1487606b2a1a1eda227f81` | `852bf1a2f392fda0861b84225409cb6378e4c943` | Add `sumGrnAvailableBags` delegating to `@cold-storage/contracts` `sumLedgerBuckets` |
| `packages/frontend/src/app/deliveries/hooks/useDeliveriesPageController.ts` | `c3d4d12c0a7450b6550541ea63c316e987d023eb` | `90cd91c1b9c7ba8562685b61045f103c62a78860` | Remove dead `rentPaidTick` state while preserving `handleCollectRent` |
| `packages/frontend/src/app/deliveries/page.tsx` | `f697eb385062902c6503a50df38eaace1ef24335` | `ee3359ffce5d439ec851d047abf3d0e87dbf636c` | Remove dead `onPayRent`, `rentPaidTick`, and `canPayRent` props from panel |
