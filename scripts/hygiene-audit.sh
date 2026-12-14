#!/usr/bin/env bash
# P1 repository hygiene audit — checks for forbidden legacy, duplicate, or placeholder patterns.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXIT=0
fail() { echo "HYGIENE-FAIL: $1"; EXIT=1; }

echo "== hygiene audit: $ROOT =="

# 1. Forbidden filename patterns (case-insensitive)
if find "$ROOT" -path "$ROOT/node_modules" -prune -o -path "$ROOT/packages/*/node_modules" -prune -o -path "$ROOT/.git" -prune -o -type f \( -iname "*final2*" -o -iname "old-*" -o -iname "*-old.*" -o -iname "*-old-*" -o -iname "*copy-*" -o -iname "*bak-*" \) -print | grep -q .; then
  fail "legacy/duplicate filename pattern found"
fi

# 2. Forbidden content markers in source.
# Scanned across .ts, .tsx and .mjs: a frontend page is exactly where placeholder or
# copy-paste debris tends to survive, and the previous *.ts-only scope could not see it.
PLACEHOLDER_PATTERNS="dummy|placeholder production logic|lorem ipsum|final2|TODO|FIXME|XXX|HACK:|coming soon|not implemented"
if grep -rniE "$PLACEHOLDER_PATTERNS" "$ROOT" \
  --include="*.ts" --include="*.tsx" --include="*.mjs" \
  --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.next 2>/dev/null \
  | grep -qv "hygiene-audit"; then
  grep -rniE "$PLACEHOLDER_PATTERNS" "$ROOT" \
    --include="*.ts" --include="*.tsx" --include="*.mjs" \
    --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.next | head -20
  fail "forbidden placeholder/leftover-work marker found"
fi

# 2b. debugger statements are dead debugging code.
if grep -rnE "^\s*debugger\s*;?\s*$" "$ROOT/packages" \
  --include="*.ts" --include="*.tsx" \
  --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.next 2>/dev/null; then
  fail "debugger statement found in source"
fi

# 3. No dist/coverage tracked in git
if git -C "$ROOT" ls-files | grep -E '(^|/)(dist|coverage)/' | grep -q .; then
  git -C "$ROOT" ls-files | grep -E '(^|/)(dist|coverage)/' | head -20
  fail "build artefacts (dist/coverage) must not be tracked in git"
fi

# 3b. No test fixtures/helpers leaked into production build output (dist/**/__tests__)
if find "$ROOT/packages" -type d -path "*/dist/__tests__" 2>/dev/null | grep -q .; then
  fail "test files or fixtures must not be compiled into production dist/ output"
fi

# 4. No .env secrets committed (any depth, and not just the exact .env name)
if git -C "$ROOT" ls-files | grep -E '(^|/)(\.env|\.env\.local|\.env\..*\.local)$' | grep -q .; then
  git -C "$ROOT" ls-files | grep -E '(^|/)(\.env|\.env\.local|\.env\..*\.local)$' | head -20
  fail "local .env files must not be committed (use .env.example)"
fi

# 5. Source file line-budget and ratchet audit
if ! bash "$ROOT/scripts/check-line-budget.sh"; then
  fail "source file line budget or ratchet constraint violated"
fi

# 6. Architecture boundaries & UI SSOT audit
if ! bash "$ROOT/scripts/check-architecture-boundaries.sh"; then
  fail "architecture boundary or UI SSOT constraint violated"
fi

# 7. Semantic accessibility (a11y) audit
if ! bash "$ROOT/scripts/check-accessibility.sh"; then
  fail "accessibility governance constraint violated"
fi

# 8. Backend SSOT & cycle audit (permanent, R8). Never bypass without explicit authorization.
if ! bash "$ROOT/scripts/check-backend-ssot.sh"; then
  fail "backend SSOT constraint violated"
fi
if ! bash "$ROOT/scripts/check-backend-cycles.sh"; then
  fail "backend cycle/boundary constraint violated"
fi

# 9. Backup collector coverage (BKP-04, permanent). See docs/governance/exception-approvals.md.
if ! bash "$ROOT/scripts/check-backup-coverage.sh"; then
  fail "backup coverage constraint violated"
fi

# 10. DB connection governance (DB-01, permanent).
if ! bash "$ROOT/scripts/check-db-connection-governance.sh"; then
  fail "DB connection governance constraint violated"
fi

# 11. W6 preventive controls. Each of these was written against a defect that
# reached production or shipped green, and each is verified to fail when its
# defect is deliberately reintroduced.
for gate in \
  check-money-ssot.sh \
  check-permission-coverage.sh \
  check-backup-restore-parity.sh \
  check-async-boundary.sh \
  check-contract-shadow.sh \
  check-endpoint-wiring.sh \
  check-numeric-hygiene.sh \
  check-dead-css.sh \
  check-spacing-tokens.sh \
  check-seasonal-hamali-lock.sh \
  check-anti-speculation.sh \
  check-governance-ssot.sh ; do
  if ! bash "$ROOT/scripts/$gate"; then
    fail "$gate failed"
  fi
done

# 12. Deterministic positive/negative governance enforcement tests
if ! node --test "$ROOT/scripts/__tests__/ssot-integrity.test.mjs" "$ROOT/scripts/__tests__/danger-governance.test.mjs" \
  "$ROOT/scripts/__tests__/outward-exception.test.mjs"; then
  fail "governance enforcement tests failed"
fi

if [ "$EXIT" -eq 0 ]; then echo "hygiene: PASS"; else echo "hygiene: FAIL"; fi
exit "$EXIT"

