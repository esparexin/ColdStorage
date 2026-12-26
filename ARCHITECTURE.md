# ColdStorage — Living System Architecture & Single Source of Truth

**Status**: AUTHORITATIVE LIVING ARCHITECTURE  
**Entry Instructions**: [`AGENTS.md`](./AGENTS.md)  
**Governance & Business Protection SSOT**: [`.agents/rules/architecture-and-business-logic-protection.md`](./.agents/rules/architecture-and-business-logic-protection.md)  
**CI-Gated Architecture Locks**: [`docs/00-p0-lock.md`](./docs/00-p0-lock.md) (required by `.github/workflows/governance-health-check.yml`), [`docs/ui-backend-wiring-matrix.md`](./docs/ui-backend-wiring-matrix.md) & [`docs/architecture/inward-rent-delivery-grn-flow-audit.md`](./docs/architecture/inward-rent-delivery-grn-flow-audit.md) (checked by `scripts/check-endpoint-wiring.sh`).  
Historic audit snapshots under `docs/governance/` and `docs/architecture/` are superseded for architectural reference by this file; do not duplicate rules into new standalone docs.

---

## 1. Monorepo Topology & Technology Stack

ColdStorage is an npm workspaces monorepo (`package.json`, Node `>= 20`, TypeScript `^5.6.3`):

1. **`packages/contracts` (`@cold-storage/contracts`)**:
   - Canonical domain types, Zod validation schemas, enums, error codes, and pure deterministic calculations shared across backend and frontend.
   - Tested with Vitest (`5.0.2`).
2. **`packages/backend` (`@cold-storage/backend`)**:
   - Express HTTP API server (`packages/backend/src/index.ts`, `packages/backend/src/app.ts`) backed by MongoDB / Mongoose.
   - Tested sequentially against MongoDB replica set `rs0` via `vitest run --fileParallelism=false`.
3. **`packages/frontend` (`@cold-storage/frontend`)**:
   - Next.js (`14.2.35`) App Router application (`packages/frontend/src/app/`) with React Context providers, CSS Modules, and design tokens (`packages/frontend/src/styles/tokens.css`).
   - Tested with Vitest (`5.0.2`) and Playwright (`@playwright/test`).

---

## 2. Canonical SSOT Ownership Matrix

### 2.1 Shared Contracts (`packages/contracts/src/`)
Every shared DTO, enum, validation rule, date helper, and pure billing calculation lives once in `@cold-storage/contracts`:
- **Identity, Auth, RBAC & Tenancy**: `identifiers.ts`, `auth.ts`, `permissions.ts`, `user.ts`, `facility.ts`, `customer.ts`, `group.ts`, `settings.ts`, `audit.ts`, `backup.ts`, `health.ts`, `errors.ts`, `common.ts`, `dashboard.ts`, `import-export.ts`, `storage-audit.ts`, `workflow-steps.ts`.
- **Asia/Kolkata Time & Financial Year**: `date-kolkata.ts`, `financial-year.ts`.
- **Inventory, Commodities & Pricing**: `commodity.ts`, `commodity-rate.ts`, `bags.ts`, `bag-display.ts`, `inventory.ts`, `pricing.ts`, `discriminated-pricing.ts`, `hamali.ts`, `loan.ts`.
- **Consignment Lifecycle & Billing Math**: `grn.ts`, `grn-acknowledgement.ts`, `grn-correction.ts`, `grn-sorting.ts`, `repack-two-bill.ts`, `grn-rent.ts`, `delivery.ts`, `internal-movement.ts`, `movement.ts`, `merged-consignment.ts`, `seasonal-periods.ts`, `monthly-boundary-pricing.ts`, `outward-seasonal-transition.ts`, `merge-periods.ts`, `monthly-occupancy.ts`, `rent.ts`, `rent-extension.ts`, `rent-obligation.ts`, `rent-settlement.ts`, `sorting-invoice.ts`, `merge-shifting-invoice.ts`, `documents.ts`.
- Note: `packages/contracts/src/seasonal-periods.ts` is protected by `scripts/check-seasonal-hamali-lock.sh` and requires `CONFIRM_UNLOCK_HAMALI_2026` before any edit.

