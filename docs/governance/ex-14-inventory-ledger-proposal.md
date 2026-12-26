# EX-14 — Permanent Four-Bucket Inventory Ledger, Rent Extension Financial Guard & Active Net Rent Consolidation

Branch `fix/inventory-ledger-unclassified-composition` · Base commit `ceb7cccc` · Patch [`docs/governance/ex-14-inventory-ledger.patch`](./ex-14-inventory-ledger.patch)

**Status: Governance proposal submitted for owner review.** No locked application files or `scripts/governance-pr-outward-lock.cjs` have been modified on the branch. Activation requires explicit owner approval of the scoped `EX-14` transitions below under `.agents/rules/seasonal-hamali-accounting-lock.md` §4.

## 1. Purpose & Business Justification

1. **Four-Bucket Inventory Ledger (`InventoryTransactionModel` & `@cold-storage/contracts`):**
   - Previously, `InventoryTransaction` only persisted `smallQuantity` and `bigQuantity`. Unclassified inward bags (`isCompositionVerified: false`) and unsplit `Hybrid` lots were stored inside `smallQuantity`, causing outward split deliveries (e.g. `75 unclassified -> 2 Small + 3 Big -> 15 Small + 15 Big`) to misrepresent ledger buckets and risk cross-pool inconsistencies.
   - Adds `hybridQuantity` (`min: 0, default: 0`) and `unclassifiedQuantity` (`min: 0, default: 0`) alongside `smallQuantity` and `bigQuantity`, with a single canonical SSOT helper `sumLedgerBuckets` in `packages/contracts/src/inventory.ts` and aggregated polarity/balance derivation in `ledger-polarity.ts`, `ledger-balance.ts`, and `ledger-balance-asof.ts`.
   - Preserves Total Bags–only inward, actual delivered outward composition on `DeliveryChallan` (and `DeliveryChallan` split in `grn-movement-history.ts`), and keeps the remaining 40 bags in `unclassifiedQuantity` without assuming composition.
2. **Rent Extension Financial Safety (`RentExtensionService`):**
   - External production consumers of `POST /rent/extensions/finalize` and `PATCH /rent/extensions/:id/override` cannot be ruled out from repository history alone, so both endpoints and historical `RentExtension` records/read paths are preserved.
   - Adds a defensive `canCalculateAuthoritativeRent` check inside `RentExtensionService.finalizeExtension` (with `isCompositionVerified` support) so unclassified stock with differential Small/Big rates rejects extension finalization rather than generating zero-value or assumed rent obligations, while leaving subscription continuation (`Seasonal` / `Seasonal_3M` / `Monthly`) and actual Outward, Merge, Transfer, and Sorting billing untouched.
3. **Active Net Rent (`activeNetRent`) Read-Only Projection:**
   - Consolidates projection guards through `canCalculateAuthoritativeRent` and `resolveActiveStorageRent` so unclassified lots with differential rates return `null` (unavailable projection in UI) instead of displaying ₹0 or an assumed Small/Big rent amount, while strictly preserving `completedRentThrough` and existing settlement calculations.
   - Note: Immediate Merge/Transfer mutation responses still invoke `resolveActiveStorageRent` for compatibility with existing API response assertions, returning `null` for unverified differential-rate lots.

## 2. Exact Locked Transitions for Governance Review (11 Files)

All 11 locked files below match path patterns in `scripts/governance-pr-outward-lock.cjs` and require scoped `EX-14` transition entries once reviewed and approved:

