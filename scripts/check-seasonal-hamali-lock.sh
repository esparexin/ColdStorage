#!/usr/bin/env bash
# Seasonal Hamali Logic Lock Governance (Permanent).
#
# Prevents unauthorized or blind alteration of the core single-season Hamali accounting logic:
# 1. Initial intake season (isFirstSeason) uses net storage rate (rate - hamaliRate).
# 2. Subsequent renewal seasons (isRenewalSeason) use complete agreed seasonal rate without deducting Hamali.
# 3. Monthly extensions use monthly rates.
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

# If unlock confirmation key is provided, bypass check
if [ "${UNLOCK_SEASONAL_HAMALI_KEY:-}" = "CONFIRM_UNLOCK_HAMALI_2026" ]; then
  echo "[PASS] Seasonal Hamali Lock temporarily bypassed via authorized confirmation key."
  exit 0
fi

# Required invariant statements in seasonal-periods.ts:
if ! grep -q "firstSeasonKey = elapsed\.find((p) => p\.period === 'SEASON')?\.key;" "$TARGET"; then
  fail "firstSeasonKey resolution is missing in seasonal-periods.ts. Inward Hamali must identify the first intake season."
fi

if ! grep -q "isFirstSeason = p\.period === 'SEASON' && p\.key === firstSeasonKey;" "$TARGET"; then
  fail "isFirstSeason check is missing in seasonal-periods.ts. Inward Hamali may only be deducted on the initial intake season."
fi

if ! grep -q "isRenewalSeason = p\.period === 'SEASON' && p\.key !== firstSeasonKey;" "$TARGET"; then
  fail "isRenewalSeason check is missing in seasonal-periods.ts. Renewal seasons must be explicitly differentiated."
fi

if ! grep -q "sRate = isFirstSeason ? params\.seasonalRates\.small : isRenewalSeason ? seasonalSmall : params\.monthlyRates\.small;" "$TARGET"; then
  fail "sRate derivation was altered! Initial season must receive params.seasonalRates.small and renewal seasons receive seasonalSmall."
fi

if ! grep -q "bRate = isFirstSeason ? params\.seasonalRates\.big : isRenewalSeason ? seasonalBig : params\.monthlyRates\.big;" "$TARGET"; then
  fail "bRate derivation was altered! Initial season must receive params.seasonalRates.big and renewal seasons receive seasonalBig."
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
