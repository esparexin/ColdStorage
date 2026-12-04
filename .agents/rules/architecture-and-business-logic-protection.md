# Permanent Governance SSOT: Architecture Governance & Business Logic Protection

**Scope**: All packages (`packages/contracts`, `packages/backend`, `packages/frontend`), scripts, CI/CD, pull requests, developers, AI agents, Codex sessions, subagents, refactoring activities, and automated fixes  
**Status**: ACTIVE, PERMANENT & MANDATORY (SSOT)  
**Enforcement**: MANDATORY — NO EXCEPTIONS WITHOUT EXPLICIT BUSINESS OWNER APPROVAL

---

## 1. Canonical SSOT & Precedence

This document is the repository-wide, permanent Single Source of Truth (SSOT) for architecture governance, business logic protection, change lifecycle, and owner approval gates.

- [`AGENTS.md`](../../AGENTS.md), [`ARCHITECTURE.md`](../../ARCHITECTURE.md), and applicable agent instructions reference this SSOT without duplicating its contents.
- All six existing specialized rules in `.agents/rules/` (`strict-evidence-and-zero-assumptions.md`, `anti-overengineering-and-form-integrity.md`, `cold-storage-ground-reality-and-anti-speculation.md`, `seasonal-hamali-accounting-lock.md`, `shared-component-reuse.md`, `ui-ssot.md`), [`docs/00-p0-lock.md`](../../docs/00-p0-lock.md), approved exceptions in [`docs/governance/exception-approvals.md`](../../docs/governance/exception-approvals.md), and operational runbooks remain active and enforced.
- This umbrella rule must never weaken, replace, or override any stricter existing business protection or lock.

---

## 2. Original Objective — Permanent Scope Lock

The primary objective is to stabilize, simplify, centralize, and improve the maintainability of the existing ColdStorage application.

Authorized architectural objectives:
- Frontend and backend centralization.
- Database connection and data-access centralization.
- Centralized APIs, methods, routes, controllers, and handlers.
- Reusable services, repositories, hooks, and UI components.
- Centralized schemas, types, and validations.
- Shared contracts and SSOT.
- Safe removal of verified unnecessary code.
- Architecture documentation.
- Security hardening within approved scope.
- Responsive and consistent UI/UX.
- Code quality and line-budget compliance.
- Permanent automated governance and regression protection.

Do not deviate from this objective. **Architecture stabilization is NOT authorization to redesign the ColdStorage business.**

---

## 3. Absolute Business Logic Protection

Preserve all existing approved:
- Business requirements and business rules.
- Calculation formulas and calculation order.
- Financial calculations, precision, and rounding.
- Validations and business restrictions.
- Functional behavior and workflows.
- Inputs, outputs, and API semantics.
- Status transitions and lifecycle rules.
- Database side effects.
- Historical records and compatibility.
- Operational and reporting semantics.

Do not assume that an existing business rule is incorrect merely because it appears unusual, complex, inconsistent, repetitive, or different from conventional industry practices.

Do not replace actual ColdStorage business requirements with generic industry assumptions, AI-generated assumptions, architectural preferences, or speculative improvements.

**When business requirements are unknown, incomplete, contradictory, or unclear: STOP, EXPLAIN, ASK, and WAIT.**

---

## 4. Protected Business Domains

Treat the following domains as business-critical and protected by default:
1. Stock and Inventory.
2. GRN and Inward.
3. Delivery and Outward.
4. Physical stock and inventory ledger.
5. Bag types, quantities, and conversions.
6. Chamber allocation and internal movements.
7. Repacking and Sorting.
8. Merge and Grouping.
9. Ownership Transfer.
10. Monthly, Seasonal, and Hybrid Rent.
11. Hamali Accounting.
12. Price Controller and commodity rates.
13. Payments and settlements.
14. Invoices and receipts.
15. Outstanding balances.
16. Stock reconciliation.
17. Dashboard calculations.
18. Reports and exports.
19. Operational dates.
20. Business validations and status transitions.
21. All other existing or future business-critical domains.