| Locked Path | Before Blob (`ceb7cccc`) | After Blob (Patch) | Change Summary |
| --- | --- | --- | --- |
| `packages/contracts/src/inventory.ts` | `38f48e1310f4c0a53e6c3332fbe8ee1086167584` | `d3ba701e690ba34151085d42ad1ee0c84b10d0e4` | Add `LedgerBuckets`, `sumLedgerBuckets`, optional/defaulted `hybridQuantity` & `unclassifiedQuantity`, summary fields |
| `packages/contracts/src/bags.ts` | `a9dfefe3774bc3badf725c720998a23786b0dbaf` | `96151c5b38769c1cb839718aa3cedbf1b53405d8` | Add optional `isCompositionVerified` to `AuthoritativeRentCheckInput` |
| `packages/contracts/src/commodity-rate.ts` | `d5fa292a23cee3a3793adfa9fd3e2c96df2a6cb8` | `19624024d659fef91383715e091d339d69b9c043` | Add optional `snapshotTotalBags` to `calculatePeriodRent` / `resolvePeriodEffectiveRate` |
| `packages/backend/src/database/models/inventory-transaction.model.ts` | `be3e283875c1d032f37978c54129adad71378a91` | `74c580b7ea9d96a882cc3e670f84bcc0ecfc147f` | Add `hybridQuantity` & `unclassifiedQuantity` fields (`default: 0`); validate non-empty via `sumLedgerBuckets` |
| `packages/backend/src/modules/inventory/ledger-polarity.ts` | `3faf1e451b76d049d9461b53546b6e1ea4674c6e` | `254d439713de69973d645ca0296fc714c7727c1c` | Include `$hybridQuantity` and `$unclassifiedQuantity` in `ledgerBagQuantity`, `ledgerBagComposition`, and `ledgerSignedComposition` |
| `packages/backend/src/modules/inventory/ledger-balance.ts` | `89b34186da297920adbdb0ccd8d901405be2865b` | `b4fd424a45c4750c831a989b74631004e99fe5d1` | Extend `LedgerBalance`, `toBalance`, `SIGNED_SUM_STAGE`, and snapshot/batch readers with `hybridBags` & `unclassifiedBags` |
| `packages/backend/src/modules/inventory/ledger-balance-asof.ts` | `cfcc8749991d471969f28ed1c8389e3da3513cd5` | `dbc506c21f1f80a753566d0e9ebb6c921ab04d5d` | Project `hybrid` & `unclassified` buckets in `readLedgerBalanceAsOf` |
| `packages/backend/src/modules/delivery/handlers/delivery-validation.helper.ts` | `0ac1e3ec472c93955d64b0817a8473101f4ee677` | `1ec2a2bcf3938673ac9caddbb7e5b1d6ee1a9139` | Update `resolveSafeLedgerDrawdown` for 4 buckets (`unclassifiedQuantity` / `hybridQuantity` / legacy fallback) |
| `packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts` | `87075e4b42e2697b06dcd32fc24d1a2bb89a1625` | `187aba205bbfdf8385f59e699025437d04226403` | Pass `withdrawnTotal` & dispatch section to `resolveSafeLedgerDrawdown` and persist all 4 buckets |
| `packages/backend/src/modules/delivery/handlers/__tests__/delivery-validation.helper.test.ts` | `37ff359e755182de0004afb4b8511ab053331e42` | `b3738faa33371a664548473f13e835d949ccff13` | Unit tests for 4-bucket drawdown (`unclassified`, `hybrid`, segregated `S/B`, and legacy unmigrated pools) |
| `packages/backend/src/modules/rent/rent-extension.service.ts` | `0d4176d9ddb73ace7f133d70c6b0299d3fad98d9` | `dc0a21935892347306b1edb3d71c965497c20a7d` | Guard `finalizeExtension` with `canCalculateAuthoritativeRent` and pass `snapshotTotalBags` |

## 3. Coordinated Unlocked Changes Included in Patch (22 Files)

These non-locked files activate the writers, readers, active-rent nullification, chronological migration script, and tests together with the locked surface so writers cannot activate without 4-bucket readers:

- **Inward & Edit Writers:** `create-grn.handler.ts`, `grn-edit-bags.ts`, `grn-edit-persist.ts`, `grn-edit-bags.test.ts`
- **Internal Movements (Merge, Transfer, Repack):** `merge-grn.handler.ts`, `merge-source-move.helper.ts`, `merge-persistence.helper.ts`, `merge-grn-movement.helper.ts`, `repack-grn.handler.ts`, `repack-grn.rent.ts`, `transfer-ownership.helper.ts`, `transfer-repack-bill.helper.ts`, `movement-historical-rent.helper.ts`
- **Readers & Projections:** `inventory.mappers.ts`, `stock-summary.queries.ts`, `dashboard-queries.ts`, `dashboard-projections.ts`, `grn-tab-query.helper.ts`, `grn-movement-history.ts`, `grn.service.ts`
- **Migration Tooling & Integration Tests:** `packages/backend/src/scripts/migrate-inventory-ledger-buckets.ts`, `packages/backend/src/__tests__/inventory-ledger-4bucket.test.ts`

## 4. Migration, Backward Compatibility & Rollback Strategy

- **Zero-downtime read compatibility:** Readers (`ledger-polarity.ts`, `ledger-balance.ts`, `dashboard-projections.ts`, `grn-movement-history.ts`, `inventory.mappers.ts`) default `hybridQuantity` and `unclassifiedQuantity` to `0` (`$ifNull`) when reading legacy 2-bucket documents, and `resolveSafeLedgerDrawdown` retains its legacy `hasUnclassifiedGenesis` path until unmigrated rows are backfilled.
- **Chronological idempotent backfill (`migrate-inventory-ledger-buckets.ts`):**
  - Dry-run by default; requires `--apply` (plus `--allow-live` on `cold_storage`).
  - Replays each GRN's `InventoryTransaction` history chronologically (`createdAt ASC, _id ASC`), reclassifying only deterministically recoverable unverified `INWARD_PUTAWAY`/`OUTWARD_DELIVERY` chains and pure `Hybrid` chains.
  - Flags GRNs with missing genesis put-aways, internal movements on unverified origin stock, or negative intermediate balances as `ambiguous` and leaves them untouched.
  - Never recalculates or modifies bills, delivery challans, payments, cash memos, or rent extensions.
