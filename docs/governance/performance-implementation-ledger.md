# ColdStorage — Performance Implementation Ledger

**Status**: `PLAN PREPARED` / `AWAITING OWNER APPROVAL`  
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

### 2.2 Verification Blockers (Preventing Live Phase 00 Baseline Completion)
1. **No live production telemetry/credentials in workspace**: `vercel` and `render` CLIs are not authenticated locally, and sandboxed network access is blocked (`EPERM`), so live Render HTTP logs, CPU/memory/event-loop lag, cold-start durations, and Vercel proxy timings cannot be observed yet.
2. **No live MongoDB Atlas `explain()` / profiler access**: Production `cold_storage` Atlas cluster query plans, collection sizes, and connection pool saturation metrics are inaccessible without read-only credentials/exports.
3. **No backend request-timing telemetry in source**: `packages/backend/src/app.ts` and `index.ts` do not yet emit `Server-Timing` or structured per-route/DB/event-loop-lag baselines.

---

## 3. Grouped Implementation Plan (Pending Owner Approval)

| Group / Branch | Lock Scope | Phases Included (Focused Commits) | Status |
|---|---|---|---|
| **Group 0**: `chore/perf-baselines-observability` | Unlocked | **Phase 00**: Lightweight `Server-Timing`, request/DB duration & event-loop-lag telemetry + local isolated baseline capture | `COMPLETED (LOCAL) — LIVE PROD BLOCKED` |
| **Group 1**: `perf/core-read-paths-and-frontend-caching` | Unlocked | **Phase 1A**: GRN search/validation `includeCounts` opt-out, `grn.service` ledger reuse, `getGroupById` & `grn-deps` cleanup<br>**Phase 1B**: Role cache removing `$lookup` per request, auth double rate-limiter removal, `keepAliveTimeout`/`headersTimeout`, `/api/health` index check cache<br>**Phase 1C**: Unlocked model compound indexes (`InternalMovement`, `Customer`, `AuditLog`), `.lean()` hot reads, remove `internal-movement` JS double-sort<br>**Phase 1D**: `GlobalGrnSearch`/`useLiveGrnValidation` callers, `api-cache.ts` `inFlight` invalidation fix, `FacilityContext` early seed, `contracts` subpath exports, `useMemo` `DataTable` columns, `next/dynamic` on unlocked modals | `AWAITING OWNER APPROVAL` |
| **Group 2**: `perf/backup-streaming-and-import-resilience` | Unlocked | **Phase 2A**: Streaming/chunked backup collection & non-blocking encryption + `BackupLog` index & `getBackupStatus` parallelization<br>**Phase 2B**: Bulk import/restore throughput (`bulkWrite`/batching) preserving exact row validation & transaction invariants | `AWAITING OWNER APPROVAL` |
| **Group 3**: `perf/protected-deliveries-rent-and-db-indexes` | **Protected** (`governance-pr-outward-lock.cjs` / `EX-*` + `CONFIRM_UNLOCK_HAMALI_2026` review) | **Phase 3A**: Locked model compound indexes (`DeliveryChallan`, `RentPayment` sort alignment), bounded `.maxTimeMS()` for reads, `document.service` `Promise.all`<br>**Phase 3B**: `useDeliveries` debounce, `DeliveryPageModals` `next/dynamic`, remove duplicate `enrichDeliveryChallans` queries/reconciliation, deduplicate `resolveOutwardLifecycleContext`<br>**Phase 3C**: `/rent/summaries` server pagination + KPI totals, `RentOutwardHistoryTab` prop reuse, cached rates in `deliveryFormLoader` | `HOLD — SEPARATE APPROVAL REQUIRED` |

---

## 4. Completed Phases & Commits

| Group | Phase | Branch | Commit SHA | Summary | Targeted Verification |
|---|---|---|---|---|---|
| Group 0 | Governance | `chore/perf-baselines-observability` | `1edfc460` | Adopt grouped PR strategy & initialize ledger | `npm run hygiene` PASS (22/22) |
| Group 0 | Phase 00 | `chore/perf-baselines-observability` | _pending commit_ | Add `Server-Timing` + Mongo command timing + event-loop monitor & capture local baselines | `observability.test.ts` (3/3), `connectivity-and-guards.test.ts` (8/8), `type-check`, `lint`, `hygiene` PASS |

---

## 5. Test & Governance Evidence Log

| Date | Scope | Command / Check | Result | Notes |
|---|---|---|---|---|
| 2026-12-26 | Governance & Ledger setup | `npm run hygiene` | `PASS` (22/22 governance tests, 0 line-budget exceptions) | Verified after final governance/ledger update |

---

## 6. Remaining Tasks & Next Session Resume Checklist

1. Obtain owner approval for **Group 0** (and live Render/Vercel/Atlas baseline exports or `Server-Timing` PR).
2. Execute Group 0 on branch `chore/perf-baselines-observability`, record measured P50/P95 & `explain()` numbers in §2/§4, and merge after owner acceptance.
3. Obtain owner approval for **Group 1** (`perf/core-read-paths-and-frontend-caching`) and execute Phases 1A–1D as focused commits.
4. Obtain owner approval for **Group 2** (`perf/backup-streaming-and-import-resilience`) and execute Phases 2A–2B.
5. Obtain separate explicit owner approval (`EX-*` / `CONFIRM_UNLOCK_HAMALI_2026`) for **Group 3** before touching any locked delivery/rent/model file.
