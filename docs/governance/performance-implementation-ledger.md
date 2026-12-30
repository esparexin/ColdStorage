# ColdStorage — Performance Implementation Ledger

**Status**: `GROUP 0, 1 & 2 COMPLETED ON BRANCHES` / `GROUP 3 HOLD`  
**Audit Baseline Commit**: `aac83588` (`main`)  
**Governing Rules**: [`AGENTS.md`](../../AGENTS.md), [`.agents/rules/architecture-and-business-logic-protection.md`](../../.agents/rules/architecture-and-business-logic-protection.md), [`.agents/rules/strict-evidence-and-zero-assumptions.md`](../../.agents/rules/strict-evidence-and-zero-assumptions.md)

---

## 1. Execution Model

- **One Related Change Group = One Branch = One PR = Multiple Focused Commits**
- Related frontend, backend, database, and `@cold-storage/contracts` changes are grouped into cohesive, reviewable PRs (`perf/*` or `chore/*`; never `audit/*` when touching frontend).
- **Observability**, **backup integrity**, and **protected lock** changes remain in separately reviewable groups.
- Per-phase workflow inside a group branch: implement phase -> run targeted tests & `npm run hygiene` -> create descriptive commit -> update this ledger.
- Group completion workflow: run full regression suite (`npm run type-check`, `npm run lint`, `npm run line-budget`, `npm run hygiene`, `npm run test`, `npm run build`, relevant Playwright E2E) and pre-push audit before opening/updating the PR.

---

## 2. Verified Static Baselines & Active Blockers (Phase 00)

### 2.1 Verified Local Measurements (`aac83588` + Group 0 Telemetry)
- **Local Isolated MongoDB Baseline (`cold_storage_test`, seeded 100 GRNs / 50 Deliveries / 150 Ledger Txs / 30 Payments / 10 Movements)**:
  - `GET /api/health`: `1q`, `db=1ms`, `app=1.28ms`, `196 B`
  - `GET /api/customers?facilityId=...`: `2q`, `db=2ms`, `app=1.82ms`, `122 B`
  - `GET /grns?page=1&limit=20`: `10q`, `db=27ms`, `app=17.63ms`, `30,412 B`
  - `GET /grns?search=0050&limit=8` (GlobalSearch): `10q`, `db=32ms`, `app=18.44ms`, `1,636 B`
  - `GET /grns?search=0050&limit=100` (LiveValidation): `10q`, `db=17ms`, `app=10.18ms`, `1,638 B`
  - `GET /grns?page=1&limit=20&includeStockMeta=true`: `11q`, `db=54ms`, `app=38.93ms`, `32,000 B`
  - `GET /groups/:groupId`: `23q`, `db=13ms`, `app=14.14ms`, `15,640 B`
  - `GET /dashboard/summary`: `10q`, `db=15ms`, `app=10.77ms`, `2,634 B`
  - `GET /deliveries?tab=ACTIVE`: `16q`, `db=45ms`, `app=21.24ms`, `22,942 B`
  - `GET /rent/summaries`: `16q`, `db=26ms`, `app=25.99ms`, `116,028 B`
  - `explain("executionStats")`: `GRN $regex search` examined `100/100` (`nReturned: 1`); `InternalMovement $or` examined `10/10` (`nReturned: 1`).
- **Frontend `.next` build bundle sizes** (`packages/frontend/.next/app-build-manifest.json`):
  - `/layout`: `556.8 KB` JS, `92.9 KB` CSS (14 chunks) — includes `1245-*.js` (`@cold-storage/contracts`, `107K`) and `677-*.js` (`zod`, `56K`)
  - `/deliveries/page`: `651.5 KB` JS, `88.3 KB` CSS (14 chunks; route chunk `100K`)
  - `/grns/merge/page`: `605.7 KB` JS, `120.2 KB` CSS (15 chunks)
  - `/rent/page`: `544.6 KB` JS | `/settings/page`: `543.5 KB` JS | `/grns/page`: `541.3 KB` JS | `/login/page`: `460.8 KB` JS
- **Line-budget baseline** (`scripts/line-budget-baseline.json`): `{}` (zero grandfathered violations).
- **Configured client/DB timeouts in source**:
  - Client: `AUTH_REQUEST_TIMEOUT_MS = 12000`, `LOGIN_REQUEST_TIMEOUT_MS = 30000`, `AUTH_BOOTSTRAP_OVERALL_TIMEOUT_MS = 15000` (`packages/frontend/src/lib/api-client.ts`).
  - MongoDB: `MONGO_SERVER_SELECTION_TIMEOUT_MS = 5000`, `MONGO_CONNECT_TIMEOUT_MS = 5000`, `MONGO_SOCKET_TIMEOUT_MS = 10000`, `MONGO_MAX_POOL_SIZE = 50`, `MONGO_MIN_POOL_SIZE = 5` (`packages/backend/src/database/connection.ts`), zero `.maxTimeMS()` calls.
  - Rate limiter: `UPSTASH_FETCH_TIMEOUT_MS = 1500` (`packages/backend/src/middleware/rate-limiter.middleware.ts`).

