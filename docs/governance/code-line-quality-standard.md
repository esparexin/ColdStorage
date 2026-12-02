# Code File Quality Standard: Tiered Line-Budget & Ratchet Policy

**Status**: ACTIVE & MANDATORY  
**Target Scope**: All maintained `.ts`, `.tsx`, and `.css` source files across `packages/*/src/`  
**Automated Enforcement**: `scripts/check-line-budget.sh`, `scripts/line-budget-baseline.json`, Pre-commit, CI (`coldstorage-ci.yml`)

---

## 1. Tiered Maximum Line Budgets

| Category | Scope | Maximum Lines |
|---|---|---:|
| Page shells (`page_shell`) | `packages/frontend/src/app/**/page.tsx` | 100 |
| Custom hooks (`custom_hook`) | `packages/frontend/src/**/use[A-Z]*.{ts,tsx}` (non-test) | 150 |
| UI components (`ui_component`) | `packages/frontend/src/{components,app}/**/*.tsx` excluding route shells, hooks, and tests | 150 |
| Backend handlers, controllers & routes (`backend_handler`) | `packages/backend/src/routes/*.ts` and non-test `**/{handlers,controllers}/*.ts` or `*.{handler,controller,routes}.ts` | 200 |
| Other maintained source files (`other_source`) | Services, repositories, models, contexts, pure helpers, CSS, contracts, and test suites | 250 |

---

## 2. Counting Rules & Exclusions

### What Is Counted
- Every `.ts`, `.tsx`, and `.css` file under `packages/frontend/src/`, `packages/backend/src/`, and `packages/contracts/src/` using deterministic line count.

### What Is Excluded
- `node_modules/`, `.next/`, `dist/`, `coverage/`, `.git/`
- Generated declarations (`*.d.ts`), lockfiles, Markdown docs, and static assets.

---

## 3. Ratchet & Zero-Baseline Lock Policy

1. **Zero New Violations**: Any file not recorded in `scripts/line-budget-baseline.json` fails immediately if it exceeds its category limit.
2. **No Growth Allowed**: Any grandfathered file recorded in `scripts/line-budget-baseline.json` fails immediately if its line count increases above its recorded baseline.
3. **Mandatory Shrinkage**: Once a grandfathered file reaches `<= category_limit`, it must be removed from `scripts/line-budget-baseline.json` (stale entries fail the gate).
4. **Permanent Zero-Baseline Lock**: Once `scripts/line-budget-baseline.json` returns to `{}`, no grandfathered entries remain allowed across all 5 tiers.
5. **No Artificial Splitting**: Decompose by domain/UI responsibility cleanly; preserve 100% of business rules, contracts, RBAC, and transactional semantics.
