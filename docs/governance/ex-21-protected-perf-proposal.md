# EX-21 — Protected Deliveries, Rent Summaries, Occupancy Report & Delivery Compound Index Optimization

Branch `perf/application-wide-stability` (above `origin/main` `d7946f2c`) · Exception Request Base `d7946f2c` (`matchMain=true` across all 17 locked files)

Narrowly scoped governance exception proposal for **Phase 3 (Protected Deliveries)**, **Phase 4 (Rent Summaries & Occupancy Report)**, and **Phase 5 (Protected Indexes)** per Section 13 of the P0 Application-Wide Performance Stabilization scope. **Zero protected files have been modified; implementation remains on HOLD pending explicit owner approval and governance transition authorization.**

---

## 1. Applicable Governance Locks & Invariants Preserved

- **Governance Locks Triggered**:
  - `scripts/governance-pr-outward-lock.cjs`: locks `packages/frontend/src/app/deliveries/`, GRN/Rent paths matching `(outward|gatepass|deliver(y|ies)|rentBillingCharges|rentStorageBreakdown|challan)`, `modules/delivery/`, `routes/delivery*`, `common/occupancy-rent`, `rent/{rent.service,rent.repository,rent-summary}`, `models/delivery-challan.model.`, `indexes.`, `packages/contracts/src/rent.`, and tests under `__tests__/` or `e2e/` matching `(outward|delivery|gate-?pass|seasonal-periods|hamali)`.
  - `scripts/check-seasonal-hamali-lock.sh`: protects `packages/contracts/src/seasonal-periods.ts` and `create-delivery.handler.ts` (**zero changes proposed** to either file — both stay 100% byte-identical, so `check-seasonal-hamali-lock.sh` passes without `CONFIRM_UNLOCK_HAMALI_2026` once `governance-pr-outward-lock.cjs` authorizes `EX-21`).
- **Expected Business Logic Impact**: **NONE** — strictly read-path query consolidation, request-scoped reconciliation reuse, server-side pagination, lazy modal loading, and index alignment. All rent rules, Seasonal/Hybrid pricing, First-Eligible Hamali, Physical Outward eligibility, zero-stock exclusion, Loan Hold gates, bills, payments, receipts, stock balances, and historical records remain identical (verified by mandatory parity tests below).

---

## 2. Verified Architectural Defects & Minimum Necessary Corrections

1. **Phase 3 — Protected Deliveries (`GET /deliveries?tab=ACTIVE` & Issue Delivery)**:
   - *Verified Defect*: At 2,000 GRNs, `GET /deliveries?billScope=OUTWARD&page=1&limit=20&tab=ACTIVE` runs `28` DB queries (`p50 345.4ms` @ `c=1`; `p50 15,029.6ms`, `evLoopMax 1,288.7ms`, `RSS 2,068MB` @ `c=25`) due to full-facility unpaginated `DeliveryChallan` loading, duplicate GRN/payment/challan/ledger reads inside `enrichDeliveryChallans` and `delivery.queries.ts`, repeated FIFO reconciliation across the facility instead of current-page slices where parity allows, eager loading of `DeliveryPageModals`, repeated commodity rate / un-debounced UI fetches, and uncached `GrnOutwardDetailsTable` reads.
   - *Minimum Correction*: Reuse request-scoped GRN/ledger/payment lookups inside `delivery.queries.ts` & `delivery-summary.helper.ts`, push safe derived-parity filters earlier in `delivery-filter.helper.ts`, enforce shared `deliveryListResponseSchema.parse(...)` in `delivery.routes.ts`, lazy-load modals in `DeliveryPageModals.tsx`, debounce/deduplicate lookups in `useDeliveries.ts` & `deliveryFormLoader.helper.ts`, and reuse `fetchCachedJson` (`DETAIL_CACHE_TTL_MS`) in `GrnOutwardDetailsTable.tsx`. Never create a second reconciliation engine or paginate before derived status filters without proven parity.
2. **Phase 4 — Protected Rent Summaries & Occupancy Report**:
   - *Verified Defect*: At 2,000 GRNs, `GET /rent/summaries` returns a `3.22 MB` unpaginated payload (`p50 712ms` @ `c=1`, `1,721.7ms` @ `c=5`, `RSS 2,194MB`), and `GET /rent/occupancy-report` runs `p50 488.5ms / p95 826.3ms` (`2.14 MB` payload).
   - *Minimum Correction*: Add backward-compatible optional pagination/lightweight list projection via `@cold-storage/contracts` `rent.ts` while preserving complete facility-wide KPI totals, full historical exports, and existing detail endpoints (`rent.routes.ts`, `rent.service.ts`, `rent.repository.ts`, `rent-summary.helper.ts`); push safe facility/filter predicates in `occupancy-rent.ts` without dropping opening balances or prior movements; reuse preloaded row/deliveries context in `useRentData.ts`, `useGrnDeliveries.ts`, and `RentOutwardHistoryTab.tsx`.