### 2.2 Backend Architecture (`packages/backend/src/`)
- **Startup & App Composition**: `config.ts` loads root `.env.local` (`override: false`) and resolves runtime configuration; `app.ts` configures `trust proxy`, `securityHeadersMiddleware`, CORS, compression, `generalRateLimiter`, mounts all API routers under `/api`, and registers JSON 413/400/404/500 handlers.
- **Database Access (SSOT)**:
  - `database/connection.ts` is the sole permitted database connection entrypoint (enforced by `scripts/check-db-connection-governance.sh`).
  - `database/indexes.ts` inspects and reconciles database indexes.
  - `modules/common/mongo-retry.helper.ts` exports `runInTransaction(fn, { retry })` encapsulating Mongoose session lifecycle and `session.withTransaction` (with opt-in `withMongoRetry` when `retry: true`, preserving native transaction semantics when `retry: false`) across unlocked multi-document writes (`grn`, `internal-movement`, `rent`, `backup`).
  - 19 Mongoose models under `database/models/`: `asset.model.ts`, `audit-log.model.ts`, `backup-log.model.ts`, `commodity-rate.model.ts`, `commodity.model.ts`, `counter.model.ts`, `customer.model.ts`, `delivery-challan.model.ts`, `facility.model.ts`, `grn.model.ts`, `group.model.ts`, `internal-movement.model.ts`, `inventory-transaction.model.ts`, `rent-extension.model.ts`, `rent-payment.model.ts`, `role.model.ts`, `session.model.ts`, `system-settings.model.ts`, `user.model.ts`. (`DeliveryReversal` has been decommissioned; backup/restore covers all 16 persisted business collections.)
- **Cross-Cutting Middleware (`middleware/`)**:
  - `auth.middleware.ts`, `rbac.middleware.ts`, `facility.middleware.ts`
  - `security.middleware.ts`, `compression.middleware.ts`, `rate-limiter.middleware.ts`, `memory-rate-limit.store.ts`, `rate-limit-ip.helper.ts`.
- **Routes (`routes/*.routes.ts`) & Domain Modules (`modules/`)**:
  - Express routers live in `packages/backend/src/routes/` (`asset`, `audit`, `auth`, `backup`, `commodity`, `customer`, `dashboard`, `delivery`, `document`, `facility`, `grn`, `group`, `import-export`, `internal-movement`, `inventory`, `rent`, `role`, `settings`, `user`).
  - Domain handlers, services, helpers, and repositories live in the 20 module directories under `packages/backend/src/modules/` (`assets`, `audit`, `auth`, `backup`, `commodities`, `common`, `customers`, `dashboard`, `delivery`, `documents`, `facilities`, `grn`, `groups`, `import-export`, `internal-movement`, `inventory`, `rent`, `roles`, `settings`, `users`).
  - **Protected Delivery Handler Modularization (`modules/delivery/handlers/`)**: Protected outward delivery orchestration delegates persistence/audit (`delivery-persistence.helper.ts`), hybrid rent computation (`delivery-hybrid-rent.helper.ts`), and payment FIFO attribution (`delivery-payment-attribution.helper.ts`) within the locked delivery boundary while `packages/contracts/src/seasonal-periods.ts` and PR 1.3A–1.3D remain on hold.
- **Operational & Migration Scripts (`packages/backend/src/scripts/`)**:
  - `migrate-free-text-chamber.ts`, `reset-orphaned-stock.ts` (legacy one-off scripts guarded by `assertSafeDatabaseTarget` and `--apply` + `--allow-live` checks).