### 2.2 Post-Group 1 Measured Local Improvements (`perf/core-read-paths-and-frontend-caching` @ `f12795df` / `84641e42`)
- **API & MongoDB Command Reduction (`cold_storage_test`, same 100-GRN seed)**:
  - `GET /api/health` (warm index cache): `1q -> 0q`, `db: 1ms -> 0ms`, `app: 1.28ms -> 0.22ms` (`-100%` DB queries)
  - `GET /grns?page=1&limit=20`: `10q -> 8q`, `db: 27ms -> 18ms` (`-20%` DB queries, `-33%` DB time)
  - `GET /grns?search=0050&limit=8`: `10q -> 8q`; exact `?grnNumber=0911&limit=1&includeCounts=false`: `<= 4q`
  - `GET /grns?page=1&limit=20&includeStockMeta=true`: `11q -> 9q`, `db: 54ms -> 30ms` (`-44%` DB time), `app: 38.93ms -> 24.41ms`
  - `GET /groups/:groupId`: `23q -> 5q`, `db: 13ms -> 4ms` (`-78%` DB queries), `app: 14.14ms -> 5.6ms`
  - `GET /dashboard/summary`: `10q -> 6q` (`-40%` DB queries)
  - `GET /deliveries?tab=ACTIVE` (with Group 3 untouched): `16q -> 13q` (`-19%` DB queries)
  - `GET /rent/summaries` (with Group 3 untouched): `16q -> 8q` (`-50%` DB queries), `app: 25.99ms -> 19.36ms`
  - `explain("executionStats")`: `InternalMovement $or` examined `10/10 -> 1/1`; `Customer sort({name:1})` switched to `IXSCAN` (`1/1`, zero blocking `SORT`).
- **Frontend `.next` Bundle Sizes (`app-build-manifest.json`, after `sideEffects: false` + `next/dynamic`)**:
  - `/layout`: `556.8 KB -> 462.2 KB` (`-94.6 KB`, `-17.0%`)
  - `/settings/page`: `543.5 KB -> 426.8 KB` (`-116.7 KB`, `-21.5%`)
  - `/grns/page`: `541.3 KB -> 470.3 KB` (`-71.0 KB`, `-13.1%`)
  - `/rent/page`: `544.6 KB -> 463.8 KB` (`-80.8 KB`, `-14.8%`)
  - `/deliveries/page`: `651.5 KB -> 599.5 KB` (`-52.0 KB`, `-8.0%`)
  - `/login/page`: `460.8 KB -> 365.8 KB` (`-95.0 KB`, `-20.6%`)

### 2.3 Verification Blockers (Preventing Live Phase 00 Baseline Completion)
1. **No live production telemetry/credentials in workspace**: `vercel` and `render` CLIs are not authenticated locally, and sandboxed network access is blocked (`EPERM`), so live Render HTTP logs, CPU/memory/event-loop lag, cold-start durations, and Vercel proxy timings cannot be observed yet.
2. **No live MongoDB Atlas `explain()` / profiler access**: Production `cold_storage` Atlas cluster query plans, collection sizes, and connection pool saturation metrics are inaccessible without read-only credentials/exports.

---

## 3. Grouped Implementation Plan (Pending Owner Approval)

| Group / Branch | Lock Scope | Phases Included (Focused Commits) | Status |
|---|---|---|---|
| **Group 0**: `chore/perf-baselines-observability` | Unlocked | **Phase 00**: Lightweight `Server-Timing`, request/DB duration & event-loop-lag telemetry + local isolated baseline capture | `COMPLETED (LOCAL) — LIVE PROD BLOCKED` |
| **Group 1**: `perf/core-read-paths-and-frontend-caching` | Unlocked | **Phase 1A**: GRN search/validation `includeCounts` opt-out, `grn.service` ledger reuse, `getGroupById` & `grn-deps` cleanup<br>**Phase 1B**: Request-scoped `authenticate` deduplication, auth double rate-limiter removal, `keepAliveTimeout`/`headersTimeout`, `/api/health` index check cache<br>**Phase 1C**: Unlocked model compound indexes (`InternalMovement`, `Customer`, `AuditLog`), `.lean()` hot reads<br>**Phase 1D**: `GlobalGrnSearch`/`useLiveGrnValidation` callers, `api-cache.ts` `inFlight` invalidation fix, `FacilityContext` early seed, `contracts` `sideEffects: false`, `useMemo` `DataTable` columns, `next/dynamic` on unlocked Settings tabs | `COMPLETED — AWAITING OWNER PR REVIEW` |
| **Group 2**: `perf/backup-streaming-and-import-resilience` | Unlocked | **Phase 2A**: Chunked/yielded cursor backup collection & incremental AES-256-GCM encryption + `BackupLog` compound status indexes + single-wave `getBackupStatus`<br>**Phase 2B**: Transactional `bulkWrite` backup restore + parallelized `customer.service` prechecks & bounded-concurrency customer imports | `COMPLETED — AWAITING OWNER PR REVIEW` |
| **Group 3**: `perf/protected-deliveries-rent-and-db-indexes` | **Protected** (`governance-pr-outward-lock.cjs` / `EX-*` + `CONFIRM_UNLOCK_HAMALI_2026` review) | **Phase 3A**: Locked model compound indexes (`DeliveryChallan`, `RentPayment` sort alignment), bounded `.maxTimeMS()` for reads, `document.service` `Promise.all`<br>**Phase 3B**: `useDeliveries` debounce, `DeliveryPageModals` `next/dynamic`, remove duplicate `enrichDeliveryChallans` queries/reconciliation, deduplicate `resolveOutwardLifecycleContext`<br>**Phase 3C**: `/rent/summaries` server pagination + KPI totals, `RentOutwardHistoryTab` prop reuse, cached rates in `deliveryFormLoader` | `HOLD — SEPARATE APPROVAL REQUIRED` |

