# Exception Approvals (permanent gates)

| ID | Scope | Owner | Rationale | Expiry | Removal criteria |
|----|-------|-------|-----------|--------|------------------|
| EX-01 | `scripts/repair-monthly-rent.mjs` (retired one-off) | DBA | RESOLVED: Unsafe repair script deleted in Phase 1 safety isolation | 2026-10-14 | Deleted; zero live mutation risk |
| EX-02 | `errorResponseSchema` incremental adoption | Backend | Non-breaking; new handlers prefer envelope, old `{error}` preserved | 2027-04-12 | All handlers emit envelope |
| EX-03 | `asyncHandler` pilot (dashboard+inventory wrapped; grn/delivery/rent incremental) | Backend | Avoid 250-line violations + large diffs; gate tracks expansion | 2026-12-31 | All routers wrapped |
| EX-04 | `audit/*` branch backend-only rule; this work uses `feat/*` | Governance | Full-stack scope required frontend changes | Permanent | Keep `audit/*` for backend-only work |
| EX-05 | Node 20 pinned (8 workflows + .nvmrc) | Platform | Engines `>=20`, CI green; `npm audit --audit-level=high` has postcss high/critical requiring breaking Next bump | 2027-01-31 | Bump to 22 with Next upgrade |
| EX-06 | `security-audits.yml` warns (not fails) on `npm audit` | Security | Failing on high would turn CI red today; secret-scan now fails reliably via `git ls-files` | 2027-01-31 | Fail on high after vuln remediation |
| EX-08 | **RETIRED** — [Scope A GRN model transition](scope-a-grn-proposal.md) | @esparexin | The approved transition added `hybridRenewals` and `completedRentThrough`. | Consumed | Superseded by EX-10. No remaining permission. |
| EX-09 | **RETIRED** — `packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts` only, `0249482ee243c9d24bffdfdfccf9ee309f7c8c69` → `4821fc8582b10e04bc29387420ec59e2228b1cd4` | @esparexin | Confirmed Hybrid net rent by period and one applicable release Hamali. Use the shared agreement check and modules/common reader. No other delivery changes. | 2026-12-22 00:00 UTC | Consumed. Superseded by EX-11. |
| EX-10 | Only remove `hybridRenewals` from `packages/backend/src/database/models/grn.model.ts` | @esparexin | Remove the obsolete renewal field while preserving `completedRentThrough` and every other field. | 2026-12-22 00:00 UTC | Retire after the exact model transition or at expiry. |
| EX-11 | Only the 35 EX-11 entries in the [Hybrid price review diff](hybrid-final-price.patch) | @esparexin | One final inclusive transaction price or the price of physically repacked stock under §1.4. No change to the EX-10 model pin. | 2026-12-22 00:00 UTC | Retire each pair once consumed or at expiry. |
| EX-12 | Only `packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.module.css`, `6dba5275a1310202d765afdadc2725583eb1f413` → `f37f854ccde918891a0067ff208a106a256adaa7` | @esparexin | Remove only the unused `.hybridGrid4` rules and selector alongside the EX-11 `DeliveryHybridFields.tsx` transition that removes its last use. | 2026-12-22 00:00 UTC | Retire once consumed or at expiry. |

The EX-10 check in `scripts/governance-pr-outward-lock.cjs` permits only model blob `6dfa54cb88a6a18de369f5e6b6f717bfe4f9e11d` → `82413fb69f945e5a1fa22e4790a45c7704c5918b`. This removes the `hybridRenewalsSchema` import, `GrnDoc.hybridRenewals` and its Mongoose field.

The Hybrid pricing rule in §1.4 of `seasonal-hamali-accounting-lock.md` defines business behavior. EX-10 grants no permission for shared pricing, internal movements, Outward UI/API, tests or data changes. Other protected changes remain subject to §4.

EX-11 is based on `153f4822f1f78f5da4e36d8923134b5484549bf7`. The review diff records each reason and exact Git blob pair. Only the hardcoded transitions in the Outward lock are executable. Eight indirect caller and test diffs are included for manual review only. The lock never reads the review diff. No approval for other protected changes, data operations, merge or deployment.
