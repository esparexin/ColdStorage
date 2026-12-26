#!/usr/bin/env bash
# Canonical Architecture Governance & Business Logic Protection SSOT Integrity Check.
# Verifies presence, non-emptiness, canonical non-duplicating references, and core
# anti-weakening invariants across the governance SSOT and protected enforcement files.
# Note: Static structural checks detect missing/emptied/weakened governance files; they do
# not replace human business-owner semantic review and acceptance.
set -euo pipefail

DEFAULT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="${COLDSTORAGE_ROOT:-$DEFAULT_ROOT}"
EXIT=0
fail() { echo "[GOVERNANCE-SSOT-VIOLATION] $1"; EXIT=1; }

echo "=== GOVERNANCE SSOT & ANTI-WEAKENING INTEGRITY AUDIT ==="

SSOT="$ROOT/.agents/rules/architecture-and-business-logic-protection.md"
AGENTS="$ROOT/AGENTS.md"
ARCH="$ROOT/ARCHITECTURE.md"
PR_TEMPLATE="$ROOT/.github/PULL_REQUEST_TEMPLATE.md"

# 1. Canonical SSOT existence and non-empty check
if [ ! -f "$SSOT" ]; then
  fail "Canonical governance SSOT missing: .agents/rules/architecture-and-business-logic-protection.md"
elif [ ! -s "$SSOT" ]; then
  fail "Canonical governance SSOT is empty: .agents/rules/architecture-and-business-logic-protection.md"
fi

# 2. Existing specialized rules and architecture locks must remain intact and non-empty
REQUIRED_GOVERNANCE_FILES=(
  ".agents/rules/strict-evidence-and-zero-assumptions.md"
  ".agents/rules/anti-overengineering-and-form-integrity.md"
  ".agents/rules/cold-storage-ground-reality-and-anti-speculation.md"
  ".agents/rules/seasonal-hamali-accounting-lock.md"
  ".agents/rules/shared-component-reuse.md"
  ".agents/rules/ui-ssot.md"
  "docs/00-p0-lock.md"
  "docs/governance/exception-approvals.md"
  "dangerfile.ts"
  "scripts/governance-pr-declarations.cjs"
  "scripts/governance-pr-checks.cjs"
  "scripts/governance-pr-outward-lock.cjs"
  "scripts/hygiene-audit.sh"
  "scripts/check-line-budget.sh"
  "scripts/line-budget-baseline.json"
  "scripts/check-seasonal-hamali-lock.sh"
  "scripts/check-anti-speculation.sh"
  ".github/CODEOWNERS"
  ".github/PULL_REQUEST_TEMPLATE.md"
  ".github/workflows/coldstorage-ci.yml"
  ".github/workflows/governance-health-check.yml"
  ".github/workflows/dangerjs-governance.yml"
  ".github/workflows/backend-governance.yml"
)

for rel in "${REQUIRED_GOVERNANCE_FILES[@]}"; do
  if [ ! -s "$ROOT/$rel" ]; then
    fail "Protected governance file missing or empty: $rel"
  fi
done

# 3. Canonical references without full-text duplication
if [ -f "$AGENTS" ]; then
  if ! grep -q "architecture-and-business-logic-protection.md" "$AGENTS"; then
    fail "AGENTS.md missing reference to .agents/rules/architecture-and-business-logic-protection.md"
  fi
  for rule_name in \
    strict-evidence-and-zero-assumptions.md \
    anti-overengineering-and-form-integrity.md \
    cold-storage-ground-reality-and-anti-speculation.md \
    seasonal-hamali-accounting-lock.md \
    shared-component-reuse.md \
    ui-ssot.md; do
    if ! grep -q "$rule_name" "$AGENTS"; then
      fail "AGENTS.md missing specialized rule reference: $rule_name"
    fi
  done
  if grep -q "Supreme Governing Principle" "$AGENTS" || grep -q "Mandatory Finding Classification" "$AGENTS"; then
    fail "AGENTS.md duplicates canonical SSOT sections instead of referencing them"
  fi
  AGENTS_LINES=$(wc -l < "$AGENTS" | tr -d ' ')
  if [ "$AGENTS_LINES" -gt 100 ]; then
    fail "AGENTS.md exceeds concise entry-point limit ($AGENTS_LINES > 100 lines); keep detailed rules in .agents/rules/"
  fi
