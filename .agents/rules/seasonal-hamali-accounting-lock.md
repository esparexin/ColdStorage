# Permanent Rule: Seasonal Hamali Accounting Lock & Confirmation Guard

**Scope**: `packages/contracts/src/seasonal-periods.ts`, outward rent calculation, delivery bill calculation, merge settlements, and all agent modifications  
**Status**: ACTIVE, PERMANENT & MANDATORY — NO EXCEPTIONS WITHOUT AUTHORIZATION KEY

---

## 1. Frozen Hamali & Subscription Accounting Invariants

Inward Hamali is a strictly one-time gate intake charge (same per-bag rate across Small, Big, and Hybrid) that applies **only once per bag lifecycle** and is never multiplied by months, seasons, or renewals.

1. **All Configured Rates Are Hamali-Inclusive**:
   - All configured `Seasonal`, `Seasonal_3M` and `Monthly` subscription rates and manual `Hybrid` prices are Hamali-inclusive and must satisfy `subscriptionRate > applicableHamaliRate` via `validateSubscriptionRateAboveHamali`.
2. **First Eligible Subscription (`isFirstEligible`)**:
   - The first eligible subscription in a bag lifecycle (`Monthly`, `Seasonal`, or `Seasonal_3M`) uses the complete agreed inclusive rate (Rent + one-time Hamali).
3. **Subsequent Subscriptions (Net Storage Rate Only)**:
   - All subsequent subscriptions (subsequent `SEASON` renewals, `JANUARY`/`FEBRUARY` renewals, subsequent `Monthly` cycles, and `Seasonal_3M` extra months) use `deriveNetStorageRate` (`inclusiveRate - boundaryHamaliRate`), incurring `₹0` additional Hamali.
   - Already-generated Hamali must never be generated again regardless of payment status; physical Repacking (`GENERATE` / `DEFER`) starts a new bag lifecycle while preserving non-repacked Sorting, Merge, and Ownership Transfer exclusions.
4. **Hybrid & Breakdown Presentation**:
   - Hybrid outward pricing unifies onto the same centralized multi-period S/B SSOT (`calculateOutwardSeasonalBreakdown`, `computeBoundaryMonthlyOutwardRent`, `calculateRentAmount`) using Hybrid agreed/manual rates (`resolveOutwardHybridAgreement`, `validateOutwardHybridRates`), preserving one-time Hamali and existing settlement exclusions.
   - Without repacking, use the entered outward price only for the current Physical Outward and retain it on the bill. Never infer or change the remaining stock’s bag type or price.
   - With repacking, bind the entered price to the resulting Hybrid stock. Subsequent Outwards of that stock use its price. Apply the same rule to Sorting & Repacking, Merge into Existing GRN and Ownership Transfer. A move alone cannot set a new price.
   - Use `packages/contracts` for selection, validation and calculation in both clients and server. No separate `hybridSubscriptions` single-period outward override or Small/Big commodity-rate fallback.
   - For subscription-based pricing, Outward breakdowns group consecutive `Jan <year>` + `Feb <year>` into a single `Jan - Feb <year>` row (keeping standalone `Jan <year>` / `Feb <year>` when only one applies) without altering total rent, and never append redundant customer-facing footer summary rows alongside itemized inclusive rows.

---

## 2. Verified Baseline & Hard Confirmation Lock

- **Verified Behavioral Reference Baseline**: Branch `fix/repack-duplicate-rent-hamali` at commit `265caf76` (owner-confirmed manual functional testing passed; 2,376 automated tests, 0 line-budget exceptions, and mandatory verification gates passed). This commit is a verified behavioral reference, not a permanent source-code version lock; future explicitly approved corrections may establish a newer verified baseline.

> The owner-verified billing behavior established at commit `265caf76` is the protected functional reference baseline. Preserve its approved business rules, centralized contracts, calculations, rate resolution, lifecycle accounting, historical financial integrity and regression coverage. Any change affecting this protected behavior requires explicit owner approval through the existing protected-scope authorization mechanism. General refactoring, architecture, centralization or optimization requests do not constitute such approval.

- **Protected-Scope Authorization & Enforcement**: Changes affecting `seasonal-periods.ts`, outward billing, or this protected baseline require explicit owner approval under `.agents/rules/architecture-and-business-logic-protection.md` together with confirmation code `CONFIRM_UNLOCK_HAMALI_2026` (`UNLOCK_SEASONAL_HAMALI_KEY="CONFIRM_UNLOCK_HAMALI_2026"` for `scripts/check-seasonal-hamali-lock.sh` in `npm run hygiene`).

---

## 3. Protected Outward Billing Scope

**Scope**:

- Backend Outward Handlers: `packages/backend/src/modules/delivery/`
- Delivery Helpers & SSOT: `packages/backend/src/modules/delivery/handlers/delivery-rent.helper.ts`, `create-delivery.handler.ts`
- Frontend Outward UI & Breakdown: `packages/frontend/src/app/deliveries/`

**Rules**:

1. **Outward Billing Logics**: Outward delivery handlers, rent plan derivations, challan numbering, gate pass assignments, settlement reconciliation, `resolveDeliveryPlan`, `resolveFirstSeasonOutwardShare`, and outward seasonal breakdown integration remain locked under Section 2.
2. **UI & Breakdown Presentation**: The canonical outward delivery wizard, bag selection, rent breakdown modal, and receipt generation are preserved verbatim under Section 2.

## 4. Physical Outward rent breakdown freeze

Do not change Physical Outward through the UI, API, shared rates or period logic, ledger,
database schema, migrations, stored records, print templates or indirect dependencies.
Preserve every period, bag category, historical rate, partial and final release, one-time
Hamali, receipt and total. This freeze concerns code and data changes. Normal authorized
Gate Pass operations continue. Do not run manual corrections or backfills under this task.

Before editing shared helpers, check all Outward callers. If the work would affect
Physical Outward, stop and report the impact. A previous confirmation code, a PR
description or a routine approval cannot lift this freeze. Any exception needs a separate
explicit owner decision and reviewed governance change before the application change.
The automatic path list in `scripts/governance-pr-outward-lock.cjs` is a minimum.
Review indirect dependencies even when the path check passes.
