#!/usr/bin/env bash
# Anti-Speculation & Cold Storage Ground Reality Governance (Permanent).
#
# Prevents flawed developer assumptions ("డెవలపర్ చేసిన తప్పుడు ఊహ") contrary to
# physical cold storage ground reality in AP/Telangana (Guntur, Khammam):
#
# 1. Storage Rent & Hamali Only: Zero merchandise/bardana bag sales in active UI forms.
# 2. Inward Intake: Zero Small/Big bag classification at Inward intake.
# 3. Chamber Exit & Repack: Zero bureaucratic 1:1 gates or speculative variance justifications.
# 4. Internal Movement: Zero synthetic rent carry-forward polluting surviving target GRNs.
# 5. Ownership Transfer: In-situ administrative transfer (chamber defaults to current chamber).
# 6. Logistics Marks SSOT: Storage Mark is read-only Lot identity derived from GRN.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXIT=0
fail() { echo "[GROUND-REALITY-VIOLATION] $1"; EXIT=1; }

echo "=== COLD STORAGE GROUND REALITY & ANTI-SPECULATION AUDIT ==="

# Rule document & system instruction invariants
RULE="$ROOT/.agents/rules/cold-storage-ground-reality-and-anti-speculation.md"
if [ ! -f "$RULE" ]; then
  fail "Ground reality rule document missing: $RULE"
fi

if ! grep -q "cold-storage-ground-reality-and-anti-speculation.md" "$ROOT/AGENTS.md"; then
  fail "AGENTS.md does not reference cold-storage-ground-reality-and-anti-speculation.md"
fi

# Invariant 1: Zero merchandise / bardana bag charges in active UI form components
if grep -rnE "newBagsSupplied|newBagRate|totalBardanaCharge" \
  "$ROOT/packages/frontend/src/app/grns/components/GrnSortingStep2Repack.tsx" \
  "$ROOT/packages/frontend/src/app/grns/components/MergeStep4RepackSection.tsx" 2>/dev/null; then
  fail "Prohibited merchandise/bardana charge fields detected in active repack UI components (Invariant 1 violated)."
fi

# Invariant 2: Zero Small/Big bag classification during Inward intake & never leak ledger placeholders in Outward
if grep -rnE "create-small-bags|create-big-bags" \
  "$ROOT/packages/frontend/src/app/grns/components/CreateGrnModal.tsx" 2>/dev/null; then
  fail "Prohibited Small/Big bag classification fields detected in Inward intake form (Invariant 2 violated)."
fi
if grep -rnE "\(Avail:\s*\{summary\.available(Small|Big)Bags\}\)" \
  "$ROOT/packages/frontend/src/app/deliveries/components/DeliveryStandardSbFields.tsx" 2>/dev/null; then
  fail "Unguarded ledger placeholder availability detected in DeliveryStandardSbFields.tsx (Invariant 2 violated)."
fi

# Invariant 3: Zero bureaucratic repack variance gates or warning labels
if grep -rnE "repackVarianceReason|Repacking Net Variance|Repack Net Variance" \
  "$ROOT/packages/frontend/src/app/grns/components/MergeStep4RepackSection.tsx" \
  "$ROOT/packages/frontend/src/app/grns/components/GrnSortingStep2Repack.tsx" 2>/dev/null; then
  fail "Prohibited bureaucratic variance justification inputs detected in repack UI components (Invariant 3 violated)."
fi

# Invariant 4: Zero synthetic rent carry-forward on lot merges
MERGE_HANDLER="$ROOT/packages/backend/src/modules/internal-movement/handlers/merge-grn.handler.ts"
if [ ! -f "$MERGE_HANDLER" ]; then
  fail "merge-grn.handler.ts is missing!"
fi

if ! grep -q "finalCarriedRent = 0;" "$MERGE_HANDLER"; then
  fail "Synthetic rent carry-forward lock (finalCarriedRent = 0) missing in merge-grn.handler.ts (Invariant 4 violated)."
fi

# Invariant 5: In-situ administrative ownership transfer
TRANSFER_CONFIRM="$ROOT/packages/frontend/src/app/grns/components/TransferStep3Confirm.tsx"
if [ ! -f "$TRANSFER_CONFIRM" ]; then
  fail "TransferStep3Confirm.tsx is missing!"
fi

if ! grep -q "destinationChamber || currentGrn.chamber" "$TRANSFER_CONFIRM"; then
  fail "Ownership transfer does not default to in-situ current chamber in TransferStep3Confirm.tsx (Invariant 5 violated)."
fi

# Invariant 6: Storage Mark SSOT is read-only
MERGE_REPACK_SECTION="$ROOT/packages/frontend/src/app/grns/components/MergeStep4RepackSection.tsx"
if [ ! -f "$MERGE_REPACK_SECTION" ]; then
  fail "MergeStep4RepackSection.tsx is missing!"
fi

if ! grep -q "readOnly" "$MERGE_REPACK_SECTION" || ! grep -q "merge-storage-mark" "$MERGE_REPACK_SECTION"; then
  fail "Storage mark read-only protection missing in MergeStep4RepackSection.tsx (Invariant 6 violated)."
fi

if [ "$EXIT" -eq 0 ]; then
  echo "[PASS] All Cold Storage Ground Reality & Anti-Speculation invariants are intact and locked."
fi
exit "$EXIT"