Do not modify these business rules directly or indirectly without verified requirements and explicit owner approval. This protection applies equally to shared contracts, utilities, dependencies, schemas, database queries, services, hooks, and other code that can indirectly affect protected behavior.

---

## 5. Mandatory Finding Classification

Before proposing any implementation, classify each finding as:
1. `ARCHITECTURAL DEFECT` — Structural issue without an intended business behavior change.
2. `TECHNICAL DEBT` — Maintainability or code-quality issue.
3. `SECURITY DEFECT` — Evidence-backed security vulnerability.
4. `BUSINESS LOGIC DEFECT` — Proven violation of an approved business requirement.
5. `INTENTIONAL BUSINESS LOGIC` — Existing behavior that must be preserved.
6. `BUSINESS REQUIREMENT UNKNOWN` — Owner clarification required.
7. `LOCKED BUSINESS LOGIC` — Separate explicit authorization required.

Do not classify an assumption as a confirmed defect. A failing test, passing test, code comment, historical commit, missing reference, empty collection, or apparently inconsistent calculation is not sufficient by itself to establish the intended business requirement.

---

## 6. Mandatory Business Requirement Discovery

Before proposing changes affecting business behavior:
- Understand the actual business requirement.
- Identify the authoritative requirement source.
- Trace the complete frontend-to-backend-to-database execution flow.
- Understand direct and indirect dependencies.
- Inspect applicable business rules, contracts, tests, and historical decisions.
- Identify conflicts between documented requirements and existing implementation.
- Explain all uncertainties to the business owner in plain language.

Existing code alone is not evidence of an approved business requirement. Do not invent missing business requirements. The business owner must resolve conflicting or undocumented business requirements before implementation.

---

## 7. Mandatory Before-and-After Analysis

Every proposed implementation must include:
- Task objective and scope.
- Exact affected files and dependencies.
- Existing implementation and behavior.
- Proposed implementation and behavior.
- Reason for the change.
- Business requirement evidence.
- Before-and-after examples.
- Impact on related business modules.
- API and database impact.
- Security and regression risks.
- Required tests.
- Measurable acceptance criteria.
- Rollback or recovery strategy.
- Explicit owner approval requirements.

Classify business behavior impact as:
- `NONE` — Behavioral parity established.
- `POTENTIAL` — Further verification required.
- `CONFIRMED` — Observable behavior will change.
- `UNKNOWN` — Business requirements insufficient.

`POTENTIAL`, `CONFIRMED`, and `UNKNOWN` impacts must not proceed without explicit owner review and approval.

---

## 8. Mandatory Owner Understanding, Satisfaction & Approval Gate

Before starting any implementation, present the proposed scope, expected behavior, risks, and acceptance criteria to the business owner.

The business owner must:
1. Understand the proposed changes.
2. Understand the before-and-after behavior.
3. Confirm the applicable business requirements.
4. Be satisfied with the proposed approach.
5. Explicitly approve the exact implementation scope.

Until all five conditions are satisfied, the task must remain on HOLD.

- Silence, ambiguous responses, general discussion, previous unrelated approvals, or AI-generated recommendations do not constitute approval.
- Approval to audit is not approval to implement.
- Approval to refactor is not approval to modify business behavior.
- Approval to implement is not approval to merge, deploy, migrate, or modify production data.
- Approval applies only to the specific scope presented and accepted.
- If the scope, assumptions, risks, or expected behavior change during implementation, STOP and obtain renewed approval.

---

## 9. Behavioral Parity — Mandatory Architecture Requirement

Architecture centralization must preserve existing approved business behavior.

When moving or centralizing logic:
- Preserve formulas, conditions, and execution order.
- Preserve precision and rounding.
- Preserve API inputs, outputs, and error semantics.
- Preserve business validations.
- Preserve database reads, writes, and transaction semantics.
- Preserve financial and inventory effects.
- Preserve historical compatibility.
- Preserve existing authorized workflows.

Use characterization tests, regression tests, contract tests, and integration tests to establish behavioral parity.