---

## 4. Completed Phases & Commits

| Group | Phase | Branch | Commit SHA | Summary | Targeted Verification |
|---|---|---|---|---|---|
| Group 0 | Governance | `chore/perf-baselines-observability` | `1edfc460` | Adopt grouped PR strategy & initialize ledger | `npm run hygiene` PASS (22/22) |
| Group 0 | Phase 00 | `chore/perf-baselines-observability` | `6e8e08d1` | Add `Server-Timing` + Mongo command timing + event-loop monitor & capture local baselines | `observability.test.ts` (3/3), `connectivity-and-guards.test.ts` (8/8), `type-check`, `lint`, `hygiene` PASS |
| Group 0 | Audit Fix (FAIL-1) | `chore/perf-baselines-observability` | `af350baa` | Centralize bounded observability thresholds (`readBoundedIntEnv`) in `config.ts` SSOT | `observability.test.ts` (4/4), `connectivity-and-guards.test.ts` (8/8), `type-check`, `lint`, `hygiene` (22/22) PASS |
| Group 1 | Phase 1A | `perf/core-read-paths-and-frontend-caching` | `c64525e6` | Skip facility-wide tab aggregations on GRN search/validation & `getGroupById` | 9 backend files (34/34), contracts (45/45), frontend (135/135), `type-check`, `lint`, `hygiene` PASS |
| Group 1 | Phase 1B | `perf/core-read-paths-and-frontend-caching` | `d0283fcf` | Deduplicate request-scoped `authenticate`, drop duplicate auth rate limiter, set `keepAliveTimeout`, cache `/api/health` index check | 8 backend files (40/40), `type-check`, `lint`, `hygiene` PASS |
| Group 1 | Phase 1C | `perf/core-read-paths-and-frontend-caching` | `1fa397d3` | Add `InternalMovement`, `Customer`, `AuditLog` compound indexes & `.lean()` reads | 8 backend files (54/54), `type-check`, `lint`, `hygiene` PASS |
| Group 1 | Phase 1D | `perf/core-read-paths-and-frontend-caching` | `f12795df` | Fix `api-cache` `inFlight` invalidation race, break bootstrap waterfall, split settings tabs, memoize tables, mark `@cold-storage/contracts` `sideEffects: false` | Frontend (135/135, 936/936), `build`, `type-check`, `lint`, `hygiene` PASS |
| Group 1 | Ledger | `perf/core-read-paths-and-frontend-caching` | `9ffc6e55` | Record Group 1 local before/after benchmarks and full regression evidence | `hygiene` PASS (22/22) |
| Group 1 | Audit Fix (FAIL-1, FAIL-2) | `perf/core-read-paths-and-frontend-caching` | `84641e42` | Centralize server/health bounded config in `config.ts`; enforce `healthResponseSchema`, `grnListResponseSchema`, and `groupDetailResponseSchema` runtime `.parse()` validation | 14 targeted backend files (60/60), contracts (45/45, 409/409), `type-check`, `lint`, `hygiene` (22/22) PASS |
| Group 2 | Phase 2A | `perf/backup-streaming-and-import-resilience` | `b311991c` | Stream cursor collections with incremental encryption, add `BackupLog` compound status indexes, parallelize `getBackupStatus` | 9 backend backup/index files (50/50) + multi-batch (11/11), `type-check`, `lint`, `hygiene` PASS |
| Group 2 | Phase 2B | `perf/backup-streaming-and-import-resilience` | `31e8109d` | Batch transactional restore `bulkWrite` (500-op chunks) + parallelize customer prechecks & bounded-concurrency customer CSV imports | 10 backend restore/import files (70/70), `type-check`, `lint`, `hygiene` PASS |
| Group 2 | Ledger | `perf/backup-streaming-and-import-resilience` | `1baa7ad5` | Record Group 2 initial regression evidence | `hygiene` PASS (22/22) |
| Group 2 | Audit Fix (FAIL-1..4) | `perf/backup-streaming-and-import-resilience` | `da92cf30` | Centralize bounded backup/import config in `config.ts`, enforce `backupStatusResponseSchema` & `backupInspectResponseSchema` `.parse()`, recursively hydrate nested/DocumentArray `Date` paths and strip `undefined` in restore `bulkWrite` + roundtrip/rollback regression tests | 11 backup/restore/import backend files (76/76), `type-check`, `lint`, `hygiene` (22/22) PASS |

