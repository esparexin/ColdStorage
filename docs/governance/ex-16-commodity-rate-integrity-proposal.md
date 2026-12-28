# EX-16 — Commodity Rate Integrity, Genuine No-Op Versioning & Atomic Hamali Synchronization

Branch `fix/scope-1-commodity-rate-integrity` · Base commit `fe2773fb`

**Status: Governance proposal submitted for owner review.** No locked application files have been committed, and `scripts/governance-pr-outward-lock.cjs` / `docs/governance/exception-approvals.md` have **not** been modified on this branch. Activation requires explicit owner approval under `.agents/rules/seasonal-hamali-accounting-lock.md` §4 before landing `EX-16` on `main`. (Per repo governance rules, no redundant `.patch` file is retained in `docs/governance/`.)

## 1. Purpose & Business Justification (Scope 1 Only)

1. **Genuine No-Op on Unchanged Commodity Rate Saves (`commodity-rate-version.helper.ts`, `commodity-rate.service.ts`):**
   - Previously, `buildRateHistoryTransition()` fell back to `existing.createdAt` / `new Date()` when `effectiveFrom` or `hamaliSnapshot` was absent (`null`/`undefined`) on legacy unversioned rate rows, and `upsertRate` persisted a new `effectiveFrom` even when numeric rates were unchanged.
   - Fixes `isRateUpdateUnchanged()` and `buildRateHistoryTransition()` so unchanged rate saves (for both dated rows and legacy unversioned `effectiveFrom: null/undefined` rows) perform a true no-op: no DB write, no fabricated `effectiveFrom`, no `createdAt` backfill into `rateHistory`, no `updatedAt` mutation, and zero misleading audit log entries.
   - Removes the `existing.createdAt` fallback; unversioned legacy rows amended with new rates now transition cleanly without inventing synthetic historical intervals.
2. **Chronological Historical Versioning & Immutable Version IDs (`packages/contracts/src/commodity-rate.ts`, `commodity-rate-version.helper.ts`):**
   - Previously, `resolveCommodityRateAtDate()` sorted by `version` descending rather than `effectiveFrom` descending (Kolkata `ymd`), so inserting an earlier historical rate version could either renumber existing `version` numbers or fail chronological resolution.
   - Updates `resolveCommodityRateAtDate()` to sort chronologically by `effectiveFrom` Kolkata `ymd` descending (tie-broken by `version` descending), updates `buildRateHistoryTransition()` to splice out-of-order historical intervals chronologically without renumbering existing `version` IDs, and explicitly rejects duplicate boundary dates and inverted intervals.
   - Adds `null -> undefined` coercion preprocessing on optional date fields (`effectiveFrom`, `createdAt`, `updatedAt`) in `commodityRateSchema` so legacy MongoDB `null` values never coerce to `1970-01-01`.
3. **Transactional Atomicity, Optimistic Concurrency & Audit Logging (`commodity-rate.service.ts`):**
   - Wraps `upsertRate` and `upsertRateBatch` in MongoDB transactions (`runInTransaction`), using `upsertRateInSession` so a multi-row failure rolls back all rows atomically.
   - Enforces `expectedUpdatedAt` optimistic concurrency across `upsertCommodityRateSchema`, `upsertCommodityRateBatchSchema`, and `CommodityRateService` via `assertRateVersion` (and blocks HTTP updates via `requireExpectedUpdatedAt: true` when `expectedUpdatedAt` is omitted against existing rows).
   - Emits `SETTINGS_UPDATED` audit entries (`logCommodityAudit`) only when mutations actually occur, and validates returned entities via `commodityRateSchema.parse(...)` in the service layer (without redundant duplicate `Schema.parse` in `commodity.routes.ts`).
   - Updates `recordCommodityHamaliRevision()` to read active rate docs via `.lean()` (preventing Mongoose `default: Date.now` hydration on unversioned rows) and persist inside the caller transaction session.
4. **Physical Outward Lock Preservation:**
   - No Physical Outward delivery handlers, Seasonal/Monthly/Hybrid rent formulas, Hamali calculation rules, Inventory Ledger buckets, Loan holds, or settled financial records are altered.

