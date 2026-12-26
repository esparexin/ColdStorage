#!/usr/bin/env bash
# Seasonal Hamali Logic Lock Governance (Permanent).
#
# Prevents unauthorized or blind alteration of the centralized First Eligible Subscription Hamali logic:
# 1. First eligible subscription (Monthly, Seasonal, or Seasonal_3M) uses complete inclusive rate (Rent + 1x Hamali).
# 2. All subsequent subscriptions (subsequent SEASONs, JANUARY/FEBRUARY renewals, Monthly renewals) deduct Hamali.
# 3. Already-generated Hamali (hamaliAlreadySettled) deducts Hamali from every period without re-charging.
#
# To authorize an intentional modification, the environment variable UNLOCK_SEASONAL_HAMALI_KEY
# must match the documented confirmation code "CONFIRM_UNLOCK_HAMALI_2026".
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXIT=0
fail() { echo "[SEASONAL-HAMALI-LOCK-VIOLATION] $1"; EXIT=1; }

TARGET="$ROOT/packages/contracts/src/seasonal-periods.ts"

if [ ! -f "$TARGET" ]; then
  fail "seasonal-periods.ts is missing!"
fi

# The older seasonal authorization cannot override the physical Outward freeze.
(cd "$ROOT" && node scripts/governance-pr-outward-lock.cjs)

# If unlock confirmation key is provided, bypass the seasonal statement check only
if [ "${UNLOCK_SEASONAL_HAMALI_KEY:-}" = "CONFIRM_UNLOCK_HAMALI_2026" ]; then
  echo "[PASS] Seasonal Hamali Lock temporarily bypassed via authorized confirmation key."
  exit 0
fi

# Required invariant statements in seasonal-periods.ts:
if ! grep -qF "const originPeriodKey = elapsed[0]?.key;" "$TARGET"; then
  fail "originPeriodKey resolution is missing in seasonal-periods.ts. Inward Hamali must identify the first elapsed period."
fi

if ! grep -qF "const firstEligibleKey = params.hamaliAlreadySettled ? undefined : originPeriodKey;" "$TARGET"; then
  fail "firstEligibleKey resolution is missing in seasonal-periods.ts. First Eligible Subscription & already-settled gating must be enforced."
fi

if ! grep -qF "const isFirstEligible = firstEligibleKey != null && p.key === firstEligibleKey;" "$TARGET"; then
  fail "isFirstEligible check is missing in seasonal-periods.ts. First eligible period must be explicitly differentiated from subsequent renewals."
fi

if ! grep -qF "const monthlySmall = deductSub ? deriveNetStorageRate(params.monthlyRates.small, params.hamaliRate) : params.monthlyRates.small;" "$TARGET"; then
  fail "monthlySmall net derivation was altered in seasonal-periods.ts. Subsequent monthly periods must deduct Hamali."
fi

if ! grep -qF "const monthlyBig = deductSub ? deriveNetStorageRate(params.monthlyRates.big, params.hamaliRate) : params.monthlyRates.big;" "$TARGET"; then
  fail "monthlyBig net derivation was altered in seasonal-periods.ts. Subsequent monthly periods must deduct Hamali."
fi

if ! grep -qF "(isFirstEligible ? params.seasonalRates.small : seasonalSmall)" "$TARGET"; then
  fail "sRate seasonal derivation was altered in seasonal-periods.ts!"
fi

if ! grep -qF "(isFirstEligible ? params.monthlyRates.small : monthlySmall)" "$TARGET"; then
  fail "sRate monthly derivation was altered in seasonal-periods.ts!"
fi

if ! grep -qF "(isFirstEligible ? params.seasonalRates.big : seasonalBig)" "$TARGET"; then
  fail "bRate seasonal derivation was altered in seasonal-periods.ts!"
fi

if ! grep -qF "(isFirstEligible ? params.monthlyRates.big : monthlyBig)" "$TARGET"; then
  fail "bRate monthly derivation was altered in seasonal-periods.ts!"
fi

# Required invariant checks on Outward Delivery backend logic:
DELIVERY_HANDLER="$ROOT/packages/backend/src/modules/delivery/handlers/create-delivery.handler.ts"
if [ ! -f "$DELIVERY_HANDLER" ]; then
  fail "create-delivery.handler.ts is missing!"
fi

if ! grep -q "resolveFirstSeasonOutwardShare" "$DELIVERY_HANDLER"; then
  fail "resolveFirstSeasonOutwardShare missing in create-delivery.handler.ts. Outward delivery backend logic was altered!"
fi

if ! grep -q "deliveryRentCharge = Number((expectedRentCharge + hamaliShare).toFixed(2));" "$DELIVERY_HANDLER"; then
  fail "deliveryRentCharge calculation missing in create-delivery.handler.ts. Outward delivery backend logic was altered!"
fi

if [ "$EXIT" -eq 0 ]; then
  echo "[PASS] Seasonal Hamali accounting and Outward Delivery backend logics are intact and locked."
fi
exit "$EXIT"