### 2.3 Frontend Architecture (`packages/frontend/src/`)
- **App Router Pages (`packages/frontend/src/app/`)**: 16 route entrypoints (`page.tsx` at `/`, `/audit`, `/backup`, `/bonds`, `/commodities`, `/customers`, `/deliveries`, `/grn-stock`, `/grns`, `/grns/merge`, `/groups`, `/import-export`, `/login`, `/rent`, `/settings`, `/users`). Page files act strictly as thin coordinator shells delegating data fetching/state to `hooks/` and UI rendering to `components/`.
- **Canonical State & API Layer**:
  - Contexts: `context/AuthContext.tsx`, `FacilityContext.tsx`, `SettingsContext.tsx`.
  - Transport & Utilities: `lib/api-client.ts`, `api-cache.ts`, `api-response.ts` (`requestApiJson`, `parseApiResponse`, `formatApiErrorMessage`), `auth-errors.ts`, `branding.ts`, `date-format.ts`, `escape-html.ts`, `fetch-facility-grns.ts`, `loanStatusFormat.ts`, `print-document.ts`, `safe-url.ts`.
  - Shared hooks: `hooks/useFocusTrap.ts`, `hooks/useOutsideDismiss.ts`, `hooks/usePermissions.ts`, `hooks/useRentGate.ts`, `hooks/useRequestGuard.ts`, `hooks/useUnsavedChanges.ts`, `hooks/useNumberInputWheel.ts`, plus feature-scoped `use*.ts` hooks.
  - **Protected Deliveries Route Modularization (`app/deliveries/`)**: Outward delivery route orchestration delegates page controller state (`useDeliveriesPageController.ts`, `DeliveryListingSection.tsx`), form loading/derivation (`deliveryFormLoader.helper.ts`, `deliveryFormDerived.helper.ts`), issue modal sections (`IssueDeliveryFormFields.tsx`, `IssueDeliveryConfirmDialogs.tsx`), and breakdown/composition helpers (`outwardRentBreakdownRows.helper.ts`, `deliveryBagComposition.helper.ts`) within the locked `deliveries/` boundary, achieving `{}` zero-baseline compliance across the entire monorepo.
- **Canonical UI Primitives (`packages/frontend/src/components/ui/`) & Tokens (`packages/frontend/src/styles/tokens.css`)**:
  - `Badge`, `Banner`, `Button`, `Card`, `ConfirmDialog`, `DataTable`, `DataTableHead`, `DataTableBody`, `FeedbackStates`, `FilterToolbar`, `Input`, `Modal`, `OverflowMenu`, `PageHeader`, `Pagination`, `SearchBar`, `Select`, `StatCard` (plus `AppHeader`, `GlobalGrnSearch`, `ResponsiveShell`, `SidebarNav` in `components/layout/`).
  - Enforced by `.agents/rules/ui-ssot.md`, `.agents/rules/shared-component-reuse.md`, `scripts/check-architecture-boundaries.sh`, `scripts/check-dead-css.sh`, and `scripts/check-spacing-tokens.sh`.

---

## 3. Approved Business & Domain Invariants

All code modifications must preserve these verified domain rules (from `.agents/rules/architecture-and-business-logic-protection.md`, `docs/00-p0-lock.md`, `.agents/rules/cold-storage-ground-reality-and-anti-speculation.md`, `.agents/rules/seasonal-hamali-accounting-lock.md`, and `.agents/rules/shared-component-reuse.md`):

1. **Facility & Chamber Model**: Facility is the tenancy and access-scope root only. `chamber` is an opaque free-text label (max 20 chars) captured at inward time with no sub-location hierarchy or storage-capacity denominator.
2. **Bag Types & Weight Authority**: Controlled bag vocabulary is `S`, `B`, or `S+B`. Actual/weighbridge weight is authoritative over nominal calculated weight.
3. **Document & Numbering Separation**: Inward Receipt Number (`RCPT-<FY>-<GRN Number>`) derives from GR Number; Delivery Challan (`CHL-...`), Rent Receipt (`RRCPT-...`), and Sorting/Merge invoices remain separate document families; `G.P. Number` has no automatic sequence.
4. **Cold Storage Ground Reality Invariants** (checked automatically by `scripts/check-anti-speculation.sh`):
   - **Storage Rent & Hamali Only**: Zero merchandise or gunny-bag supply charges in contracts, models, invoices, or UI forms.
   - **No Small/Big Classification at Inward Intake**: Grading happens downstream at sorting/repack/dispatch, not on `CreateGrnModal`.
   - **No Bureaucratic Repack Variance Gates**: Do not force 1:1 count equality or variance reason inputs.
   - **No Synthetic Carry-Forward on Lot Merge**: `finalCarriedRent = 0` in `merge-grn.handler.ts` — surviving target GRNs do not inherit artificial historical rent debt.
   - **In-Situ Ownership Transfer**: Ownership transfers default chamber to current chamber unless explicitly moved.
   - **Storage Mark vs Party Mark**: Storage Mark is system-derived read-only lot identity on merge repack (`MergeStep4RepackSection.tsx`).
