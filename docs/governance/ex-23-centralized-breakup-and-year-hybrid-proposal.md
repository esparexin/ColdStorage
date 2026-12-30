# EX-23 — Centralized Rental Breakup & Year-Wise Hybrid Rate Adjustment (Phase Tracking)

Branch `fix/hybrid-ssot-and-jan-feb-breakdown` · Base `aa891317` (consolidates `EX-22` commit `27cfc2a4` + `EX-23` phases)

Owner-authorized phased exception (expiry `2027-02-28T00:00:00Z`).

## Scope & Governance Mechanism

- Uses `ex23LocalTransitions` (`localMap` in `scripts/governance-pr-outward-lock.cjs`) for verified phase-by-phase commits (`HEAD` → staged index) under `.githooks/pre-commit`.
- Before opening the single consolidated Application PR against `origin/main`, final `[origin/main, appHead]` transitions for `EX-22 + EX-23` will be pinned on `main` per `.github/workflows/dangerjs-governance.yml` trusted-base policy, and retired post-merge.

## Phase 2 Locked Contracts Transitions (`27cfc2a4` → Phase 2)

| Locked Path | Phase 2 Base (`27cfc2a4`) | Phase 2 Staged |
| --- | --- | --- |
| `packages/contracts/src/delivery.ts` | `10cca2725d4ccebe4fd2b332d406bcba1b5b689d` | `9cca811df8693b5c3a40b757920b5ab26dc32e86` |
| `packages/contracts/src/monthly-boundary-pricing.ts` | `3fa93f234b7f598faab5cc13b2cac773b52893da` | `e668828a53800963e946a361c4217993b029c85b` |