- **Backup & Rollback:** `--backup-file <path>` writes pre-change `{ id, smallQuantity, bigQuantity, hybridQuantity, unclassifiedQuantity }` snapshots before any write; `--rollback <path> --apply` restores exact prior bucket counts. Schema additive defaults (`default: 0`) remain safe under code rollback before migration runs.

## 5. Verification Evidence (Isolated Worktree + Test DB `cold_storage_test`)

Executed against the complete patch in an isolated temporary worktree against `origin/main` / `ceb7cccc`:

- `npm run type-check` (contracts build + contracts/backend/frontend `tsc --noEmit`): **PASS (0 errors)**
- `npm run lint` (`eslint . --max-warnings=0`): **PASS**
- `bash scripts/check-line-budget.sh`: **PASS** (`Total scanned: 1152 | Total baselined: 0`)
- Contracts suite (`@cold-storage/contracts`): **45/45 files, 409/409 tests PASS**. (Confirmed via `git grep "it(" origin/main -- packages/contracts/src/__tests__/`: `origin/main` (`088f5749`) contains 409 tests; zero tests were removed or skipped by EX-14.)
- Frontend unit suite (`@cold-storage/frontend`): **135/135 files, 935/935 tests PASS**
- Full Backend Regression & Real API (`supertest`) run (`MONGODB_TEST_URI=mongodb://127.0.0.1:27017/cold_storage_test`):
  - **218/223 files passed (1,218/1,225 tests PASS)**, including all **89/89 `supertest` Real API integration suites**, `e2e-rent-outward-lifecycle.test.ts` (**3/3**), `e2e-rent-movement-lifecycle.test.ts` (**2/2**), `inventory-ledger-4bucket.test.ts` (**1/1**), `subscription-movement-pricing.test.ts` (**24/24**), `rent-extension.service.test.ts` (**6/6**).
  - **5 legacy test files (7 assertions)** failed only because they assert pre-EX-14 2-bucket behavior:
    1. `bag-composition-lifecycle.test.ts` (asserts unverified inward `250` lands in `smallQuantity`).
    2. `delivery-sb-composition.test.ts` (asserts unsegregated remaining `60`/`40` bags stay in `smallBags` — note: filename matches lock pattern, so updating it in the application PR will either require a 1-file test transition or omitting `hybridBags`/`unclassifiedBags` keys when `0`).
    3. `inventory.service.test.ts` (`toEqual` missing `availableHybridBags: 0, availableUnclassifiedBags: 0`).
    4. `ledger-balance.test.ts` & `ledger-reconciliation.test.ts` (`toEqual` missing `hybridBags: 0, unclassifiedBags: 0`).
- **Chronological Migration Verification (`cold_storage_test` isolated fixture):**
  - Dry-run: `Pre-flight: recoverable=5, skipped=0, ambiguous=1`, left `tx-u-in` untouched (`smallQuantity: 75`).
  - Apply + `--backup-file`: `Applied 5 4-bucket updates` (`75` unclassified moved to `unclassifiedQuantity: 75`; outward `2S+3B` moved to `unclassifiedQuantity: 5`; Hybrid moved to `hybridQuantity`; ambiguous GRN `30` remained untouched in `smallQuantity: 30`).
  - Idempotency (second `--apply`): `Pre-flight: recoverable=0, skipped=5, ambiguous=1`.
  - Rollback (`--rollback <file> --apply`): `Rollback restored 5 ledger rows` (`tx-u-in` restored to `smallQuantity: 75`, `tx-u-d1` to `2S+3B`).

## 6. Acceptance Conditions Before Applying on Branch

1. Owner reviews [`ex-14-inventory-ledger-proposal.md`](./ex-14-inventory-ledger-proposal.md) and [`ex-14-inventory-ledger.patch`](./ex-14-inventory-ledger.patch) and merges the scoped `EX-14` governance PR updating `scripts/governance-pr-outward-lock.cjs`.
2. Before or alongside the follow-up application PR, reconcile the 5 legacy 2-bucket test files noted in §5 (and authorize `delivery-sb-composition.test.ts` if not resolved by preserving existing 3-key shape when `hybrid/unclassified === 0`).
3. Do not run `migrate-inventory-ledger-buckets.ts --apply --allow-live` on production until dry-run pre-flight counts and backups are separately reviewed and approved.
