# AI Smart Reorder (`docs/SMART_REORDER.md`)

## Architecture Overview

Smart Reorder analyzes an authenticated user's completed and active historical `Order` rows (`src/lib/smart-reorder.ts`) to surface recurring dishes, frequent restaurants, price delta alerts, and safe dietary alternatives—without inventing past purchases or silently placing orders.

- **Backend Service**: `src/lib/smart-reorder.ts` (`getSmartReorderOverview`, `findSafeDishAlternatives`, `executeSmartReorder`)
- **REST API**: `GET /api/reorder`, `POST /api/reorder` (`src/app/api/reorder/route.ts`)
- **UI Component**: `src/components/QuickReorderPanel.tsx` (`"Your Favorites & Quick Reorder"`, embedded on the Genie welcome screen and accessible via the `Quick Reorder` toolbar modal)
- **Genie Grounding**: `buildVerifiedIntelligenceContext()` (`src/agent/intelligence-context.ts`) injects `VERIFIED_SMART_REORDER` into conversation turns mentioning reorder/usual/last-order cues while leaving the official 8-tool MCP surface untouched.

## Database Reuse

Smart Reorder queries existing `orders`, `order_items`, `restaurants`, and `dishes` tables scoped strictly by `userId`. No redundant order-history table was created.

## Key Business & Safety Rules

1. **Non-Cancelled History Only**: Ignores `CANCELLED` orders when ranking frequent dishes and restaurants.
2. **Pattern Detection**: Identifies recurring weekdays (e.g., `"Every Friday"`) when multiple historical orders land on the same weekday, alongside repeat counts and total quantities.
3. **One-Click Reorder = Add to Cart Only**: `POST /api/reorder` calls `addCartItem` (`src/lib/commerce-service.ts`), never `placeOrderForUser`. Checkout always requires explicit `preview_order` + confirmation.
4. **Live Revalidation & No Silent Substitution**:
   - Re-evaluates `isOpen`, `vegType`, `jainFriendly`, allergen whitelist/blacklist (`validateDishSafetyForUser`), and verified current PostgreSQL price.
   - If the original dish is unavailable or violates updated dietary/allergen constraints, `executeSmartReorder` returns `status: "UNAVAILABLE_WITH_ALTERNATIVES"` with ranked candidate alternatives sharing cuisine/category/safety so the user can pick explicitly.
5. **Strict User Ownership**: If `orderId` is passed, `executeSmartReorder` rejects cross-user access with `403`.

## API Contract

- `GET /api/reorder` → `{ ok: true, data: { reorder: SmartReorderOverview } }` (`401` if unauthenticated)
- `POST /api/reorder` (`SmartReorderRequestSchema`) → `{ dishId?, orderId?, quantity?, replaceCart? }` → returns `{ status: "ADDED_TO_CART" | "UNAVAILABLE_WITH_ALTERNATIVES", cart, rejectedItems, priceChanges, message }`.

## Limitations & Testing

- Pattern labels rely on observed timestamps in `orders`; brand-new accounts have `hasOrderHistory: false`.
- Tested in [tests/integration/phase10-features.test.ts](../tests/integration/phase10-features.test.ts) and [tests/unit/frontend-ui.test.tsx](../tests/unit/frontend-ui.test.tsx).