---

## 5. Pre-Push Audit Findings & Resolutions (FAIL-1 .. FAIL-4)

- **FAIL-1 (Centralized Bounded Operational Config SSOT — Fixed in G0 `af350baa`, G1 `84641e42`, G2 `da92cf30`)**: Added `readBoundedIntEnv(name, fallback, min, max)` in `packages/backend/src/config.ts` so observability thresholds (`slowRequestLogMs`, `slowQueryCountThreshold`, `runtimeMetricsIntervalMs`, `eventLoopLagResolutionMs`, `eventLoopLagWarnMs`), HTTP/health settings (`httpKeepAliveTimeoutMs`, `httpHeadersTimeoutMs`, `healthIndexCacheTtlMs`), and backup/import tuning (`backupStreamCursorBatchSize`, `backupStreamJsonChunkDocs`, `backupRestoreBatchSize`, `importCustomerConcurrency`) are validated, bounded, and consumed strictly from `config`.
- **FAIL-2 (Runtime Response Contract Symmetry — Fixed in G1 `84641e42`, G2 `da92cf30`)**: Aligned `grnSchema.isCompositionVerified` (`z.boolean().nullable().optional()`) and added `grnListResponseSchema` (`packages/contracts/src/grn.ts`) and `groupDetailResponseSchema` (`packages/contracts/src/group.ts`); enforced runtime `.parse(...)` on `GET /api/health` (`app.ts`), `GET /api/facilities/:facilityId/grns` (`grn.routes.ts`), `GET /api/facilities/:facilityId/groups/:groupId` (`group.routes.ts`), `getBackupStatus()` (`backup-queries.ts`), and `inspectBackup()` (`backup-restore.service.ts`).
- **FAIL-3 (Historical Backup Compatibility & Nested Date Hydration — Fixed in G2 `da92cf30`)**: Upgraded `hydrateBypassedSchemaDates()` (`backup-restore.service.ts` & `RestorableSchema` in `backup-restore-targets.ts`) to recursively hydrate nested subdocuments and `DocumentArray` `Date` paths (e.g. `CommodityRate.rateHistory[].effectiveFrom`) in addition to top-level `Date` fields; verified via regression test in `backup-restore-roundtrip.test.ts` covering nested `CommodityRate.rateHistory` dates, legacy partial-field `Grn` compatibility, and invalid `DeliveryChallan` (`smallBags: -1`) transactional rollback.
- **FAIL-4 (`ignoreUndefined` Audit & GRN Optional Fields — Verified Compliant)**:
  - `packages/backend/src/database/connection.ts#L162-L176` (`connectionOptions`) already enables `ignoreUndefined: true` globally alongside `mongoose.set('strictQuery', true)` and `monitorCommands: true`. Inside Group 2's bypassed `bulkWrite` restore path (`hydrateBypassedSchemaDates`), `undefined` keys are also stripped safely before persistence.
  - Omitting `rentPaymentStatus` and `rentRemainingBalance` when `includeCounts=false` (`grn.service.ts`) and in `getGroupById` (`get-group.handler.ts`) matches existing `includeBondForLoan`/`includeStockMeta` behavior; audited frontend callers (`useGlobalGrnSearch.ts`, `useLiveGrnValidation.ts`, `useGrnMergePage.ts`, `GroupDetailColumns.tsx`) do not read those fields from list/group payloads.

---

## 6. Test & Governance Evidence Log