## 2. Exact Locked Transitions for Governance Review (3 Files Only)

All 3 locked files below match path patterns in `scripts/governance-pr-outward-lock.cjs` and are strictly scoped to Scope 1:

| Locked Path | Before Blob (`fe2773fb`) | After Blob (Patch) | Change Summary |
| --- | --- | --- | --- |
| `packages/contracts/src/commodity-rate.ts` | `19624024d659fef91383715e091d339d69b9c043` | `c235eadda72872c14e22a40b2556ec8a2f48a9f6` | `optionalDateSchema` (`null -> undefined`), `expectedUpdatedAt` on upsert/batch schemas, chronological `resolveCommodityRateAtDate` sort |
| `packages/backend/src/modules/commodities/commodity-rate.service.ts` | `4e16ff7344c0ff62d6879c5bb8b97986f94ed15e` | `4a41f9ac21e8113e6a8a2c5eaa61968c8456a978` | Transactional `upsertRate` / `upsertRateBatch`, genuine no-op skip, `assertRateVersion` (`expectedUpdatedAt` + HTTP omitted-stamp guard), `logCommodityAudit`, `commodityRateSchema.parse` |
| `packages/backend/src/modules/commodities/commodity-rate-version.helper.ts` | `d214b5b3ba8763b5f36f1f5eefd1e20e20511ac0` | `7422b40ed3ef7b9e9eff0690ca408fc9ba2838a9` | `isRateUpdateUnchanged`, chronological splicing without renumbering, duplicate/inverted guard, no `createdAt` fallback, `.lean()` transactional `recordCommodityHamaliRevision`, shared `logCommodityAudit` |

### Exact `scripts/governance-pr-outward-lock.cjs` Candidate Transition Map

```js
// EX-16 — Scope 1 Commodity Rate Integrity, genuine no-op versioning & atomic Hamali sync (expires 2027-02-28T00:00:00Z).
const EX16_EXPIRY = Date.parse('2027-02-28T00:00:00Z');
const ex16PrTransitions = new Map([
  ['packages/contracts/src/commodity-rate.ts', ['19624024d659fef91383715e091d339d69b9c043', 'c235eadda72872c14e22a40b2556ec8a2f48a9f6']],
  ['packages/backend/src/modules/commodities/commodity-rate.service.ts', ['4e16ff7344c0ff62d6879c5bb8b97986f94ed15e', '4a41f9ac21e8113e6a8a2c5eaa61968c8456a978']],
  ['packages/backend/src/modules/commodities/commodity-rate-version.helper.ts', ['d214b5b3ba8763b5f36f1f5eefd1e20e20511ac0', '7422b40ed3ef7b9e9eff0690ca408fc9ba2838a9']],
]);
```

And in `lockedOutwardFiles(files, revisions)`:
- `&& !isPinnedTransition(file, revisions, EX16_EXPIRY, ex16PrTransitions)`

## 3. Coordinated Unlocked Changes Included in Patch (10 Files)

- **Backend DB, Commodity Service & Routes:**
  - `packages/backend/src/database/connection.ts` (`ignoreUndefined: true`)
  - `packages/backend/src/modules/commodities/commodity.service.ts` (transactional `updateCommodity` + `recordCommodityHamaliRevision`, no-op check, `logCommodityAudit`, `commoditySchema.parse`)
  - `packages/backend/src/routes/commodity.routes.ts` (passes `actorFromReq(req)`, forwards `expectedUpdatedAt` in `/rates/batch`, enables `requireExpectedUpdatedAt`, and relies on service-layer `Schema.parse` without duplicate route validation)
- **Frontend Price Controller Confirmation & Concurrency UI:**
  - `packages/frontend/src/app/commodities/components/commodityRates.helper.ts` (`hasRatesChanged`, `getLatestRateUpdatedAt`, `formatRateChangeSummary`)
  - `packages/frontend/src/app/commodities/hooks/useCommodityRates.ts` (sends optional `expectedUpdatedAt` on save)
  - `packages/frontend/src/app/commodities/components/CommodityRatesModal.tsx` (`No Changes` disabled state + `ConfirmDialog` delta preview + optimistic concurrency error surfacing)