else
  fail "AGENTS.md is missing"
fi

if [ -f "$ARCH" ]; then
  if ! grep -q "architecture-and-business-logic-protection.md" "$ARCH"; then
    fail "ARCHITECTURE.md missing reference to .agents/rules/architecture-and-business-logic-protection.md"
  fi
  if ! grep -q "docs/00-p0-lock.md" "$ARCH" || ! grep -q "AGENTS.md" "$ARCH"; then
    fail "ARCHITECTURE.md missing canonical entry/lock references"
  fi
  if grep -q "Supreme Governing Principle" "$ARCH" || grep -q "Mandatory Finding Classification" "$ARCH"; then
    fail "ARCHITECTURE.md duplicates canonical SSOT sections instead of referencing them"
  fi
else
  fail "ARCHITECTURE.md is missing"
fi

if [ -f "$PR_TEMPLATE" ]; then
  if ! grep -q "architecture-and-business-logic-protection.md" "$PR_TEMPLATE"; then
    fail ".github/PULL_REQUEST_TEMPLATE.md missing reference to .agents/rules/architecture-and-business-logic-protection.md"
  fi
  if grep -q "Supreme Governing Principle" "$PR_TEMPLATE"; then
    fail ".github/PULL_REQUEST_TEMPLATE.md duplicates canonical SSOT contents"
  fi
  if ! grep -qF "Financial & Historical Billing Verification" "$PR_TEMPLATE"; then
    fail ".github/PULL_REQUEST_TEMPLATE.md missing required Financial & Historical Billing Verification field"
  fi
fi

# 4. Mandatory SSOT clauses must not be removed or weakened
if [ -s "$SSOT" ]; then
  REQUIRED_SSOT_CLAUSES=(
    "MANDATORY — NO EXCEPTIONS WITHOUT EXPLICIT BUSINESS OWNER APPROVAL"
    "Architecture stabilization is NOT authorization to redesign the ColdStorage business"
    "When business requirements are unknown, incomplete, contradictory, or unclear: STOP, EXPLAIN, ASK, and WAIT."
    "Stock and Inventory"
    "GRN and Inward"
    "Delivery and Outward"
    "Monthly, Seasonal, and Hybrid Rent"
    "Hamali Accounting"
    "Ownership Transfer"
    "Payments and settlements"
    "ARCHITECTURAL DEFECT"
    "BUSINESS LOGIC DEFECT"
    "INTENTIONAL BUSINESS LOGIC"
    "LOCKED BUSINESS LOGIC"
    "NONE"
    "POTENTIAL"
    "CONFIRMED"
    "UNKNOWN"
    "Until all five conditions are satisfied, the task must remain on HOLD"
    "Approval to audit is not approval to implement"
    "Approval to implement is not approval to merge, deploy, migrate, or modify production data"
    "Logic location may change. Approved business meaning and results must not change."
    "AWAITING OWNER ACCEPTANCE"
    "Production database mutations"
    "PR 1.3A–1.3D"
    "Do not remove, weaken, bypass, reinterpret, or override this governance rule"
    "Business correctness takes absolute priority"
    "minimal Git preflight"
    "Financial verification"
    "Historical Billing Integrity"
    "authoritative persisted historical financial information"
  )
  for clause in "${REQUIRED_SSOT_CLAUSES[@]}"; do
    if ! grep -qF "$clause" "$SSOT"; then
      fail "Mandatory SSOT requirement missing or weakened in architecture-and-business-logic-protection.md: $clause"
    fi
  done
fi