- Do not consolidate superficially similar calculations if they represent different business requirements.
- Do not change existing test expectations merely to make refactoring pass.
- Do not weaken validations or remove tests to achieve successful builds.

**Logic location may change. Approved business meaning and results must not change.**

---

## 10. Strict Code Quality & Architecture Standards

Enforce all applicable coding standards, skills, UI/UX standards, shared contracts, SSOT rules, and repository governance (including `ARCHITECTURE.md` §5, `scripts/check-line-budget.sh`, `scripts/hygiene-audit.sh`, DangerJS governance, and CI/CD checks).

Mandatory line budgets (enforced via `scripts/check-line-budget.sh` and `scripts/line-budget-baseline.json`):

| Category | Maximum lines |
|---|---:|
| Page shells | 100 |
| Custom hooks | 150 |
| UI components | 150 |
| Backend handlers | 200 |
| Maintained source files | 250 |

Final target: zero line-budget baseline exceptions (`{}`) and permanent enforcement.

Prevent:
- Hardcoded business values, dummy implementations, alien or unrelated code.
- Zombie and dead code, orphaned files and logic, unnecessary legacy code.
- Duplicate implementations, circular dependencies, unnecessary abstractions.
- Governance bypasses and unauthorized scope expansion.

Never remove business-critical logic merely to reduce complexity, file counts, or line counts.

---

## 11. Prevent Endless Auditing & Speculative Work

Do not perform unnecessary repeated audits, speculative refactoring, unapproved feature removal, or scope expansion. Do not remove pre-existing functionality based on assumptions or perceived improvements.

Reuse verified audit evidence unless:
- Relevant code has changed.
- Previous evidence is incomplete.
- New risks or contradictions are discovered.
- A specific verification is necessary for acceptance.

Every task must have a defined objective, approved scope, measurable acceptance criteria, and completion condition. Complete one approved task before proceeding to the next. Do not create unnecessary branches, documentation files, audit reports, helper files, or follow-up tasks.

---

## 12. Mandatory Execution Lifecycle

Every task must follow this lifecycle:

`DISCOVER → UNDERSTAND → CLASSIFY → PLAN → EXPLAIN → OWNER REVIEW → OWNER SATISFACTION → EXPLICIT APPROVAL → IMPLEMENT → VERIFY → OWNER ACCEPTANCE → CLOSE`

Mandatory task states:
- `DISCOVERED`
- `REQUIREMENT CLARIFICATION REQUIRED`
- `PLAN PREPARED`
- `AWAITING OWNER APPROVAL`
- `APPROVED`
- `IMPLEMENTING`
- `VERIFICATION IN PROGRESS`
- `AWAITING OWNER ACCEPTANCE`
- `CLOSED`
- `BLOCKED`

Never skip an approval or verification stage. Do not proceed automatically to the next task merely because the current implementation passes automated checks.

- Perform a minimal Git preflight (current branch, HEAD, working tree, stashes, and recovery refs) before implementation. Preserve all unrelated working-tree changes, staged changes, branches, commits, stashes, and recovery references; never run destructive Git operations without explicit owner authorization.

---

## 13. Mandatory Verification & Completion Gate

Before declaring any task complete, provide evidence of:
- Approved scope compliance.
- Business requirement preservation.
- Before-and-after behavioral parity.
- No unauthorized business logic changes.
- No unintended functional regressions.
- No unauthorized database changes.
- Shared contracts and SSOT compliance.
- Type-check and lint results.
- Unit and contract test results.
- Backend integration test results.
- Applicable real frontend-to-backend verification.
- Production build results.
- Line-budget and hygiene results.
- Applicable CI/CD and DangerJS checks.
- Exact changed files and commits.
- Remaining risks, limitations, and blockers.

Clearly distinguish mocked tests from real integration tests, and distinguish **Technical verification** (lint, type-check, build, hygiene), **Functional verification** (workflow parity), and **Financial verification**. Do not hide failed, skipped, incomplete, or unverified checks. Passing automated tests alone does not establish business correctness.

