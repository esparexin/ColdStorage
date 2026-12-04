# Permanent Rule: Seasonal Hamali Accounting Lock & Confirmation Guard

**Scope**: `packages/contracts/src/seasonal-periods.ts`, outward rent calculation, delivery bill calculation, merge settlements, and all agent modifications  
**Status**: ACTIVE, PERMANENT & MANDATORY — NO EXCEPTIONS WITHOUT AUTHORIZATION KEY

---

## 1. Frozen Seasonal Hamali Accounting Invariant

Inward Hamali is a strictly one-time gate intake fee (unloading labor) that occurs **only once** upon the consignment's initial entry into the cold storage facility.

1. **Initial Intake Season (`isFirstSeason`)**:
   - Uses the complete agreed seasonal rate (`params.seasonalRates.small` / `params.seasonalRates.big`) covering inward intake labor.
2. **Subsequent Renewal Seasons (`isRenewalSeason`)**:
   - Renewal seasons (Year 2, Year 3...) do **NOT** incur new gate intake unloading.
   - Renewal seasons use net storage rates (`seasonalSmall` / `seasonalBig` = `seasonalRates - hamaliRate`) without duplicating inward Hamali.
3. **Monthly Extensions**:
   - Must use standard monthly rates (`params.monthlyRates`).
4. **Hamali Display & Billing**:
   - Hamali is added as a separate, single one-time line item at the bottom of the breakdown.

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
- Delivery Helpers & SSOT: `packages/backend/src/modules/delivery/handlers/delivery-rent.helper.ts`, `create-delivery.handler.ts`
- Frontend Outward UI & Breakdown: `packages/frontend/src/app/deliveries/`

**Rules**:

1. **Zero Modifications to Outward Backend Logics**: Handlers for outward deliveries, rent plan derivations, challan numbering, gate pass assignments, and settlement reconciliation are completely locked.
2. **Zero Modifications to Outward Calculation Flow**: Do not touch `resolveDeliveryPlan`, `resolveFirstSeasonOutwardShare`, or the outward seasonal breakdown integration.
3. **Zero UI Redesigns or Field Removals**: The canonical outward delivery wizard, bag selection, rent breakdown modal, and receipt generation are preserved verbatim.
4. **Permanent Enforcement**: No agent may change, refactor, or adjust outward backend logic or features without explicit user instruction accompanied by `CONFIRM_UNLOCK_HAMALI_2026`.
