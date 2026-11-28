# ColdStorage — Definitive Reference & SSOT Specification: Rent Billing, Outward Rent Bills, Cash Memos & Internal Movements

**Document ID:** `REF-RENT-BILLING-SSOT-2026`  
**Classification:** Canonical Architecture, Financial Ledger & Domain Business Rule Reference  
**Scope:** `@cold-storage/contracts`, `@cold-storage/backend`, `@cold-storage/frontend`  
**Target Workflows:** Outward Delivery, Consignment Merge, Sorting & Repacking, Ownership Transfer  

---

## 1. Executive Summary & Purpose

This reference document consolidates the complete architectural, mathematical, and domain specification for **Rent Billing** and **Cash Memo / Rent Receipt** management across all operational lifecycles in the Cold Storage system.

It resolves the ambiguity between **Rent Bills (Debits)** and **Cash Memos (Credits)**, codifies the **Single Source of Truth (SSOT)** for bag transitions during internal movements, and establishes the exact financial rules for historical rent settlement versus running live season subscriptions.

```mermaid
flowchart TD
    A["Inward Gate Intake (GRN Created)"] -->|"Unloading Labor (Hamali)"| B["Chamber Storage (Inventory Confirmed)"]
    B -->|"Active Season Continues (₹0 Interim Rent)"| C{"Lifecycle Event"}
    
    C -->|"1. Outward Dispatch"| D["Gate Pass Delivery Challan"]
    C -->|"2. Consignment Merge"| E["Old Bags Merged Out (#MSH-INV)"]
    C -->|"3. Sort & Repack"| F["Old Bags Discharged (#SRT-INV)"]
    C -->|"4. Ownership Transfer"| G["Old Bags Transferred (#TRN-INV)"]
    
    D -->|"Elapsed Periods Assessed"| H["RENT BILL Generated (Pending Due)"]
    E -->|"Historical Periods Only (Excl. Live Season)"| H
    F -->|"Historical Periods Only (Excl. Live Season)"| H
    G -->|"Historical Periods Only (Excl. Live Season)"| H
    
    H -->|"Operator Clicks 'Pay Now'"| I["Payment Collection Modal"]
    I -->|"Cash / UPI Payment Recorded"| J["OFFICIAL CASH MEMO (#RRCPT)"]
    J -->|"Bill Marked Settled"| K["Ledger Balance Reconciled to ₹0"]
```

---

## 2. Core Concepts: Rent Bill vs. Cash Memo / Rent Receipt

In financial accounting and warehouse management, **Bills** and **Receipts** represent two opposite sides of the ledger:

| Dimension | 1. Rent Bill (అద్దె బిల్లు / Demand Note) | 2. Cash Memo / Rent Receipt (నగదు రసీదు) |
| :--- | :--- | :--- |
| **Accounting Nature** | **Debit Entry (బాకీ నమోదు)**: Represents the customer's financial liability for warehouse services rendered. | **Credit Entry (చెల్లింపు రసీదు)**: Represents monetary value collected into the warehouse bank/cash drawer. |
| **Generation Trigger** | Physical event: Outward delivery of bags, or movement/discharge of old bags across historical periods. | Financial event: Operator receives money and clicks **"Pay Now"** / **"Collect Rent"**. |
| **Canonical Identifier** | Linked to Delivery Challan / Gate Pass (e.g., `DC-26-27-0012 (GP-0004)`) or Movement ID. | Independent, FY-sequential number: `RRCPT-YYYY-YY-####` (e.g., `#RRCPT-2026-27-0018`). |
| **Lifecycle Status** | Starts as **`Unsettled (Not Settled)`** with a `remainingBalance > 0`. Becomes **`Settled`** when paid in full. | Immutable upon issuance. Permanently records payment mode (`Cash`, `UPI`), amount, and timestamp. |
| **Operational Impact** | **Non-blocking**: The movement or dispatch completes; the bill remains outstanding as a **Pending Due**. | **Clearing**: Reduces `account.remainingBalance` and updates the GRN payment status. |

---

## 3. Demystifying the UI: Why GRN 5009 Displayed "Cash Memo" & "₹0 Rent"

A common point of confusion occurs when viewing a lot that has not yet had outward dispatches:

