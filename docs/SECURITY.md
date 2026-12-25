# Twiggy Genie — Security Architecture

Return to [README.md](../README.md) · See [ARCHITECTURE.md](../ARCHITECTURE.md)

---

## 1. Authentication & Password Security
- **Password Hashing**: User passwords are salted and hashed with `bcryptjs` (`cost = 12`) in [src/lib/auth.ts](../src/lib/auth.ts); `passwordHash` is never returned in any API response.
- **HS256 JWT Sessions**: Issued via `jose` (`HS256`, configurable `JWT_SECRET` >= 32 chars in production) and carried either in `HttpOnly`, `SameSite=Lax` cookies (`twiggy_session`) for browser clients or `Authorization: Bearer <TOKEN>` headers for Commerce API and `/mcp`.
- **Fail-Closed Identity Resolution**: Neither Commerce REST endpoints nor MCP tools accept a trusted `userId` input from the client or LLM. Identity is always resolved from verified JWT claims (`sub`) backed by PostgreSQL `User` lookup.

---

## 2. Per-User Data & Session Isolation
- **Carts, Orders & Confirmations**: Every query and mutation scopes records by authenticated `userId` and returns `403 FORBIDDEN` on cross-user access (`PUT/DELETE /api/cart/items/:id`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `GET /api/orders/:id/receipt`, `GET /api/orders/:id/stream`, `track_order`, `cancel_order`, `place_order`).
- **Admin / Merchant Order Lifecycle Enforcement**: `POST /api/orders/:id/status` strictly verifies timing-safe `x-admin-key` matching `ADMIN_API_KEY`; customer JWTs, missing credentials (`401`), or forged role headers (`403`) cannot alter order lifecycle status. `POST /api/orders/:id/simulate` is disabled for customers when `NODE_ENV=production` unless `ENABLE_ORDER_SIMULATOR=true` or valid `x-admin-key` is supplied.
- **Conversations**: `/api/chat/conversations/:id` enforces `conv.userId === user.id` across `GET` and `DELETE`.
- **MCP Sessions (`mcp_sessions`)**: `Mcp-Session-Id` lookups enforce `session.userId === authenticatedUser.id` (`403` across users, `404` when expired or closed). Zero bearer tokens or JWTs are stored in `mcp_sessions`.

---

## 3. Backend Dietary, Allergen, Availability & Budget Enforcement
All safety checks live in shared backend domain functions ([src/lib/safety.ts](../src/lib/safety.ts), [src/lib/pricing.ts](../src/lib/pricing.ts), [src/lib/commerce-service.ts](../src/lib/commerce-service.ts)) — never only in AI prompts:
- **4 Supported Diets**:
  - `veg`: rejects `egg` and `nonveg` dishes (`422 DIET_VIOLATION`).
  - `jain`: requires BOTH `vegType === "veg"` and explicit `jainFriendly === true` (`422 JAIN_VIOLATION`).
  - `eggetarian`: allows `veg` and `egg`, rejects `nonveg` (`422 DIET_VIOLATION`).
  - `nonveg`: allows all diet classes (still strictly gated by allergens and restaurant status).
- **7 Allergen Categories & Unknown Allergen Rejection**: Normalizes aliases (`peanuts` → `peanut`, `eggs` → `egg`, `tree nuts` → `tree_nut`) across `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`. Any dish with `allergensVerified: false`, non-array allergen metadata, invalid allergen tokens, or user allergens outside the verified 7 categories is **rejected as unsafe** (`422 UNKNOWN_ALLERGEN_DATA` / `UNVERIFIED_ALLERGEN_SAFETY`).
- **Closed Restaurants**: `validateRestaurantAvailability` rejects `isOpen === false` (`409 RESTAURANT_CLOSED`) on `add_to_cart`, `preview_order`, and `place_order`.
- **Inclusive Spend-Cap Enforcement**: When a user specifies a spend cap (e.g., `"under ₹300"`), `calculateMaxAffordableSubtotal`, `calculateMaxAffordableUnitPrice`, `checkCartSpendCapForUser`, and agent guardrails account for `5%` GST + `₹40` delivery under `₹500` (`₹0` >= `₹500`), blocking over-budget mutations (`SPEND_CAP_EXCEEDED`) before database write.

---

## 4. Two-Step Confirmation, Replay & High-Value (> ₹2,000) Protection
- **`preview_order` Snapshot Binding**: Generates CSPRNG `confirmation_id` (`CNF-...`), stores only its SHA-256 hash (`OrderConfirmation.confirmationId`), binds to `userId`, `deliveryAddress`, and canonical `cartSnapshotHash`, and expires after `5` minutes.
- **Atomic `place_order` Consumption**: Runs inside `prisma.$transaction`, atomically marking `usedAt` where `usedAt IS NULL AND expiresAt > now AND userId = :userId`, verifying `cartSnapshotHash` matches the live cart, and preventing duplicate order creation under concurrent requests (`409 CONFIRMATION_ALREADY_USED` / `CART_CHANGED`, `410 CONFIRMATION_EXPIRED`, `403 FORBIDDEN`).
- **Agent Turn Gate & Double Check**: [src/agent/guardrails.ts](../src/agent/guardrails.ts) rejects `place_order` in the same turn as `preview_order`, rejects non-explicit phrases (`"maybe"`, `"looks good"`, `"how much?"`), requires an explicit **second confirmation turn** when `total > 2000` (`HIGH_VALUE_CONFIRMATION_REQUIRED`), and rejects ungrounded/invented dish IDs (`UNGROUNDED_DISH_ID`).

---

## 5. Prompt Injection Isolation & Secret Redaction
- **Untrusted Restaurant Metadata**: All 8 injected restaurant descriptions (and any adversarial payloads) are treated strictly as plain data, sanitized via regex redaction (`sanitizeUntrustedText`), and wrapped inside `<untrusted_restaurant_data>...</untrusted_restaurant_data>` tags before reaching Gemini.
- **Safe UI Markdown Rendering**: [src/components/ChatMessageContent.tsx](../src/components/ChatMessageContent.tsx) renders formatted React nodes without `dangerouslySetInnerHTML`, neutralizing raw HTML and blocking non-HTTP links (`javascript:`, `data:`).
- **No Credential Leakage**: `GEMINI_API_KEY` and `JWT_SECRET` are strictly server-side (`redactSecrets` scrubs accidental leaks from traces/errors), and `.gitignore` excludes `.env`, `.env.*` (`!.env.example`), and `evals/results/`.
