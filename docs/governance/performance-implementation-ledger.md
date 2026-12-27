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
- **FAIL-4 (`ignoreUndefined` Audit & GRN Optional Fields — Audited Without Global DB Flip)**:
  - `packages/backend/src/database/connection.ts#L156-L176` (`connectionOptions`) does not enable Mongoose `ignoreUndefined: true` globally (`strictQuery: true` only). Several write handlers (`grn-edit-persist.ts`, `merge-grn.handler.ts`, `transfer-ownership.handler.ts`, `commodity-rate.service.ts`, plus locked delivery/rent modules) rely on current Mongoose update semantics, so flipping `ignoreUndefined: true` globally is deferred pending explicit owner approval. Inside Group 2's bypassed `bulkWrite` restore path (`hydrateBypassedSchemaDates`), `undefined` keys are stripped safely before persistence.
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