3. **Phase 5 — Protected Compound Indexes**:
   - *Verified Defect*: Live Atlas `explain("executionStats")` on `Delivery list active` (`{ facilityId, billScope: 'OUTWARD' }`, sort `{ date: -1, createdAt: -1 }`) fell back to `facilityId_1` + blocking `SORT` (`34/34` docs examined for `7` returned).
   - *Minimum Correction*: Add `{ facilityId: 1, billScope: 1, date: -1, createdAt: -1 }` to `delivery-challan.model.ts` and register/verify in `indexes.ts` (separate DBA approval required before live Atlas index creation or dropping any of the `29` extra indexes / `2` `0`-doc legacy collections found in audit).

---

## 3. Exact Locked Files (`17`) & Unlocked Companion Scope (`2`) (`Before` Blobs Verified Against `origin/main` `d7946f2c`)

*(Every file matched by `scripts/governance-pr-outward-lock.cjs` requires an exact `[before, after]` 40-char Git blob SHA pair in `ex21PrTransitions` and `scripts/__tests__/outward-exception.test.mjs` once candidate patches are authored under owner authorization.)*

### 3.1 Hard-Locked Production, Model & Contract Files (`17`)

| Phase | Protected Path | Before Blob (`d7946f2c` / `HEAD`) | Proposed Change Summary |
|---|---|---|---|
| Phase 3 | `packages/backend/src/modules/delivery/queries/delivery.queries.ts` | `0691bd6f8b6aeaacb41e91ac52a3c15eb2d2af99` | Consolidate facility queries, eliminate duplicate reads & reconciliation |
| Phase 3 | `packages/backend/src/modules/delivery/queries/delivery-filter.helper.ts` | `5ba728abfc2856147661c38d697f884267699c35` | Safe query/predicate narrowing preserving derived status parity |
| Phase 3 | `packages/backend/src/modules/delivery/queries/delivery-summary.helper.ts` | `2f617f02ce384de1e4a3763f54edbe1dd7d6d4c3` | Single-pass request-scoped delivery summary assembly |
| Phase 3 | `packages/backend/src/routes/delivery.routes.ts` | `93bbdd0d32aeed4d1244f7c22e9922bb654df191` | Enforce Zod response `.parse()` symmetry & compatible pagination query params |
| Phase 3 | `packages/frontend/src/app/deliveries/hooks/useDeliveries.ts` | `fd35d3a7bdc8bffd8cd6ece1fa1947ccd215bfc2` | Avoid redundant GRN tab-count scans, debounce search, wire request guard |
| Phase 3 | `packages/frontend/src/app/deliveries/hooks/deliveryFormLoader.helper.ts` | `36ae65ea907eb36ffbb48f15b0bf076d843f23da` | Reuse cached `/api/commodities` & rate lookups when opening Issue Delivery |
| Phase 3 | `packages/frontend/src/app/deliveries/components/DeliveryPageModals.tsx` | `e5ad4dfc43c7e8ea2193468e73726f17e9a56ded` | Lazy-load heavy Delivery modals via `next/dynamic(..., { ssr: false })` |
| Phase 3 | `packages/frontend/src/app/grns/components/GrnOutwardDetailsTable.tsx` | `382db7d2219345779514db43e4de8a38b5cc3274` | Switch GRN outward deliveries table read to `fetchCachedJson` (`30s` TTL) |
| Phase 4 | `packages/contracts/src/rent.ts` | `9e050a301c4bbf88c1f3a3fa1fcca520479300a2` | Compatible optional server-side pagination schema for rent summaries |
| Phase 4 | `packages/backend/src/modules/rent/rent.service.ts` | `150314bf45f987bbb9298b184fab0a0a3281f49a` | Paginated summary list + preserved facility KPI totals; context reuse |
| Phase 4 | `packages/backend/src/modules/rent/rent.repository.ts` | `fa9ebadc6b28cae61f90ee594dbe99b120682876` | Consolidate duplicate challan/payment lookups with projection narrowing |
| Phase 4 | `packages/backend/src/modules/rent/rent-summary.helper.ts` | `52df93745af6b31d2b7321de1d5126bbe24c348e` | Shared lightweight row mapping vs full detail projection |
| Phase 4 | `packages/backend/src/modules/common/occupancy-rent.ts` | `ff2fc0f263a09ea9c7b3d4a52953fab89619110c` | Safe pre-filtering without dropping opening balances or prior movements |
| Phase 4 | `packages/frontend/src/app/rent/hooks/useGrnDeliveries.ts` | `cc3b6f7ab1c5a4b8e60f3fad1d81fbe801bb4362` | Coalesce duplicate per-GRN delivery history fetches via `fetchCachedJson` |
| Phase 4 | `packages/frontend/src/app/rent/components/RentOutwardHistoryTab.tsx` | `b31be1f6aacce7d846f3a1b9ca41b51480eef325` | Reuse preloaded challans/payment state instead of duplicate child fetch |
| Phase 5 | `packages/backend/src/database/models/delivery-challan.model.ts` | `37b9203443af38c88d5f348ecadf4973af04878c` | Add `{ facilityId: 1, billScope: 1, date: -1, createdAt: -1 }` compound index |
| Phase 5 | `packages/backend/src/database/indexes.ts` | `ea6b8b21c2ff46a0b060c9f438e08d7fe633eda8` | Register verified index expectations for `DeliveryChallan` |