```
Cash Memos & Rent History: 5009 (Kalyan · Merged Consignment)
-----------------------------------------------------------------
TOTAL BILLED: ₹50    |    TOTAL PAID: ₹0    |    REMAINING DUE: ₹50
-----------------------------------------------------------------
Rent Calculation Breakdown:
(2024) Mar - Dec | 4 bags (S: ₹125.00 | B: ₹205.00) | ₹0
Hamali Charges   | 2 bags × ₹25.00 / bag             | ₹50
Total Rent Payable: ₹50
ISSUED OFFICIAL CASH MEMOS (0): No cash memos issued yet for this account.
```

### Why this happens:
1. **Zero Outward Dispatches:** GRN 5009 has 4 bags sitting physically inside the chamber. Because no stock has left through a Gate Pass, **no Outward Rent Bill has been generated yet**.
2. **Storage Rent is ₹0 Until Delivery:** Cold storage storage rent is billed upon delivery based on actual elapsed storage time. Until a Gate Pass is created, storage rent is unbilled ($₹0$).
3. **Hamali is Billed Immediately:** The $₹50$ charge represents the 2 original intake bags unloaded at the gate at $₹25/\text{bag}$ ($2 \times 25 = 50$). Unloading labor was completed on day 1.
4. **No Cash Memos Issued:** No payments have been collected yet; the $₹50$ inward hamali remains as a pending balance.

### What happens when an Outward Delivery occurs:
The moment an Outward Delivery is recorded for GRN 5009, the estimation table disappears and is replaced by an authoritative **Gate Pass Rent Bill Card**:

```text
┌────────────────────────────────────────────────────────────────────────┐
│  RENT BILL #1: Gate Pass DC-26-27-0006 (GP-0006) · 28 Nov 2026        │
│  Status: [ Unsettled ]                [ Collect Rent (₹5,200) ]       │
│  Bags: 4 (2 Small / 2 Big)                                             │
├────────────────────────────────────────────────────────────────────────┤
│  ▼ Itemized Outward Rent Calculation:                                  │
│    • (2024) Seasonal Base Rent: 2 S × ₹125 + 2 B × ₹205 = ₹660        │
│    • Inward Unloading Hamali: ₹50                                      │
│    • Total Bill Amount: ₹710                                           │
└────────────────────────────────────────────────────────────────────────┘
```

When the operator clicks **"Collect Rent"** and records payment, the bill status transitions to **`Settled`**, and the official Cash Memo (`#RRCPT-...`) is rendered below with a Print button.

---

## 4. The 3 Movement Workflows & The Shared SSOT Architecture

When stock undergoes an internal movement, old bags transition into a new state. All three flows share the exact same financial rules and contract helpers:

```mermaid
graph LR
    subgraph Workflows["3 Movement Workflows"]
        W1["1. Consignment Merge<br>(Source Lots Merged Out)"]
        W2["2. Sort & Repack<br>(Bags Discharged & Re-bagged)"]
        W3["3. Ownership Transfer<br>(Transferred to New Customer)"]
    end
    
    subgraph SSOT["Shared SSOT Engine (@cold-storage/contracts)"]
        S1["merge-periods.ts<br>resolveActiveSubscriptionPeriodKey"]
        S2["seasonal-periods.ts<br>resolveSeasonalElapsedPeriods"]
        S3["merge-periods.ts<br>resolveUncompletedPeriodKeys"]
    end
    
    subgraph Rules["Core Rules Enforced"]
        R1["Rule A: Live Subscription Exclusion<br>(Running season = ₹0 interim bill)"]
        R2["Rule B: Expired Periods Only<br>(Prior seasons + Jan/Feb extensions)"]
        R3["Rule C: Pending Due & Pay Now<br>(Non-blocking bill, settled via UI)"]
    end
    
    Workflows --> SSOT --> Rules
```

### The 3 Core Rules:

### Rule A: Live Subscription Exclusion (రన్నింగ్ సీజన్ మినహాయింపు)
* **Principle:** The running/live agricultural storage season (March 1 to December 31 of the current fiscal year) is active and uncompleted.
* **Enforcement:** The system strictly excludes the active subscription period (`resolveActiveSubscriptionPeriodKey(movementDate)`) from intermediate rent billing.
* **Benefit:** Farmers and merchants are never penalized with double-billing or premature season billing when consolidating or repacking stock during the active season.

### Rule B: Historical Expired Periods Settlement (గత కాలపు అద్దె మాత్రమే)
* **Principle:** If the old confirmed bags resided in the cold storage during **previous calendar/financial years** or expired **January / February extension cycles**, that storage service has already been fully delivered and expired.
* **Enforcement:** Accrued rent for those expired periods is calculated using the confirmed bag composition ($S$, $B$, or Hybrid) and that specific season's agreed rates:
  $$\text{Historical Rent} = \sum_{\text{Expired Seasons}} (S_{\text{old}} \times \text{Rate}_S + B_{\text{old}} \times \text{Rate}_B) + \sum_{\text{Extensions}} (\text{Bags}_{\text{old}} \times \text{Monthly Rate})$$
