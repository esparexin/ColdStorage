# ColdStorage — Agent Instructions

These instructions are mandatory for all agents operating in this repository.

## 1. Canonical Sources

- `ARCHITECTURE.md`: System architecture, SSOT ownership, database isolation, and line-budget governance.
- `.agents/rules/`: Canonical development, business protection, security, UI/UX, and governance rules.

Read applicable rules only. Do not duplicate their definitions, requirements, or implementations; these instructions coordinate existing rules without replacing or weakening them. Update `ARCHITECTURE.md` only when relevant technical information changes.

## 2. Core Operating Rules

- Preserve canonical business terminology, contracts, schemas, database fields, routes, UI labels, and statuses.
- Never fabricate requirements, data, calculations, findings, root causes, or verification results.
- Implement only the approved scope. Identify the existing canonical owner and reuse `@cold-storage/contracts` or shared primitives before adding any new file or abstraction.
- Avoid unnecessary code, files, dependencies, wrappers, duplication, and speculative features.
- Preserve historical billing records and rates; never substitute current rates for historical values or fabricate missing snapshots (see `.agents/rules/architecture-and-business-logic-protection.md` §13 & §15).
- Distinguish display defects from persisted financial or business calculation defects.
- Business requirements may evolve through practical examples, iterative discovery, owner feedback, and explicit approval.
- Resolve routine technical decisions independently within approved scope.
- Request clarification only for material ambiguity affecting business behavior, security, contracts, data integrity, protected boundaries, or scope.
- Do not treat inferred requirements, historical discussions, or technical recommendations as owner approval.
- Continue independent approved work when unrelated requirements remain unresolved.

## 3. Change & Verification Governance

- Follow **One Related Change Group = One Branch = One PR = Multiple Focused Commits** across related frontend, backend, database, and shared-contract changes; keep observability, backup integrity, and protected changes in separately reviewable groups.
- Run a minimal Git preflight before editing; preserve unrelated working-tree changes, stashes, branches, and recovery refs, and never run destructive Git commands without explicit authorization.
- Preserve existing business behavior, API contracts, UI/UX, accessibility, database integrity, transaction semantics, and security unless explicitly authorized otherwise.
- Follow canonical architecture, shared contracts, line budgets, and ratchet policies.
- Never introduce new line-budget violations or increase the baseline.
- Distinguish technical, functional, and financial verification; use isolated test databases only.
- Complete each phase within its dedicated group branch with targeted tests, governance checks, and a descriptive commit; run the complete regression suite and pre-push audit once the group completes, and record progress in `docs/governance/performance-implementation-ledger.md`.
- Re-run checks only when relevant changes, failures, or mandatory policies require them.
- Never weaken tests, security, governance, or protected locks to obtain passing results.
- Follow canonical owner approval, acceptance, merge, and deployment requirements without repeating already granted authorization.

## 4. Applicable Canonical Rules

- `architecture-and-business-logic-protection.md`
- `strict-evidence-and-zero-assumptions.md`
- `anti-overengineering-and-form-integrity.md`
- `shared-component-reuse.md`
- `ui-ssot.md`
- `seasonal-hamali-accounting-lock.md`
- `cold-storage-ground-reality-and-anti-speculation.md`

All protected delivery files, seasonal-periods.ts, and PR 1.3A–1.3D remain on HOLD until separately authorized under the applicable canonical rules.

## 5. Execution Efficiency

- Reuse approved plans, existing context, and verified evidence. Revalidate only affected information.
- Read relevant files and dependencies. Avoid repeated repository-wide discovery.
- Execute related changes in cohesive batches. Parallelize independent work where beneficial and safe.
- Match reasoning, investigation, and verification effort to actual risk and complexity.
- Avoid redundant audits, plans, builds, tests, CI polling, and documentation.
- Keep temporary verification artifacts isolated from production code and unrelated commits.
- If execution exceeds 30 minutes, provide a concise progress update at the next safe opportunity.
- Report only material changes, verification results, business impact, blockers, and required approvals.

## 6. Completion & Stop Conditions

- Complete the approved scope and verify requirements, behavioral parity, and mandatory governance.
- Inspect the actual Git diff before completion to prevent unauthorized additions and unrelated changes.
- Do not treat passing tests or reduced line counts alone as proof of completion.
- Stop after completing the approved task and reaching its required acceptance boundary.
- Do not automatically start another audit, refactoring batch, investigation, or roadmap.
- Report unrelated findings once without expanding the current scope.
- If blocked, identify the specific blocker and required decision instead of repeating unsuccessful work.

## Core Principle

Flexible Business Requirements. Strict Architecture Governance. Centralized Responsibilities. Verified Business Correctness. Efficient Execution.
