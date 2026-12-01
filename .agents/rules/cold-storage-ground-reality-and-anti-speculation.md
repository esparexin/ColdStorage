# Permanent Strict Rule: Cold Storage Ground Reality & Anti-Speculation Mandate
# (Preventing Flawed Developer Assumptions / డెవలపర్ తప్పుడు ఊహల శాశ్వత నిషేధం)

**Scope**: All packages (`packages/contracts`, `packages/backend`, `packages/frontend`), database models, UI workflows, and agent actions  
**Status**: ACTIVE, PERMANENT & MANDATORY — STRICT COMPLIANCE REQUIRED WITHOUT EXCEPTION

---

## Core Operational Invariant

Software must mirror the **physical ground reality of cold storage operations**. Developers and AI agents are strictly forbidden from inventing business rules, commercial models, or operational workflows based on software abstractions or speculative assumptions.

---

## 1. Core Commercial Invariant: Storage Rent & Hamali Only
- **Ground Reality**:
  - A cold storage facility provides two core services only:
    1. **Storage Rent (కోల్డ్ స్టోరేజ్ అద్దె)**: Space rental charges per bag/cycle.
    2. **Hamali / Labor (హమాలీ ఛార్జీలు)**: Loading, unloading, sorting, shifting, and stacking labor.
- **Prohibited Flawed Assumption (సంచుల అమ్మకం / బార్దానా ఛార్జీలు)**:
  - Cold storage is **NOT** a merchandise store, agricultural input shop, or gunny bag dealer.
  - Farmers and traders bring their own gunny bags / bardana.
  - **Zero Tolerance**: Never invent or implement bag sales, bag rates, or retail merchandise charges (`newBagsSupplied`, `newBagRate`, `totalBardanaCharge`, `bardanaCharge`).

---

## 2. Inward Intake Invariant: No Bag-Type Classification at Inward
- **Ground Reality**:
  - During inward arrival, hundreds of bags arrive by truck or tractor. Operations only capture:
    1. **Total Bag Count (మొత్తం బస్తాల సంఖ్య)**
    2. **Gross / Tare / Net Weight (వే బ్రిడ్జి బరువు)**
    3. **Subscription Type (Seasonal or Monthly) & Agreed Base Rates**
  - It is **physically impossible** to sort, grade, or classify bags into Small (`S`), Big (`B`), or Hybrid while unloading bags from moving trucks.
- **Prohibited Flawed Assumption (ఇన్వర్డ్‌లో బాగ్ టైప్ లెక్కలు)**:
  - Never attempt to calculate, classify, or force Small vs Big bag counts during Inward intake.
  - Physical bag type confirmation happens **strictly and exclusively upon Outward Delivery or Chamber Exit**.

---

## 3. Chamber Exit & Repacking Invariant: Physical Count Without Bureaucratic Gates
- **Ground Reality**:
  - When produce leaves the chamber for sorting or grading, rotten items are removed, and bags are physically reconstituted.
  - The operator physically counts and inputs the resulting bags (`repackedSmallBags`, `repackedBigBags`, or `repackedQuantity`).
- **Prohibited Flawed Assumption (బలవంతపు సమానత్వ నిర్బంధాలు & వ్యర్థాల సంజాయిషీలు)**:
  - Never enforce artificial 1:1 mathematical equality (`repacked === original`) that blocks operators when counts change.
  - Never demand speculative "culled/damaged bag justifications" (`repackVarianceReason`) to satisfy software purity. Software must record the physical reality, not obstruct it.

---

## 4. Internal Movement Invariant: Zero Synthetic Rent Pollution
- **Ground Reality**:
  - When merging lots or shifting stock, storage rent for completed periods belongs **strictly to the source GRN**.
  - Chamber exit locks a separate pending bill against the source GRN. The target GRN receives physical stock only and continues clean under its active subscription.
- **Prohibited Flawed Assumption (రెంట్ క్యారీ ఫార్వర్డ్ / Synthetic Rent Carry-Forward)**:
  - Never carry forward old rent and pollute target GRNs (`finalCarriedRent = 0`).
  - Source rent stays on the source GRN; target GRNs start a clean lifecycle.

---

## 5. Ownership Transfer Invariant: In-Situ Administrative Transfer
- **Ground Reality**:
  - Transfer of ownership is an administrative ledger transaction from Seller to Buyer. In 99% of cases, the physical produce does not move an inch—it remains on the exact same gaddi in the exact same chamber.
- **Prohibited Flawed Assumption (బలవంతపు రీప్యాకింగ్ లేదా ఛాంబర్ షిఫ్టింగ్)**:
  - Never make physical chamber movement or repacking mandatory for ownership transfer.
  - Destination chamber defaults strictly to `currentChamber`.

---

## 6. Logistics Marks SSOT Invariant: Storage Mark vs Party Mark
- **Ground Reality**:
  - **Storage Mark (స్టోరేజ్ మార్క్)**: The cold storage's internal lot identity derived strictly from the GRN Profile / GR Number. Always **Read-Only** (`value={grn.storageMark || grn.grnNumber}`).
  - **Party Mark (పార్టీ మార్క్)**: The customer's manual stencil mark painted on the bags (e.g. `KSN-99`, `VR`). Always **Manual Input**.
- **Prohibited Flawed Assumption**:
  - Never make Storage Mark editable by operators.
  - Never omit Party Mark during repacking/rebagging.

---

## 7. Developer & Agent Protocol: Verify Ground Reality Before Coding
Whenever an agent or developer considers adding a field, fee, workflow gate, or validation rule:
1. **Ask**: Does a physical cold storage manager in Guntur/Khammam do this?
2. **Check**: Is this charge or workflow backed by `packages/contracts` and actual cold storage agreements?
3. **Rule**: If it is an imaginary convenience, retail feature, or synthetic software calculation, **STOP AND ASK**. Do not write a single line of code.
