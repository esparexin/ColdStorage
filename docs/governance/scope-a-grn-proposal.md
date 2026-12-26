# EX-08 — two optional GRN fields

Base `da2368a62123f97c16b983d035374bfca78d9d90` · Model blob `e2db7499a0a286b4546b75eb4b8ffc573ac14cd1`

**Scope approved for governance review.** The only permitted transition ends at blob `6dfa54cb88a6a18de369f5e6b6f717bfe4f9e11d` in `packages/backend/src/database/models/grn.model.ts`. The exact transition requires the reviewed policy on main. It expires on 22 December 2026 at 00:00 UTC or when the base blob changes. The Physical Outward freeze in §4 of `.agents/rules/seasonal-hamali-accounting-lock.md` and every automated check remain in force.

## Requested persistence boundary

| Optional field | Purpose | Write constraints |
| --- | --- | --- |
| `hybridRenewals` | Retain each operator-confirmed gross rate and its own boundary Hamali snapshot without replacing inward terms. | Append one confirmation per actual subscription start. Identical retries do nothing. Reject conflicting replacements, skipped boundaries and unverified prices. |
| `completedRentThrough` | Prevent an internal movement from billing the same completed storage period twice. | Exclusive boundary at the start of the first unsettled period. Advance only across contiguous, fully accounted completed periods in the same transaction as settlement. Never use movement time, partial outward or rate confirmation alone as the cutoff. |

## Exact proposed model delta for review only

The shared exports below are prerequisites, absent on this base. In `packages/contracts/src/grn.ts`, extend only the GRN read schema with optional `hybridRenewals` and `completedRentThrough`. Infer both properties from `Grn`. Define and export `hybridRenewalsSchema` once in contracts for the complete ordered array. Reuse existing price, Hamali and date validation and `validateSubscriptionRateAboveHamali`. Reject unknown keys, invalid dates, nonpositive net rent and duplicate or unordered starts. Validate actual boundaries using the original GRN calendar. No calculation in Mongoose.

```diff
@@ imports
-import type { BagType, GrnStatus, LoanStatus, RentType } from '@cold-storage/contracts';
+import { hybridRenewalsSchema, type BagType, type Grn, type GrnStatus, type LoanStatus, type RentType } from '@cold-storage/contracts';
@@ GrnDoc after hamaliAmount
+  hybridRenewals?: Grn['hybridRenewals'];
+  completedRentThrough?: Grn['completedRentThrough'];
@@ grnSchema after hamaliAmount
+    hybridRenewals: {
+      type: [new Schema({
+        start: String, rate: Number, hamaliRate: Number,
+        confirmedBy: String, confirmedAt: Date,
+      }, { _id: false, strict: 'throw' })],
+      default: undefined,
+      validate: (value: unknown) => hybridRenewalsSchema.safeParse(value).success,
+    },
+    completedRentThrough: { type: Date, default: undefined },
```

The nested declaration maps BSON types only. No local DTO, second business validator, generated row identifier, index or pricing fallback. Store `start` as the Asia/Kolkata calendar day and the cutoff as the instant of the corresponding local midnight. A missing field stays absent through reads and unrelated saves. Never infer an empty history as a confirmed rate.

Only the operator's start and gross rate may enter the renewal command. Resolve applicable Hamali from evidenced terms and derive identity and timestamp on the server. Validate the complete proposed history through contracts before casting or saving. Guard concurrent writes against the prior history and cutoff inside the transaction. Never rely on a partial array update to enforce whole-history validation. Neither field is writable through general GRN create/edit inputs.

## Acceptance conditions before activation

- Round-trip old GRNs with both fields absent and new GRNs with multiple renewals through hydrated and lean reads. Preserve original dates, intake prices, prior confirmations and existing S/B behavior.
- Exercise Monthly, Seasonal 3M and Seasonal 10M. Missing confirmation must block movement before stock or billing writes. Failed transactions leave both fields unchanged. Replaying repack, transfer or merge must not duplicate completed bills. Keep source and target settlements separate.
- Compare unchanged Physical Outward partial and final releases, per-period rows, one-time Hamali, issued totals, receipts and payments on isolated fixtures. A discrepancy blocks activation. Scope B and all direct and indirect Outward changes remain excluded.
- No approval of migrations, record edits, route changes or broader exceptions. No application change before the separate governance review required by §4. If the path gate still rejects the model, stop. Re-review any change to this scope or model baseline.