- **Tests:**
  - `packages/contracts/src/__tests__/commodity-rate-versioning.test.ts`
  - `packages/backend/src/__tests__/commodity-rate-integrity.test.ts` (new, 5 tests)
  - `packages/frontend/src/app/commodities/components/__tests__/commodityRates.helper.test.ts`
  - `e2e/master-data.spec.ts` (`TC-MD-003` confirms the rate update dialog via `#confirm-rate-change-btn`)

## 4. Verification Evidence (Local Working Tree + Isolated `cold_storage_test` Replica Set)

- `npm run type-check`: **PASS**
- `npm run lint` (`eslint . --max-warnings=0`): **PASS**
- `npm run line-budget`: **PASS** (`Total scanned: 1156 | Total baselined: 0`, tier limits `100/150/150/200/250`)
- `npm run build` (`@cold-storage/contracts`, `@cold-storage/backend`, `@cold-storage/frontend`): **PASS**
- `@cold-storage/contracts` Vitest (`npm run test --workspace=@cold-storage/contracts`): **45/45 files, 410/410 tests PASS**
- `@cold-storage/frontend` Vitest (`npm run test --workspace=@cold-storage/frontend`): **135/135 files, 937/937 tests PASS**
- `@cold-storage/backend` full Vitest suite (`MONGODB_URI=mongodb://127.0.0.1:27017/cold_storage_test?replicaSet=rs0&directConnection=true`, `--testTimeout=15000`): **225/226 files (1237/1239 tests) PASS** (`commodity-rate-integrity.test.ts` **5/5**); the remaining 2 failures in `grn-calendar-rent.test.ts` (`15000ms`/`10000ms` timeouts) passed **36/36** on clean re-run (`--testTimeout=25000 --hookTimeout=25000`).
- Playwright (`./node_modules/.bin/playwright test`, mocked `/api/*` routes against `next dev`): **238/241 PASS** (`1` intentional `reporter-smoke.spec.ts` skip; 2 cold-start timeouts in `e2e/auth-rbac.spec.ts` passed **3/3** on re-run).
- Hygiene & Governance checks: **18/18** non-lock `scripts/check-*.sh` scripts PASS; **22/22** Node governance/SSOT tests PASS (`ssot-integrity.test.mjs`, `danger-governance.test.mjs`, `outward-exception.test.mjs`). `node scripts/governance-pr-outward-lock.cjs` blocks **only** the 3 authorized locked files above.

## 5. Rollback Strategy & Landing Sequence

### Rollback Strategy
- Before committing: revert branch changes (`git checkout -- .` / remove `commodity-rate-integrity.test.ts`).
- After merge: Scope 1 adds no destructive database migrations or irreversible schema changes; reverting the Scope 1 commit cleanly restores prior runtime behavior. Once `EX-16` is retired or expired in `scripts/governance-pr-outward-lock.cjs`, no residual lock unlock remains.

### Required Two-Step Landing Sequence (`BASE_SHA` Governance Requirement)
`governance-pr-outward-lock.cjs` validates PR transitions against `BASE_SHA...HEAD_SHA` on `main`. Therefore:
1. **Governance Exception PR (to `main`):** Owner approves `EX-16` and merges the narrow governance PR on `main` adding the 3-file `ex16PrTransitions` pin to `scripts/governance-pr-outward-lock.cjs`, row `EX-16` in `docs/governance/exception-approvals.md`, and `docs/governance/ex-16-commodity-rate-integrity-proposal.md`.
2. **Scope 1 Implementation PR (rebased on updated `main`):** Rebase/target `fix/scope-1-commodity-rate-integrity` onto the updated `main` (`BASE_SHA` includes `EX-16` AND retains the exact pre-change blobs for those 3 files!), commit Scope 1 changes (code + tests only), verify local `git diff` / `governance-pr-outward-lock.cjs` passes cleanly, open PR, wait for GitHub CI + DangerJS green, and merge.
3. **Retire `EX-16`:** Remove `EX16_EXPIRY` / `ex16PrTransitions` or let expiry lapse per `docs/governance/exception-approvals.md`.
