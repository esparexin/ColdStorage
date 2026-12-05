# Permanent Rule: Seasonal Hamali Accounting Lock & Confirmation Guard

**Scope**: `packages/contracts/src/seasonal-periods.ts`, outward rent calculation, delivery bill calculation, merge settlements, and all agent modifications  
**Status**: ACTIVE, PERMANENT & MANDATORY — NO EXCEPTIONS WITHOUT AUTHORIZATION KEY

---

## 1. Frozen Hamali & Subscription Accounting Invariants

Inward Hamali is a strictly one-time gate intake charge (same per-bag rate across Small, Big, and Hybrid) that applies **only once per bag lifecycle** and is never multiplied by months, seasons, or renewals.

1. **All Configured Rates Are Hamali-Inclusive**:
   - All configured `Seasonal`, `Seasonal_3M`, `Monthly`, and manual `Hybrid` subscription rates are Hamali-inclusive and must satisfy `subscriptionRate > applicableHamaliRate` via `validateSubscriptionRateAboveHamali`.
2. **First Eligible Subscription (`isFirstEligible`)**:
   - The first eligible subscription in a bag lifecycle (`Monthly`, `Seasonal`, or `Seasonal_3M`) uses the complete agreed inclusive rate (Rent + one-time Hamali).
3. **Subsequent Subscriptions (Net Storage Rate Only)**:
   - All subsequent subscriptions (subsequent `SEASON` renewals, `JANUARY`/`FEBRUARY` renewals, subsequent `Monthly` cycles, and `Seasonal_3M` extra months) use `deriveNetStorageRate` (`inclusiveRate - boundaryHamaliRate`), incurring `₹0` additional Hamali.
   - Already-generated Hamali must never be generated again regardless of payment status; physical Repacking (`GENERATE` / `DEFER`) starts a new bag lifecycle while preserving non-repacked Sorting, Merge, and Ownership Transfer exclusions.
4. **Hybrid & Breakdown Presentation**:
   - Hybrid billing uses applicable agreed/manual Hybrid rates without falling back to Small/Big commodity rates.
   - Outward breakdowns display individual monthly subscription rows (`Jan <year>`, `Feb <year>`) and never append redundant customer-facing footer summary rows alongside itemized inclusive rows.

---

## 2. Hard Confirmation & Password Lock

**NO AGENT OR PROCESS MAY MODIFY, REFACTOR, SIMPLIFY, OR REVERT THIS LOGIC.**

- **Blind Changes Prohibited**: It is strictly forbidden to alter `calculateOutwardSeasonalBreakdown`, `seasonal-periods.ts`, or any derived outward seasonal rate calculation without the explicit confirmation code from the user.
- **Authorization Code**: Any proposed modification to this logic MUST require the user to explicitly provide the authorization confirmation code:
  ```
  CONFIRM_UNLOCK_HAMALI_2026
  ```
- **Automated Enforcement**: `scripts/check-seasonal-hamali-lock.sh` runs as a mandatory gate in `npm run hygiene`. If `seasonal-periods.ts` is tampered with without passing `UNLOCK_SEASONAL_HAMALI_KEY="CONFIRM_UNLOCK_HAMALI_2026"`, `npm run hygiene` will immediately abort with exit code 1.

---

## 3. Outward Features, Functions & Backend Logics Freeze

**Scope**:
- Backend Outward Handlers: `packages/backend/src/modules/delivery/`
- Delivery Helpers & SSOT: `packages/backend/src/services/delivery-rent.helper.ts`, `create-delivery.handler.ts`
- Frontend Outward UI & Breakdown: `packages/frontend/src/app/deliveries/`

**Rules**:
1. **Zero Modifications to Outward Backend Logics**: Handlers for outward deliveries, rent plan derivations, challan numbering, gate pass assignments, and settlement reconciliation are completely locked.
2. **Zero Modifications to Outward Calculation Flow**: Do not touch `resolveDeliveryPlan`, `resolveFirstSeasonOutwardShare`, or the outward seasonal breakdown integration.
3. **Zero UI Redesigns or Field Removals**: The canonical outward delivery wizard, bag selection, rent breakdown modal, and receipt generation are preserved verbatim.
4. **Permanent Enforcement**: No agent may change, refactor, or adjust outward backend logic or features without explicit user instruction accompanied by `CONFIRM_UNLOCK_HAMALI_2026`.