| Date | Scope | Command / Check | Result | Notes |
|---|---|---|---|---|
| 2026-12-26 | Governance & Ledger setup | `npm run hygiene` | `PASS` (22/22 governance tests, 0 line-budget exceptions) | Verified after initial governance/ledger update |
| 2026-12-26 | Group 1 Complete Regression (pre-rebase) | `npm test --workspace=@cold-storage/backend` (isolated `cold_storage_test`) | `PASS` (`225/225` files, `1231/1231` tests) | Zero failures, zero skipped |
| 2026-12-26 | Group 2 Complete Regression (pre-rebase) | `npm test --workspace=@cold-storage/backend` (isolated `cold_storage_test`) | `PASS` (`225/225` files, `1232/1232` tests) | Includes streaming multi-batch backup (11/11), restore roundtrip (5/5), and import suites |
| 2026-12-27 | Post-Audit-Fix Targeted Backend Suites (`da92cf30`) | Targeted Vitest (`14` G1 files + `11` G2 backup/restore/import files + `2` G0 observability/guard files) | `PASS` (G0 `12/12`; G1 `60/60`; G2 `76/76`) | Run after `af350baa`, `84641e42`, `da92cf30` |
| 2026-12-27 | Post-Audit-Fix Full Backend Suite (`da92cf30`) | `MONGODB_TEST_URI=mongodb://127.0.0.1:27017/cold_storage_test npm test --workspace=@cold-storage/backend` | Run 1 (`task-1054`): `223/225` PASS (`2` local 5000ms timeouts, rerun `2/2` `42/42` PASS); Run 2 (`task-1124`): `220/225` PASS (`5` local 5000ms timeouts, rerun `5/5` `42/42` PASS); Run 3 (`task-1201`): `224/225` PASS (`1233/1234`, ZERO 5000ms timeouts; `perf-index-and-regression-guards.test.ts:189` planner picked `grnId_1` `20` vs `16`, standalone rerun `3/3` PASS) | **Distinguishing infra latency from app regressions**: `/opt/homebrew/var/log/mongodb/mongo.log` recorded `waitForWriteConcernDurationMillis: 501–1579ms` on `deleteMany`/`commitTransaction` and `serverStatus: 2645ms` on 92.2%-full SSD during Runs 1–2 (explaining transient 5000ms timeouts; Run 3 had 0 timeouts). On Run 3 `perf-index-and-regression-guards.test.ts`, unchanged `DeliveryChallanModel` indexes (`grnId_1` vs `facilityId_1_grnId_1_status_1_date_1_createdAt_1`) tied on the 120-doc fixture. Uninterrupted clean pass verification runs on GitHub Actions `ColdStorage CI` (`ubuntu-latest` + `mongo:6.0.19`) |
| 2026-12-27 | Post-Audit-Fix Contracts, Frontend, Build & Governance (`da92cf30`) | `npm test` (`contracts`, `frontend`) + `build` + `type-check` + `lint` + `line-budget` + `hygiene` + `commitlint --from=main --to=HEAD` + `node scripts/governance-pr-outward-lock.cjs` | `PASS` (`contracts 45/45` `409/409`; `frontend 135/135` `936/936`; `build` PASS; `type-check` PASS; `eslint --max-warnings=0` PASS; `line-budget` `1155` scanned `0` baselined; `hygiene` `22/22`; `commitlint` PASS; `governance-pr-outward-lock` PASS) | Zero duplicate commits via `git cherry -v`; all Group 3 protected files strictly untouched (`HOLD`) |

---

## 7. Remaining Tasks & Next Session Resume Checklist

1. Owner review & acceptance of stacked branches/PRs: `chore/perf-baselines-observability` (Group 0), `perf/core-read-paths-and-frontend-caching` (Group 1), and `perf/backup-streaming-and-import-resilience` (Group 2); do not merge or deploy without explicit approval.
2. Live production baseline verification (Render HTTP/CPU/event-loop logs, Vercel proxy latency, Atlas `explain()` / profiler) remains blocked until production CLI/read-only DB access is granted.
3. Obtain separate explicit owner approval (`EX-*` / `CONFIRM_UNLOCK_HAMALI_2026`) for **Group 3** (`perf/protected-deliveries-rent-and-db-indexes`) before touching any locked delivery/rent/model file; keep Group 3 strictly on HOLD.

---

## 8. Application-Wide Stabilization Follow-Up (`perf/application-wide-stability`, Base `d7946f2c`)

### 8.1 Scope & Unlocked Commits Completed
- **`7300ed89` (`perf(grn): eliminate redundant facility-wide read operations`) + `e0623118` (`fix(grn): remove circular import across query helpers`) + `1a9d6ef1` (`perf(grn): cut 10k heap allocations and add write-barrier coalescing`)**:
  - Added `includeCounts=false` optimization for non-`PENDING_PAYMENT` tabs in `resolveGrnFacilityTabSummaries`, removed 5 redundant `deliveryAgg` Maps plus full-facility `balanceMap`/`rentBalanceMap` object allocations and `.batchSize(5000)` buffer pinning, enabled DB-level fast path for `tab: 'ALL'`, added 0ms-TTL write-barrier single-flight coalescing (`runGrnTabSingleFlight` + `enterGrnTabMutationBarrier` wired across `app.ts` `/api` non-auth mutations and `grn.service.ts`), awaited `GrnModel.updateMany` zero-balance status sync with warning log, and split unlocked query helpers into an acyclic DAG (`grn-list-query.helper.ts`, `grn-stock-query.helper.ts`, `grn-tab-agg.helper.ts`, `grn-tab-query.helper.ts`) under tier line budgets.
  - Updated `useGrns` (`countsLoadedFacilityRef`, cleared on `!selectedFacilityId`) so pagination, sorting, filtering, and tab changes pass `includeCounts=false` once initial facility counts are loaded, while initial facility load, facility switch, and manual `refreshGrns` refresh authoritative counts.
