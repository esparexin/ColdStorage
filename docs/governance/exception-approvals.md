# Exception Approvals (permanent gates)

| ID | Scope | Owner | Rationale | Expiry | Removal criteria |
|----|-------|-------|-----------|--------|------------------|
| EX-01 | `scripts/repair-monthly-rent.mjs` (retired one-off) | DBA | RESOLVED: Unsafe repair script deleted in Phase 1 safety isolation | 2026-10-14 | Deleted; zero live mutation risk |
| EX-02 | `errorResponseSchema` incremental adoption | Backend | Non-breaking; new handlers prefer envelope, old `{error}` preserved | 2027-04-12 | All handlers emit envelope |
| EX-03 | `asyncHandler` pilot (dashboard+inventory wrapped; grn/delivery/rent incremental) | Backend | Avoid 250-line violations + large diffs; gate tracks expansion | 2026-12-31 | All routers wrapped |
| EX-04 | `audit/*` branch backend-only rule; this work uses `feat/*` | Governance | Full-stack scope required frontend changes | Permanent | Keep `audit/*` for backend-only work |
| EX-05 | Node 20 pinned (8 workflows + .nvmrc) | Platform | Engines `>=20`, CI green; `npm audit --audit-level=high` has postcss high/critical requiring breaking Next bump | 2027-01-31 | Bump to 22 with Next upgrade |
| EX-06 | `security-audits.yml` warns (not fails) on `npm audit` | Security | Failing on high would turn CI red today; secret-scan now fails reliably via `git ls-files` | 2027-01-31 | Fail on high after vuln remediation |
| EX-08 | Only the exact GRN model transition in [Scope A](scope-a-grn-proposal.md) | @esparexin | Persist confirmed Hybrid renewals and completed-period boundary. No Outward edits. | 2026-12-22 00:00 UTC | Retire immediately after the approved transition or at expiry. |
| EX-09 | `packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts` only, `0249482ee243c9d24bffdfdfccf9ee309f7c8c69` → `4821fc8582b10e04bc29387420ec59e2228b1cd4` | @esparexin | Confirmed Hybrid net rent by period and one applicable release Hamali. Use the shared agreement check and modules/common reader. No other delivery changes. | 2026-12-22 00:00 UTC | Retire after this transition or expiry. |
| EX-10 | Hybrid final price only, under seasonal-hamali-accounting-lock §1.4 and §4 | @esparexin | After governance review and merge, implement the shared rule in contracts, the three movement flows, Hybrid delivery UI/API, GRN renewal removal and corresponding tests. No migrations, existing record edits, period engine, Hamali policy or payment changes. | 2026-12-22 00:00 UTC | Retire the model pin after use or expiry. All other protected transitions remain blocked pending exact review. |

EX-10 pins only removal of the `hybridRenewalsSchema` import, `GrnDoc.hybridRenewals` and its Mongoose field from `packages/backend/src/database/models/grn.model.ts` at base `7cf7d0f3`. Preserve `completedRentThrough` and every other field. This supersedes the consumed EX-08 pin. No runtime or stored data changes in this governance PR.