# 5. Anti-weakening checks on existing locks and enforcement infrastructure
if [ -s "$ROOT/.agents/rules/seasonal-hamali-accounting-lock.md" ]; then
  if ! grep -q "CONFIRM_UNLOCK_HAMALI_2026" "$ROOT/.agents/rules/seasonal-hamali-accounting-lock.md"; then
    fail "CONFIRM_UNLOCK_HAMALI_2026 lock removed or altered in seasonal-hamali-accounting-lock.md"
  fi
fi

for rule in \
  ".agents/rules/strict-evidence-and-zero-assumptions.md" \
  ".agents/rules/cold-storage-ground-reality-and-anti-speculation.md"; do
  if [ -s "$ROOT/$rule" ] && ! grep -q "ACTIVE, PERMANENT & MANDATORY" "$ROOT/$rule"; then
    fail "Mandatory active status weakened in $rule"
  fi
done

if [ -s "$ROOT/scripts/check-line-budget.sh" ]; then
  for tier in '"page_shell": 100' '"custom_hook": 150' '"ui_component": 150' '"backend_handler": 200' '"other_source": 250'; do
    if ! grep -qF "$tier" "$ROOT/scripts/check-line-budget.sh"; then
      fail "Line-budget tier threshold altered or weakened in scripts/check-line-budget.sh: $tier"
    fi
  done
fi

if [ -s "$ROOT/scripts/hygiene-audit.sh" ]; then
  for required_gate in \
    "check-line-budget.sh" \
    "check-seasonal-hamali-lock.sh" \
    "check-anti-speculation.sh" \
    "check-db-connection-governance.sh" \
    "check-governance-ssot.sh"; do
    if ! grep -qF "$required_gate" "$ROOT/scripts/hygiene-audit.sh"; then
      fail "Mandatory gate missing from scripts/hygiene-audit.sh: $required_gate"
    fi
  done
fi

if [ -s "$ROOT/scripts/line-budget-baseline.json" ]; then
  if ! python3 -c "import json, sys; data = json.load(open(sys.argv[1])); assert isinstance(data, dict)" "$ROOT/scripts/line-budget-baseline.json" 2>/dev/null; then
    fail "scripts/line-budget-baseline.json is not valid JSON object"
  fi
fi

if [ -s "$ROOT/scripts/governance-pr-declarations.cjs" ]; then
  if ! grep -qF "Financial & Historical Billing Verification" "$ROOT/scripts/governance-pr-declarations.cjs"; then
    fail "Financial & Historical Billing Verification check missing in scripts/governance-pr-declarations.cjs"
  fi
fi

if [ -s "$ROOT/scripts/governance-pr-checks.cjs" ]; then
  for pr_guard in \
    "AUTHORIZED_OWNER_LOGINS = ['esparexin']" \
    "lockedOutwardFiles(allChangedFiles, revisions)" \
    "LOCKED_DELIVERY_HAMALI_MATCHERS" \
    "CRITICAL_NON_DELETABLE_GOVERNANCE" \
    "FINANCIAL_BILLING_MATCHERS" \
    "CONFIRM_UNLOCK_HAMALI_2026"; do
    if ! grep -qF "$pr_guard" "$ROOT/scripts/governance-pr-checks.cjs"; then
      fail "PR governance guard missing or weakened in scripts/governance-pr-checks.cjs: $pr_guard"
    fi
  done
fi

for file in scripts/check-seasonal-hamali-lock.sh .github/workflows/dangerjs-governance.yml; do
  grep -qF 'governance-pr-outward-lock.cjs' "$ROOT/$file" || fail "Physical Outward lock missing in $file"
done

if [ -s "$ROOT/.github/CODEOWNERS" ]; then
  for owner_rule in ".agents/rules/ @esparexin" "/packages/contracts/ @esparexin"; do
    if ! grep -qF "$owner_rule" "$ROOT/.github/CODEOWNERS"; then
      fail "Required owner guard missing in .github/CODEOWNERS: $owner_rule"
    fi
  done
fi

if [ "$EXIT" -eq 0 ]; then
  echo "[PASS] Governance SSOT, canonical references, and anti-weakening checks passed."
fi
exit "$EXIT"