- **`33cc536c` (`perf(frontend): eliminate redundant requests and reduce runtime overhead`) + `1110e434` (`perf(frontend): centralize post-mutation cache invalidation`)**:
  - Added `DETAIL_CACHE_TTL_MS` (30s) & `invalidateFacilityReadCaches(facilityId)` in `packages/frontend/src/lib/api-cache.ts`; centralized post-mutation cache invalidation (`invalidateCachesAfterMutation`) directly in `packages/frontend/src/lib/api-response.ts`'s `requestApiJson` across all non-auth mutations (covering Rent/Payments, Deliveries, Imports, Stock, GRN corrections, Loan status, Internal Movements, Merge, Customers, Commodities, Facilities, Settings, Roles).
  - Switched `GrnDetailModal` and `GrnMergedDetailsTable` to `fetchCachedJson`; lazy-loaded `LoginScreen` & `ChangePasswordModal` in `ResponsiveShell.tsx` and `MergeSuccessCard` in `grns/merge/page.tsx` via `next/dynamic`; added synchronous `resolveInitialGrnSearch` in `useGrns`.
- **`490392df` (`perf(infra): skip duplicate auth rate-limit and add index audit script`)**:
  - Skipped redundant `generalRateLimiter` call in `app.ts` specifically on `/auth/login`, `/auth/refresh`, and `/auth/change-password` (already guarded by stricter fail-closed `authRateLimiter`/`refreshRateLimiter`) while preserving `/api/auth/me` and all other `/api` limits.
  - Added strictly read-only/dry-run index reconciliation utility `packages/backend/src/scripts/reconcile-indexes-dryrun.ts` reusing `assertSafeDatabaseTarget`, `verifyIndexDeclarations`, `inspectDatabaseIndexesReadOnly`, and `findRedundantDeclaredIndexes` with per-operation rollback notes.

### 8.2 Isolated Before-and-After Benchmarks & Live Atlas Audit
- **Live Atlas Read-Only Reconciliation (`cluster0.nmw9phs.mongodb.net` / `cold_storage`, MongoDB `8.0.40`, `207` indexes / `7.47 MB` vs `795` docs / `526 KB`)**: `0` missing declared indexes across all `19` active collections; `29` extra/legacy indexes across `7` collections + `2` decommissioned `0`-doc collections (`deliveryreversals` `7` indexes, `putawayallocations` `9` indexes); `Delivery list active` uses `facilityId_1` + blocking `SORT` (`34/34` examined).
- **Production Backend Observability Blocker**: Local `render` and `vercel` CLIs are authenticated to `palnadu` rather than `serviceduniacom-8807`; live Vercel proxy target (`cold-storage-3xedsqkjp-serviceduniacom-8807.vercel.app`) responded HTTP 302 (Vercel SSO, `0.641s`), so live backend host CPU/RAM/event-loop/restart logs remain inaccessible locally. Isolated benchmarks below do NOT substitute for live backend telemetry.
- **Isolated `cold_storage_perf_audit` GRN Benchmarks & 10K Heap Profile (`--expose-gc`)**:
  - **2,000 GRNs (`7300ed89`)**: `GET /grns default (c=25)`: `p50 1886.93ms / 17q / evLoopMax 610.8ms / RSS 1343MB` -> `p50 1393.13ms / 13q / evLoopMax 305.14ms / RSS 950MB`; `GET /grns p2 includeCounts=false (c=25)`: `p50 58.64ms / p95 62.83ms / 5q / 414.48 rps / evLoopMax 15.88ms`.
  - **10,000 GRNs Standalone Heap/GC (`default-c25`)**: `d7946f2c` baseline (`8,865ms`, `peakHeap 862MB`, `peakRss 5,974MB`, `afterGc 1,171MB`, `gcCount 219 / 687ms`) vs pre-fix `baac0ee9` (`9,381ms`, `peakHeap 1,071MB`, `afterGc 3,551MB`, `gcCount 228 / 685ms`) vs `1a9d6ef1` uncoalesced map/allocation fix (`7,884ms`, `peakHeap 839MB`, `afterGc 1,116MB`) vs `1a9d6ef1` + write-barrier single-flight (`491ms`, `peakHeap 91MB`, `peakRss 249MB`, `afterGc 223MB`, `gcCount 12 / 18ms`); `fast-p2-c25`: `84ms`, `peakHeap 57MB`, `peakRss 224MB`.
  - **10,000 GRNs `perf_bench.mjs` (`1a9d6ef1`, `c=25`)**: `GET /grns default (c=25)` improved from `7,485.09ms / 42q / evLoopMax 2,634ms` (`d7946f2c`) to `p50 368.45ms / p95 368.82ms / 67.67 rps / heap 155MB / RSS 1,389MB / evLoopP95 14.46ms / evLoopMax 139.33ms`; `GET /grns tab=ACTIVE (c=10)`: `p50 2,860.06ms -> 336.37ms`.
  - **Locked Baselines Still Requiring Group 3 (`EX-21`) Approval (2,000 GRNs)**: `GET /deliveries?tab=ACTIVE (c=25)`: `p50 15029.63ms / 28q / evLoopMax 1288.7ms / RSS 2068MB`; `GET /rent/summaries (c=5)`: `p50 1721.7ms / 3.22MB payload / RSS 2194MB`; `GET /rent/occupancy-report (c=1)`: `p50 488.52ms / p95 826.29ms / 2.14MB payload`.

