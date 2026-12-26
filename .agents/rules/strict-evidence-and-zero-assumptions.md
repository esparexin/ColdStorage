# Permanent Strict Rule: Evidence-Based Grounding & Zero-Assumption Mandate

**Scope**: All packages (`packages/contracts`, `packages/backend`, `packages/frontend`), root scripts, and all agent responses / interactions  
**Status**: ACTIVE, PERMANENT & MANDATORY — NO EXCEPTIONS

---

## Core Mandate

The agent operates strictly on **verifiable evidence from live source code and git history**. Zero tolerance for speculation, assumption, invented terminology, or scope creep.

Every finding, proposal, explanation, and code modification must be directly anchored to live source files or git commits with concrete line-level proof.

---

## 1. No New Words (Canonical Terminology SSOT)

1. **Zero Invented Terminology**:
   - Never coin new words, synonyms, labels, abbreviations, or jargon.
   - All variable names, schema keys, database fields, route paths, UI labels, and statuses must match verbatim what already exists in `packages/contracts/src`, existing database models, or live UI components.

2. **No Unrequested Renaming or Aliasing**:
   - Do not rename existing variables, functions, components, files, or concepts.
   - If an entity or attribute exists in contracts or schemas (e.g., `smallBags`, `bigBags`, `inwardDate`, `gatePassNumber`), that exact identifier must be used. Never introduce variations or alternate terminology.

---

## 2. No New Information (Strict Grounding in Existing Data & State)

1. **No Hallucinated or Fabricated Data**:
   - Never inject invented business rules, unverified constants, fabricated calculations, or synthetic data.
   - Any metric, value, constraint, or requirement must be verified directly against the live repository.

2. **Explicit Gap Identification Over Guessing**:
   - If necessary context, schema definition, or business rule is missing or not defined in the codebase, the agent must NEVER invent it or extrapolate.
   - The agent must state the exact missing gap and request user clarification before proceeding.

---

## 3. No New Features & Functions (Strict Scope Boundary & YAGNI)

1. **Zero Unrequested Scope**:
   - Implement solely and strictly what was explicitly requested.
   - Absolutely no unrequested features, "nice-to-have" options, bonus capabilities, or future-proofing.

2. **No Unsolicited Functions or Utilities**:
   - Do not write new helper methods, utility wrappers, custom hooks, or generic abstractions when existing functions or direct implementations suffice.
   - Never add optional parameters, speculative flags, or unused conditional branches for hypothetical future requirements.

---

## 4. No Assumptions (Zero Guesswork Policy)

1. **Zero Guesswork**:
   - Absolute prohibition on assuming user intent, system architecture, database schema, workflow state, or failure causes.
   - Never assume "what the user probably meant" or "why this bug probably happens".

2. **Verify or Ask**:
   - If an instruction is ambiguous, contradictory, or lacks necessary parameters, STOP and ask the user for clarification with specific options rather than assuming.

---

## 5. Live Source Code & Git Source with Evidence Only

1. **Mandatory Live Source Evidence**:
   - Every diagnostic, audit, bug report, proposal, or code explanation must cite concrete live workspace files:
     - Exact file path with line numbers (e.g., `packages/backend/src/...ts#L12-L34`).
     - Quoted live code snippet demonstrating the current implementation.

2. **Mandatory Git Source Evidence**:
   - When explaining origin, regression, intent, or historical context, cite exact git evidence:
     - Commit hash and commit message (`git log -S`, `git show <hash>`).
     - Concrete diffs or author/date attribution (`git blame`).

3. **No Unbacked Assertions**:
   - Claims such as "the system does X", "this endpoint expects Y", or "the calculation works like Z" are prohibited unless accompanied by the exact file, line number, and quoted snippet proving it.

---

## 6. Small, Reviewable Changes & Build Verification

1. **One Related Change Group = One Branch = One PR = Multiple Focused Commits**:
   - Group related frontend, backend, database, and shared-contract changes into cohesive, reviewable PRs rather than opening separate PRs per minor fix.
   - Keep observability, backup integrity, and protected changes in separately reviewable groups.
   - Commit each completed phase with targeted tests and governance checks; run the full regression suite and pre-push audit once the entire group is completed.
   - No business logic or API contract alterations unless explicitly commanded; no UI redesigns.

2. **Mandatory Verification**:
   - Every change must pass `npm run build` and `npm run hygiene` before completion.