For affected financial or billing workflows (using isolated test databases only):
- Verify persisted financial records, Rent and Hamali calculations, Cash Memo and challan totals, payment attribution and outstanding balances, stock and inventory reconciliation, duplicate charge prevention, and expected versus actual business results.
- **Historical Billing Integrity**: Historical bills must use authoritative persisted historical financial information. Current commodity rates must never silently replace original billed rates, historical totals/composition/payment obligations must be preserved, and missing historical snapshots or rates must never be fabricated (explicitly report any reconstruction gap). Require regression coverage when historical rate changes, repacking, partial Outward, or ownership transfer are touched.

---

## 14. Final Owner Acceptance & Satisfaction

After implementation and verification, present a consolidated completion report to the business owner explaining:
- What changed and why it changed.
- What did not change.
- Before-and-after behavior and business impact.
- Verification evidence and remaining risks.
- Whether every approved acceptance criterion has been satisfied.

The task must remain in `AWAITING OWNER ACCEPTANCE` until the business owner explicitly confirms satisfaction.

Do not declare the task `CLOSED`, merge the branch, deploy changes, or proceed to the next implementation task without the required approval. If the owner is not satisfied, address the specific concerns within the approved scope and repeat verification.

---

## 15. Database & Production Safety

Do not perform unauthorized:
- Production database mutations, collection deletion, or index creation/replacement/removal.
- Schema migrations, historical record modifications, stock resets, financial adjustments, or data corrections.
- Production deployments.

Use isolated test databases for implementation verification (per `ARCHITECTURE.md` §4). Database architecture centralization is not authorization to modify production data or business semantics. Respect all existing Delivery, Hamali, financial, and operational locks; this governance rule does not unlock any protected domain.

---

## 16. Permanent SSOT & Automated Enforcement

Maintain one canonical governance rule. All relevant repository instructions must reference this SSOT rather than maintaining conflicting copies.

Where technically feasible, enforce governance through approved automated controls:
- Protected-path checks, business-impact declarations in PRs, owner-review requirements, CODEOWNERS, and branch protection.
- Required CI/CD status checks, DangerJS validation, line-budget ratchet, shared contract validation, architecture dependency checks, regression/characterization tests, and database migration approval gates.

Automated checks cannot independently determine business correctness or owner satisfaction; human business-owner approval remains mandatory. Do not implement governance automation or modify existing protection settings without presenting the proposed changes for approval.

---

## 17. Immediate ColdStorage Scope Freeze

- Keep PR 1.3A–1.3D and all proposed Stock, Inventory, Rent, Hamali, and financial behavioral changes on **HOLD**.
- Preserve all existing business locks.
- Review completed PR 1.1 and PR 1.2 within their original approved scope. Do not automatically revert, merge, or extend completed work.
- Return to the original architecture stabilization and centralization objective after obtaining approval for the next specific task.

---

## 18. Rule Amendment Protection

Do not remove, weaken, bypass, reinterpret, or override this governance rule.

Any proposed amendment requires:
- A documented reason.
- Before-and-after comparison.
- Business and architectural impact analysis.
- Explicit business-owner approval.

Existing stricter business rules and locks remain applicable. If governance instructions conflict, STOP and request owner resolution rather than selecting the more permissive interpretation.

---

## 19. Permanent Acceptance Criteria

Final project objectives:
- Zero unauthorized business logic changes.
- Zero unintended business regressions.
- Zero speculative business requirements.
- Zero unauthorized production data mutations.
- Zero unnecessary duplicate implementations.
- Zero governance bypasses.
- Zero line-budget baseline exceptions.
- Centralized and maintainable architecture.
- Reliable shared contracts and SSOT.
- Secure and responsive application.
- Explicit owner acceptance of completed work.

---

## Supreme Governing Principle

**Business correctness takes absolute priority over code reduction, centralization, architectural simplicity, refactoring speed, and automated test success.**

**Same Business Requirements. Same Approved Business Logic. Same Functional Behavior. Better Architecture. Better Security. Better Code Quality. Better Maintainability.**

**No implementation until the business owner understands, is satisfied, and explicitly approves. No task closure until the business owner verifies and explicitly accepts the result.**