* If the lot was created within the current live season, $\text{Historical Rent} = ₹0$.

### Rule C: Non-Blocking "Pending Due" & "Pay Now" Collection
* **Principle:** Operational warehouse flows (repacking torn bags, merging lots to free chamber space, transferring ownership) must never be blocked by cashier availability.
* **Enforcement:**
  1. The movement handler calculates the historical rent bill and posts it to the rent ledger as an **`Unsettled` Pending Due**.
  2. The physical movement succeeds atomically.
  3. The bill appears in the Rent module with the **"Pay Now"** button.
  4. When the customer settles the bill, the operator records payment, generating the official `#RRCPT` Cash Memo.

---

## 5. Architectural Map & Code SSOT References

Every component of this billing engine is anchored to an authoritative source file:

### A. Contracts & Formula SSOT (`packages/contracts/`)
* **`packages/contracts/src/merge-periods.ts`**:
  * [merge-periods.ts#L48-L65](file:///Users/admin/Desktop/ColdStorage/packages/contracts/src/merge-periods.ts#L48-L65): `resolveActiveSubscriptionPeriodKey` — Canonical identification of the current active season/extension.
  * [merge-periods.ts#L67-L83](file:///Users/admin/Desktop/ColdStorage/packages/contracts/src/merge-periods.ts#L67-L83): `resolveUncompletedPeriodKeys` — Excludes active periods from historical rent.
  * [merge-periods.ts#L122-L180](file:///Users/admin/Desktop/ColdStorage/packages/contracts/src/merge-periods.ts#L122-L180): `isEligibleCurrentLiveSubscriptionGrn` — Zero-rent guard for live running subscriptions.
* **`packages/contracts/src/seasonal-periods.ts`**:
  * [seasonal-periods.ts#L36-L120](file:///Users/admin/Desktop/ColdStorage/packages/contracts/src/seasonal-periods.ts#L36-L120): `resolveSeasonalElapsedPeriods` — Breaks multi-year tenures into discrete seasonal and monthly period keys.
  * [seasonal-periods.ts#L171-L220](file:///Users/admin/Desktop/ColdStorage/packages/contracts/src/seasonal-periods.ts#L171-L220): `calculateOutwardSeasonalBreakdown` — Authoritative rate math engine.

### B. Backend Handlers (`packages/backend/src/modules/`)
* **Outward Rent Bills:**
  * [delivery-rent.helper.ts#L48-L140](file:///Users/admin/Desktop/ColdStorage/packages/backend/src/modules/delivery/handlers/delivery-rent.helper.ts#L48-L140): `computeExpectedDeliveryRent` — Calculates rent charge per delivery challan.
  * [delivery-bills.helper.ts#L10-L65](file:///Users/admin/Desktop/ColdStorage/packages/backend/src/modules/rent/delivery-bills.helper.ts#L10-L65): `findDeliveryBillsForGrns` — Reconciles challans with payments.
* **Cash Memos & Payments:**
  * [record-payment.handler.ts#L44-L120](file:///Users/admin/Desktop/ColdStorage/packages/backend/src/modules/rent/handlers/record-payment.handler.ts#L44-L120): `executeRecordPayment` — Atomic payment execution and `#RRCPT` issuance.
* **Internal Movements:**
  * [merge-grn.handler.ts#L17-L215](file:///Users/admin/Desktop/ColdStorage/packages/backend/src/modules/internal-movement/handlers/merge-grn.handler.ts#L17-L215): Merge execution and `#MSH-INV` invoice generation.
  * [repack-grn.handler.ts#L110-L175](file:///Users/admin/Desktop/ColdStorage/packages/backend/src/modules/internal-movement/handlers/repack-grn.handler.ts#L110-L175): Stock replacement (`OUTWARD_DELIVERY` old $\rightarrow$ `INWARD_PUTAWAY` new) and `#SRT-INV` issuance.
  * [transfer-ownership.helper.ts#L10-L100](file:///Users/admin/Desktop/ColdStorage/packages/backend/src/modules/internal-movement/handlers/transfer-ownership.helper.ts#L10-L100): Full ownership transfer and `#TRN-INV` issuance.

### C. Frontend UI (`packages/frontend/src/app/rent/`)
* [RentCashMemosTab.tsx#L50-L105](file:///Users/admin/Desktop/ColdStorage/packages/frontend/src/app/rent/components/RentCashMemosTab.tsx#L50-L105): Renders Rent Bills and Issued Cash Memos.
* [GatePassRentBillCard.tsx#L26-L95](file:///Users/admin/Desktop/ColdStorage/packages/frontend/src/app/rent/components/GatePassRentBillCard.tsx#L26-L95): Detailed Outward Rent Bill card with `Collect Rent` button.
* [CollectPaymentModal.tsx#L26-L95](file:///Users/admin/Desktop/ColdStorage/packages/frontend/src/app/rent/components/CollectPaymentModal.tsx#L26-L95): The "Pay Now" modal for Cash/UPI collection.

---

## 6. Bilingual Operational Summary (తెలుగు వివరణ)

ఈ ఆర్కిటెక్చర్ నియమావళిని క్షేత్రస్థాయి ఆపరేటర్లు, అకౌంటెంట్లు మరియు మేనేజ్‌మెంట్ సులభంగా అర్థం చేసుకోవడానికి సంక్షిప్త తెలుగు సారాంశం:

1. **బిల్లు (Bill) vs. రసీదు (Cash Memo):**
   * సరుకు బయటకు వెళ్ళినప్పుడు లేదా పాత బస్తాలు మారినప్పుడు సిస్టమ్ జనరేట్ చేసేది **Rent Bill (బాకీ బిల్లు)**.
   * రైతు నుండి డబ్బులు తీసుకుని **"Pay Now"** బటన్ నొక్కినప్పుడు జనరేట్ అయ్యేది **Cash Memo (#RRCPT అధికారిక నగదు రసీదు)**.
2. **రన్నింగ్ సీజన్ మినహాయింపు (Live Subscription Rule):**
   * ప్రస్తుతం నడుస్తున్న వ్యవసాయ సీజన్‌లో ఉన్న సరుకును మెర్జ్ చేసినా, రీప్యాక్ చేసినా, ట్రాన్స్‌ఫర్ చేసినా... ఆ నడుస్తున్న సీజన్‌కు ఎలాంటి అదనపు మధ్యంతర అద్దె బిల్లు పడదు (సీజనల్ కంటిన్యుటీ కొనసాగుతుంది).
3. **పాత కాలపు అద్దె వసూలు (Expired Periods):**
   * సరుకు గడచిన పాత సంవత్సరాల నుండి లేదా గత జనవరి/ఫిబ్రవరి ఎక్స్‌టెన్షన్ల నుండి నిల్వ ఉంటే, కేవలం ఆ ముగిసిన కాలానికి మాత్రమే పాత బస్తాల లెక్కన అద్దె బిల్లు తయారవుతుంది.
4. **ఆపరేషన్ ఆగిపోదు (Pending Due):**
   * బిల్లు వెంటనే చెల్లించకపోయినా స్టాక్ రీప్యాకింగ్ లేదా మెర్జ్ ఆగిపోదు. అది రెంట్ లెడ్జర్‌లో "Pending Due" గా ఉంటుంది. ఆ తర్వాత ఆపరేటర్ సౌకర్యవంతంగా "Pay Now" బటన్ ద్వారా పేమెంట్ తీసుకోవచ్చు.

---

## 7. Phased Implementation Roadmap (PR Scopes)

Following the strict user rule (*One PR = One problem category / No cross-cutting refactors*), any enhancements must proceed in isolated PR units:

* **PR 1: Merge Flow Historical Period Rent Bill Integration**
  * Connects source GRN historical period calculation (`resolveMergeExcludedPeriodKeys`) into an explicit `RentDeliveryBill` / `Pending Due` record.
  * Preserves running season subscription without intermediate billing.
  * Integrates with `CollectPaymentModal` via the existing "Pay Now" button.
* **PR 2: Sort & Repack Flow Historical Period Rent Bill Integration**
  * Calculates accrued historical rent on discharged old bags prior to repack.
  * Posts the charge as an unsettled movement bill.
* **PR 3: Ownership Transfer Historical Period Rent Bill Integration**
  * Calculates completed historical periods under the previous owner.
  * Generates the transfer settlement bill for the transferring party before the new owner assumes the active running season.

---
*Authored by Antigravity Agentic Assistant on 2026-11-28 for ColdStorage Production Engineering.*