5. **First Eligible Subscription Hamali & Hybrid Billing Lock**: All configured subscription rates (`Seasonal`, `Seasonal_3M`, `Monthly`, manual `Hybrid`) are Hamali-inclusive (`subscriptionRate > applicableHamaliRate`). New 10-month GRNs use the Seasonal calendar agreement. `calendar-rates.ts` resolves automatic storage pricing at intake and renewal boundaries independently of movement cutoffs and dispatch Hamali. A merge uses the surviving target agreement for all consolidated stock. The subscription fixes net storage through renewal. Physical Outward uses `resolvePhysicalOutward` to replace the embedded labour component with the effective dispatch rate on withdrawn bags only. A new bill requires an applicable agreed price or a rate covering its subscription boundary. A later version cannot fill a gap. Hybrid pricing uses an operator-entered intake agreement and dated, operator-confirmed renewals on the GRN. `hybrid-subscription.ts` resolves each period using its confirmed price and embedded Hamali. Missing renewal terms block new billing. Confirmation does not issue a bill. January and February each use monthly rates and March through December share one seasonal rate. Only 3-month commodities offer a choice between Monthly and Seasonal_3M. Sorting & Repacking submits confirmation and final counts atomically through `POST /internal-movements/repack` using `repackGrnInputSchema`. That activity, Merge into Existing GRN and Transfer of Ownership issue only completed net storage as `PRIOR_STOCK`. Sorting & Repacking saves stock without pricing the running subscription. `completedRentThrough` marks the last movement cutoff. GRN detail and list reads project `activeNetRent` using ledger balances and subscription terms without writing a bill. Monthly and three-month pricing use `monthly-boundary-pricing.ts` for the intake agreement and renewal boundaries. Hamali applies once per dispatched bag at Outward, respecting historical settlements. For rate calculation, subsequent subscriptions deduct boundary Hamali via `deriveNetStorageRate`; `JANUARY`/`FEBRUARY` renewals display individually (`Jan <year>`, `Feb <year>`). Outward delivery calculations (`packages/backend/src/modules/delivery/`, `packages/contracts/src/seasonal-periods.ts`, `packages/frontend/src/app/deliveries/`) are governed by `.agents/rules/seasonal-hamali-accounting-lock.md` (`CONFIRM_UNLOCK_HAMALI_2026`).
6. **Outward Calculation & Payment Modal Reuse**: Outward calculations/breakdowns must reuse `OutwardRentBreakdown.tsx` and `outwardRentBreakdown.helper.ts`; rent collection must reuse `CollectPaymentModal.tsx` and `useCollectPaymentForm.ts`.

---

## 4. Database Safety & Isolated Testing Architecture

