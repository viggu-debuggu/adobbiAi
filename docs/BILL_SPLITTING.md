# AI Bill Splitting (`docs/BILL_SPLITTING.md`)

## Architecture & Fixes Applied

Group Order Bill Splitting (`src/lib/bill-splitter.ts`, `src/components/SplitBillModal.tsx`) computes exact multi-participant shares in **pure integer paise** using deterministic Hamilton largest-remainder allocation (`allocateProportionalPaise`), eliminating floating-point rounding drift, non-participating organizer bugs, duplicate items, and concurrent finalization races.

- **REST Endpoints**:
  - `GET /api/groups`, `POST /api/groups` (`includeOrganizer`, `splitMode`, `discountPaise`)
  - `GET /api/groups/:id`, `PATCH /api/groups/:id` (`splitMode`, `discountPaise`, `includeOrganizer`)
  - `POST /api/groups/:id/participants`
  - `PATCH /api/groups/:id/participants/:participantId`, `DELETE /api/groups/:id/participants/:participantId`
  - `POST /api/groups/:id/items` (atomic transactional `upsert` incrementing quantity cleanly)
  - `PATCH / PUT /api/groups/:id/items/:itemId`, `DELETE /api/groups/:id/items/:itemId`
  - `POST /api/groups/:id/finalize` (atomic `OPEN` → `FINALIZED` claim + organizer-cart loading)

## Database Constraints & Models

Migration `prisma/migrations/20261224182500_structured_nutrition_decimal_and_group_fixes`:
- `GroupParticipant`: `isParticipating` (allows organizer exclusion when not ordering), `isActive` (soft-removal with item cleanup), and `@@unique([groupOrderId, userId])`.
- `GroupOrderItem`: `@@unique([groupOrderId, participantId, dishId])` preventing duplicate rows under concurrent adds.

## Exact Integer-Paise Allocation Guarantees

1. **Active Participant Count Only**: Removed (`isActive = false`) and opted-out (`isParticipating = false`) members receive `payablePaise = 0` and are excluded from `activeParticipantCount` and `EQUAL` division.
2. **Equal Split**: Splits `subtotalPaise`, `taxesPaise`, `deliveryFeePaise`, and `discountPaise` evenly across all active participating members (`weights = [1, ...]`); uneven remainders (e.g., `₹1,000.01 ÷ 3` → `₹333.34`, `₹333.34`, `₹333.33`) reconcile to exact total paise.
3. **Item-Based Split**: Each participant pays their assigned dishes (`unitPricePaise × quantity`) plus proportional 5% GST tax and delivery charges (`₹40` below `₹500`, `₹0` at/above `₹500`).
4. **Non-Negative Discount Allocation**: Discounts allocate proportionally against each participant's **pre-discount obligation** (`subtotal + tax + delivery`), mathematically guaranteeing `payablePaise >= 0` and **`sum(payablePaise) === finalTotalPaise`** for every combination of participants, fees, and discounts.
5. **Reconciliation Guard**: API responses expose `reconcilesExact`, `reconciledSumPaise`, `validationMessage`, and `paymentCollected: false`; `finalizeGroupOrderToOrganizerCart()` refuses mismatched splits (`409 SPLIT_MISMATCH`) and double-finalizations (`409 GROUP_LOCKED`).

## UI Improvements (`src/components/SplitBillModal.tsx`)

Displays full order summary (`Item Subtotal`, `Tax (5% GST)`, `Delivery`, `Discount`, `Active Participants`, `Final Amount`, `Shares Sum`), split-mismatch warning banner when unreconciled, `"Include organizer in split"` toggle, `"Remove"` participant button, per-item quantity `+`/`−` controls, organizer discount input, and explicit `"Calculation only — no payment collected here"` disclaimer.

## Testing

Covered in [tests/integration/bill-splitting.test.ts](../tests/integration/bill-splitting.test.ts) and [tests/integration/phase10-features.test.ts](../tests/integration/phase10-features.test.ts) across 2, 3 (`₹1,000.01`), and 4 participants, organizer included/excluded, unequal items, discounts, removed members, item edits, duplicate prevention, and concurrent finalizations.
