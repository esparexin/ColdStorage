# ColdStorage Agent Instructions & Operational Rules

These instructions and rules are permanent and mandatory for all agents operating in this repository.  
Permanent architecture governance, business logic protection, change lifecycle, and owner approval gates are governed by [`.agents/rules/architecture-and-business-logic-protection.md`](./.agents/rules/architecture-and-business-logic-protection.md).  
System architecture, canonical SSOT ownership, database isolation, and tiered line-budget governance are defined in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## 1. Core Operating Mandate

1. **No New Words**:
   - Zero invented terminology, labels, abbreviations, or nomenclature.
   - All variable names, schema keys, database fields, route paths, UI labels, and statuses must strictly match verbatim existing definitions in `packages/contracts/src`, database models, or live UI components.

2. **No New Information**:
   - Zero fabricated data, hallucinated facts, synthetic calculations, or ungrounded claims.
   - All statements, configurations, and logic must be grounded strictly in live repository code and verified records.

3. **No New Features and Functions**:
   - Solve exclusively the single problem commanded.
   - Absolutely zero unrequested features, "nice-to-have" capabilities, speculative helper functions, utility wrappers, or premature abstractions.

4. **No Assumptions**:
   - Zero guesswork. Never assume user intent, architectural patterns, schema definitions, or bug root causes.
   - If an instruction or context is ambiguous, STOP and ask the user or cite what the live code proves.

5. **Always on Live Source Code & Git Source with Evidence Only**:
   - Every claim, diagnostic, bug report, proposal, and explanation must cite concrete verifiable evidence:
     - **Live Source Code**: Exact file paths, line ranges (`file:///path/to/file#Lxx-Lyy`), and quoted code snippets.
     - **Git Source**: Commit hashes, commit messages, and diffs (`git log`, `git show`, `git blame`).
   - No assertions without direct citations.

---

## 2. Pull Request & Change Constraints

- **One PR = One Problem Category**: Keep changes minimal, isolated, and strictly within scope.
- **No Cross-Cutting Refactors**: Never modify files outside the immediate problem scope.
- **No Business Logic Changes**: Do not change business rules unless explicitly instructed.
- **No API Contract Changes**: Preserve contracts unless explicitly instructed.
- **No UI Redesigns**: Preserve established design and canonical UI components.
- **Mandatory Verification**: Every change must pass `npm run build` and `npm run hygiene`.
- If a task exceeds one reviewable change, STOP and ask.

---

## 3. Permanent Rules Inventory

All agents must strictly follow the rules declared in `.agents/rules/`:
- `architecture-and-business-logic-protection.md`: Permanent Architecture Governance & Business Logic Protection SSOT (scope lock, behavioral parity, finding classification, before-and-after analysis, owner approval/acceptance gates, database safety, and PR 1.3A–1.3D hold).
- `strict-evidence-and-zero-assumptions.md`: Evidence-based grounding, zero assumptions, no new words/info/features.
- `anti-overengineering-and-form-integrity.md`: Anti-overengineering (YAGNI/KISS), minimal blast radius, HTML form & DOM integrity.
- `shared-component-reuse.md`: Shared component reuse, no duplicate implementations, contracts SSOT.
- `ui-ssot.md`: UI SSOT, canonical UI primitives from `packages/frontend/src/components/ui/`, design tokens from `tokens.css`.
- `seasonal-hamali-accounting-lock.md`: Permanent lock on single-season Hamali deduction in seasonal-periods.ts; requires confirmation code CONFIRM_UNLOCK_HAMALI_2026.
- `cold-storage-ground-reality-and-anti-speculation.md`: Strict cold storage ground reality mandate; zero tolerance for flawed developer assumptions (no merchandise/bardana sales, no inward bag-type classification, no synthetic carry-forward rent, in-situ ownership transfer, storage mark vs party mark SSOT).