### 3.2 Unlocked Companion & Conditional Locked Scope

- **Unlocked Companion Files (`2` — excluded from `ex21PrTransitions` lock map, reviewed together in Phase 4)**:
  - `packages/backend/src/routes/rent.routes.ts` (`559b862f6ca8e66b316c747fce464e222a76f4d3`) — compatible query validation & `.parse()` response symmetry.
  - `packages/frontend/src/app/rent/hooks/useRentData.ts` (`f130cd1b77af2e90dd566740aee6c0484b1ce595`) — server-paginated summaries consumption preserving KPI totals & exports.
- **Conditional Locked Candidates (add exact `[before, after]` pairs to `ex21PrTransitions` only if modified during authorized Phases 3–4)**:
  - `packages/contracts/src/delivery.ts` (`10cca2725d4ccebe4fd2b332d406bcba1b5b689d`) — if `deliveryListResponseSchema` / pagination fields require contract adjustment.
  - `packages/backend/src/modules/delivery/handlers/delivery-settlement-reconciliation.helper.ts` (`1dddfdfd0dae0b9c850dca0d919b2d556518caae`) — if reconciliation helpers are reused per-request without altering financial logic.
  - Parity/regression test files under `__tests__/` or `e2e/` whose filenames match `(?:outward|delivery|gate-?pass|seasonal-periods|hamali)` (e.g., if `delivery-gatepass-outward-rent.test.ts` or new delivery parity tests are added).

---

## 4. Approval Workflow, Verification & Retirement Plan

1. **Two-Step Governance & Pinning Workflow**:
   - **Step A (Current State)**: Owner approves the `EX-21` scope above and grants authorization to draft the Phase 3–5 implementation candidate on `perf/application-wide-stability` (no live DB index drops/creations, no production deploy).
   - **Step B (Exact SHA Pinning Before Push/PR)**: Once Phase 3–5 edits are finalized and locally verified, pin the exact verified `[before, after]` 40-char blob SHA pairs inside `scripts/governance-pr-outward-lock.cjs` (`ex21PrTransitions`, `EX21_EXPIRY`), `scripts/__tests__/outward-exception.test.mjs`, and `docs/governance/exception-approvals.md` (`chore/authorize-ex21-perf-stabilization` -> owner review) so `npm run hygiene` (28/28) and `node scripts/governance-pr-outward-lock.cjs` pass without weakening any lock.
2. **Financial & Inventory Parity Suite (Must Pass Before Merge)**:
   - Backend: `grn-calendar-rent.test.ts`, `delivery-gatepass-outward-rent.test.ts`, `grn-consolidated-rent-settlement.test.ts`, `pr-b3-delivery-reconciliation-and-receipts.test.ts`, `pr-b1-transfer-challan-accounting.test.ts`, `centralized-hamali-hybrid-billing-regression.test.ts`, `merge-target-completed-period-repack.test.ts`, `perf-index-and-regression-guards.test.ts`.
   - Contracts & Frontend: full `packages/contracts` (`46` files) & `packages/frontend` (`138` files, including `deliveryRent.parity.test.ts`, `eligibleGrn.helper.test.ts`, `rentTableRows.helper.test.ts`).
   - Isolated `explain("executionStats")` confirming `Delivery list active` uses `IXSCAN` on `{ facilityId: 1, billScope: 1, date: -1, createdAt: -1 }` with zero blocking `SORT`, plus `2,000` & `10,000` GRN load benchmarks (`c=1, 5, 10, 25`).
3. **Exception Retirement Plan**:
   - Immediately after the authorized `EX-21` implementation merges to `main`, open a dedicated retirement commit/PR (`chore/retire-ex21-perf-exception`) marking `EX-21` **RETIRED / Consumed** in `docs/governance/exception-approvals.md`, removing `ex21PrTransitions` from `scripts/governance-pr-outward-lock.cjs`, and running `npm run hygiene` to verify all locked files are restored under full permanent lock protection.