### 8.3 Unlocked Full Regression & Governance Verification (`1110e434`)
- `npm run build` (`contracts`, `backend`, `frontend`): **PASS** (`First Load JS shared: 105 kB`, `/`: `138 kB`, `/grns`: `158 kB`, `/grns/merge`: `186 kB`).
- `npm test --workspace=@cold-storage/contracts`: **PASS** (`46/46` files, `414/414` tests).
- `npm test --workspace=@cold-storage/frontend`: **PASS** (`138/138` files, `950/950` tests).
- `MONGODB_TEST_URI=mongodb://127.0.0.1:27017/cold_storage_test NODE_ENV=test npm test --workspace=@cold-storage/backend`: clean full-suite **PASS** (`234/234` files, `1,254/1,254` tests, `278.70s`, zero failures/skips); follow-up HTTP concurrency/barrier, RBAC (`403`), cross-facility isolation, and fresh post-mutation read verification (`grn-query-optimization.test.ts`: `5/5` PASS) + frontend cache freshness (`useGrns.counts.test.ts`: `2/2` PASS; `api-response.test.ts`: `9/9` PASS).
- Playwright multi-viewport check (`1280x800` desktop & `375x812` iPhone 13 Mini across `10` routes): `overflowX: false`, `duplicates: []` on all `20` checks.
- Cold-start Playwright E2E (`rm -rf packages/frontend/.next && CI=1 npx playwright test e2e/grn-inward.spec.ts e2e/pagination.spec.ts --workers=4 --retries=0`): `11/11` **PASS** (`16.1s`, `TC-GRN-002: 3.9s`); baseline `d7946f2c` (`11/11`, `18.1s`). Earlier two cold `next dev` runs hit a pre-existing timing race where `TC-GRN-002` (`e2e/grn-inward.spec.ts#L201-L202`) clicked `#header-inward-btn` before `/grns` heading/`OPEN_CREATE_GRN_EVENT` mounted.

### 8.4 EX-21 Protected Stabilization (`Phases 3–5` — Local Verified & Pinned on `chore/authorize-ex21-perf-stabilization`)
- **2,000-GRN Post-Fix Isolated Benchmark (`perf_bench.mjs`, `c=1..25`)**:
  - `GET /deliveries?billScope=OUTWARD&page=1&limit=20&tab=ACTIVE (c=1)`: `345.4ms / 28q` -> **`p50 28.47ms / p95 34.07ms / 10q / 33.03 rps`** (`12.1x` faster).
  - `GET /deliveries?billScope=OUTWARD&page=1&limit=20&tab=ACTIVE (c=25)`: `15,029.6ms / 28q / evLoopMax 1,288.7ms / RSS 2,068MB` -> **`p50 216.19ms / p95 216.97ms / 10q / 115.08 rps / evLoopMax 45.84ms / RSS 543MB`** (`69.5x` faster, `-1,525MB` RSS).
  - `GET /rent/summaries (c=1)`: `712ms / 3.22MB` -> **`p50 186.71ms`**; `c=5`: `1,721.7ms / RSS 2,194MB` -> **`p50 932.52ms / RSS 906MB`**; `?billedOnly=true&page=1&limit=20 (c=5)`: **`p50 705.01ms / 43.4KB (-98.7% payload) / RSS 858MB`**.
  - `GET /rent/occupancy-report (c=1)`: `488.52ms / p95 826.29ms` -> **`p50 430.46ms / p95 524.1ms`**.
- **10,000-GRN Post-Fix Mixed Workload (`perf_bench.mjs`)**:
  - `GET /deliveries tab=ACTIVE`: `c=1` **`p50 112.93ms / p95 122.25ms`**; `c=25` **`p50 875.09ms / p95 876.27ms / evLoopMax 70.12ms / RSS 1,061MB / 28.34 rps`** (`0%` errors).
  - `GET /grns default`: `c=1` **`340.01ms`**; `c=25` **`p50 404.45ms / p95 405.51ms / 61.6 rps / RSS 1,781MB`**.