- **Fail-Closed Isolated Test Configuration**: `packages/backend/src/config.ts` loads `.env.local` (`override: false`), but under `NODE_ENV === 'test'`, `resolveMongoUri()` never inherits or rewrites a MongoDB Atlas URI (`mongodb+srv://` / `.mongodb.net`) or live `cold_storage` database. When `MONGODB_TEST_URI` is unset and `.env.local` targets Atlas or live `cold_storage`, `resolveMongoUri()` returns `undefined` (clearing inherited `process.env.MONGODB_URI`), and `connectToDatabase()` fails closed with `FATAL SAFETY VIOLATION`.
- **Required Local Test Target**: Run backend tests locally with `MONGODB_TEST_URI=mongodb://127.0.0.1:27017/cold_storage_test` against the local MongoDB replica set (`rs0` on `127.0.0.1:27017`), which isolates both `cold_storage_test` and `cold_storage_stock_test` (`packages/backend/src/__tests__/helpers/stock-reset.ts`) from Atlas and live `cold_storage`.
- **Test Mode Fail-Closed Guard**: `assertSafeDatabaseTarget()` in `packages/backend/src/database/connection.ts` aborts any test connection targeting live `cold_storage`, an unnamed database, or a MongoDB Atlas URI (`mongodb+srv://` / `.mongodb.net`).
- **Destructive Route Hardening**: Testing-only `DELETE /api/facilities/:facilityId/grns/:grnId` and its frontend delete dialog have been removed. Migration/reset scripts (`migrate-free-text-chamber.ts`, `reset-orphaned-stock.ts`) retain `assertSafeDatabaseTarget` + `--apply` + `--allow-live` safeguards; Phase 1 RBAC/auth/financial bypass guards remain slated for follow-up PRs.

---

## 5. Governance Gates & Tiered Line-Budget Ratchet

### 5.1 Required Verification Pipeline
- `npm run build` — compiles contracts (`tsc`), backend (`tsc`), and frontend (`next build`).
- `npm run type-check` — strict TypeScript check across all 3 workspaces.
- `npm run lint` — ESLint (`eslint . --max-warnings=0`).
- `npm run line-budget` — executes `scripts/check-line-budget.sh`.
- `npm run hygiene` — executes `scripts/hygiene-audit.sh` (forbidden legacy filenames, placeholder markers, `debugger`, tracked build artifacts, leaked `.env` files, `check-line-budget.sh`, `check-architecture-boundaries.sh`, `check-accessibility.sh`, `check-backend-ssot.sh`, `check-backend-cycles.sh`, `check-backup-coverage.sh`, `check-db-connection-governance.sh`, and W6 preventive controls).
- Pre-commit (`.githooks/pre-commit`) and GitHub Actions (`.github/workflows/coldstorage-ci.yml`, `backend-governance.yml`, `governance-health-check.yml`, `playwright.yml`, `dangerjs-governance.yml`, `security-audits.yml`, `release.yml`, `codeql.yml`, `actionlint.yml`).

### 5.2 Tiered Line-Budget & Ratchet Standard
Enforced deterministically by `scripts/check-line-budget.sh` and `scripts/line-budget-baseline.json` across `packages/{frontend,backend,contracts}/src/` (`.ts`, `.tsx`, `.css`; excluding `node_modules/`, `.next/`, `dist/`, `coverage/`, and generated `*.d.ts` files):

| Category | Scope Rule | Maximum Lines |
|---|---|---:|
| Page shells (`page_shell`) | `packages/frontend/src/app/**/page.tsx` | 100 |
| Custom hooks (`custom_hook`) | `packages/frontend/src/**/use[A-Z]*.{ts,tsx}` (non-test) | 150 |
| UI components (`ui_component`) | `packages/frontend/src/{components,app}/**/*.tsx` excluding `page.tsx`, `layout.tsx`, `error.tsx`, `global-error.tsx`, `loading.tsx`, `not-found.tsx`, `use[A-Z]*.tsx`, and tests | 150 |
| Backend handlers, controllers & routes (`backend_handler`) | `packages/backend/src/routes/*.ts` and non-test `packages/backend/src/**/{handlers,controllers}/*.ts` or `*.{handler,controller,routes}.ts` | 200 |
| Other maintained source files (`other_source`) | All remaining maintained `.ts`, `.tsx`, `.css` files (services, repositories, models, contexts, helpers, styles, contracts, test files) | 250 |

**Ratchet Rules**:
1. Files not listed in `scripts/line-budget-baseline.json` must never exceed their category limit.
2. Files grandfathered in `scripts/line-budget-baseline.json` must never grow above their recorded line count (`lines > recorded_lines` fails).
3. Stale entries (deleted files or files already `<=` their category limit) fail the check until removed from the baseline so debt monotonically shrinks.
4. Once `scripts/line-budget-baseline.json` reaches `{}`, permanent zero-baseline enforcement applies with zero exceptions.