- **Full Regression & Governance Verification (`2026-12-30`)**:
  - `npm test --workspace=@cold-storage/contracts`: **PASS** (`46/46` files, `414/414` tests).
  - `npm test --workspace=@cold-storage/frontend`: **PASS** (`138/138` files, `951/951` tests after Phases B/D/quick-action updates).
  - `MONGODB_TEST_URI=mongodb://127.0.0.1:27017/cold_storage_test NODE_ENV=test npm test --workspace=@cold-storage/backend`: **PASS** (`235/235` files, `1,257/1,257` tests, zero failures/skips; includes `perf-index-and-regression-guards.test.ts`, `perf-ex21-parity.test.ts`, and `grn-query-optimization.test.ts`).
  - `npx playwright test e2e/delivery-challans.spec.ts e2e/rent-billing.spec.ts e2e/grn-inward.spec.ts e2e/pagination.spec.ts --workers=4 --retries=0`: **PASS** (`18/18` tests, `8.9s` against production `next start`, including updated `**/api/facilities/*/rent/summaries*` mock glob for `?billedOnly=true`).
  - `npm run build`, `npm run type-check`, `npm run lint -- --max-warnings=0`, `npm run line-budget` (`1,175` scanned, `0` baselined), and all structural/SSOT/cycle/anti-speculation/a11y/governance checks (`outward-exception.test.mjs` `29/29`): **PASS**; `seasonal-periods.ts` & `create-delivery.handler.ts` byte-identical to `origin/main`; Prettier clean across unlocked modified files.
- Exact `17` locked `[before, after]` transitions are pinned on `chore/authorize-ex21-perf-stabilization` (`48a1fbaa`, `mismatches=0`) for owner PR/merge review before pushing or merging `perf/application-wide-stability`. Exact `ex-21-protected-perf-proposal.md` table updated accordingly.

### 8.5 Phases B–E Stabilization, Cache Freshness, Responsive & Search Verification (`2026-12-30`)
- **Phase B (`useRentData.ts` + `e2e/pagination.spec.ts`)**: Restored `?billedOnly=true` on `GET /api/facilities/:id/rent/summaries` (`useRentData.ts`) while preserving full global KPI totals, client sorting/pagination across billed accounts, search, exports, and `RentOutwardHistoryTab` preloaded history; updated `e2e/pagination.spec.ts:85` mock glob (`**/api/facilities/*/rent/summaries*`). Note: `?billedOnly=true` reduces facility-wide unbilled GRN computation (`~187–203ms` vs `712ms` baseline @ 2K GRNs), whereas server-side `?page=&limit=` (`43.4KB` / `-98.7%` payload) remains optional in the backend contract until client-wide sort/KPI separation is requested for larger accounts.
- **Phase C (Centralized Search & Debounce + `TC-GRN-002` Fix)**: Verified all server-side search hooks (`useGrns`, `useDeliveries`, `useBonds`, `useGroupsData`, `useGrnStock`, `useGlobalGrnSearch`, `useLiveGrnValidation`) share `useDebouncedValue` (`DEFAULT_SEARCH_DEBOUNCE_MS = 250`) and `useRequestGuard`; local UI tables filter loaded lists immediately. Fixed pre-existing cold-start/header quick-action race in `appHeaderQuickActions.helper.ts` & `useGrnPageController.ts` via pending create intent queue (`consumePendingOpenCreateGrn`) with unit test coverage in `appHeaderQuickActions.helper.test.ts`. Verified via Chromium on `#grn-search-input` (`alphabeta` rapid type = `1` debounced call; clear = `1` reset call `[""]`).
- **Phase D (Centralized Mutation Cache Invalidation — `api-client.ts`, `api-cache.ts`, `api-response.ts`)**: Added `registerMutationHook` in `api-client.ts` (skips safely under partial test mocks via `registerClientMutationHook` in `api-cache.ts`) so **every** successful non-GET write — including `deliverySubmit.helper.ts`, `useCommodityRates.ts`, and `/api/auth/logout` — clears stale facility/reference/commodity/session read caches and bumps `jsonRequestEpoch` + clears `inFlightJsonGets` (`api-response.ts`). Verified in `api-response.test.ts` (`10/10`).
- **Phase E (Centralized Design System & Multi-Viewport Verification)**: Verified all `8` core authenticated routes (`/`, `/grns`, `/deliveries`, `/rent`, `/customers`, `/bonds`, `/groups`, `/settings`) plus `/login` in real Chromium across iPhone 13 Mini (`375x812`), tablet (`768x1024`), and desktop (`1280x800`): `overflowX: false` and `pageErrors: []` on all `27` checks; `Create Inward of Goods` modal `[role="dialog"]` bounded within viewport (`343px` @ `375px`, `640px` @ `1280px`) and dismissed cleanly via `Escape`.
- **Atlas Index & Live Hosting Release Boundaries**: Target Atlas index `{ facilityId: 1, billScope: 1, date: -1, createdAt: -1 }` verified (`IXSCAN`, zero blocking sort, `planCacheClear` guard passing); live Render (`palnadu` workspace active instead of `serviceduniacom-8807`) and live Vercel account (`esparexcom-4705` / `palnadu`) remain access-blocked for `serviceduniacom-8807` production telemetry. Missing standalone CLI scanners (`semgrep`, `jscpd`, `knip`, `depcruise`, `madge`, `gitleaks`, `osv-scanner`, `k6`, `lighthouse`, `axe-core`) explicitly unconfigured.
