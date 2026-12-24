# Phase 2 Implementation Report — Authentication & Commerce API

## 1. Summary of Implemented Features

### Authentication & Evaluation Token (`src/lib/auth.ts`, `src/app/api/auth/*`, `src/app/api/eval/token/route.ts`)
- `POST /api/auth/signup`: Password hashing with `bcryptjs`, Zod payload validation (`SignupRequestSchema`), transactional creation of `User`, `UserProfile`, `UserPreference`, and default `Address`, signed HS256 JWT issuance + `HttpOnly` cookie.
- `POST /api/auth/login`: Constant-time password verification (`401` on invalid credentials), JWT + cookie issuance.
- `GET /api/auth/me`: Identity resolved strictly from verified JWT (`Authorization: Bearer` or `twiggy_session` cookie).
- `PUT /api/auth/profile`: Updates profile, diet (`veg`, `jain`, `eggetarian`, `nonveg`), normalized allergens, budget, and delivery address.
- `POST /api/eval/token`: Exact contract accepting `{ diet, allergens, city, budget? }`, creating an isolated fresh user + profile, and returning `{ "token": "..." }` with no secret header required. Shared `requireAuthenticatedUser` / `verifyAccessToken` configuration authenticates both `/api/*` and `/mcp`.

### Safety Guardrails, Deterministic ETA & Pricing (`src/lib/safety.ts`, `src/lib/eta.ts`, `src/lib/pricing.ts`)
- Implemented reusable backend guardrails:
  - `validateDiet()` (`veg`, `jain`, `eggetarian`, `nonveg`)
  - `validateJainEligibility()` (`jainFriendly === true && vegType === "veg"`)
  - `validateAllergens()` (normalizes equivalents like `peanuts` -> `peanut`, `eggs` -> `egg`, `Tree Nuts` -> `tree_nut`; rejects unknown/unverified allergen data and untracked user allergens)
  - `validateBudget()`
  - `validateRestaurantAvailability()` (`isOpen === true`)
  - `calculateDeliveryETA()` (deterministic `prepMinutes + travelMinutes` using Haversine coordinates or `CITY_CENTROIDS` fallback)
  - `calculateCartTotal()` (server-side pricing: `subtotal` from PostgreSQL `dish.price`, 5% GST `taxes`, `deliveryFee` ₹40 below ₹500 / ₹0 >= ₹500)

### Restaurant Search, Cart & Order Foundation (`src/lib/commerce-service.ts`, `src/lib/order-simulator.ts`, `src/app/api/*`)
- `GET /api/restaurants`, `GET /api/restaurants/:id`, `GET /api/restaurants/:id/menu`: Supports `city`, `cuisine`, `vegetarian`, `min_rating`, `max_price`, `max_delivery_eta`, `spice_level`, `open_only`, `q`, `limit` while preserving official `R001`–`R120` and `D0001`–`D3000` IDs.
- `GET /api/cart`, `POST /api/cart/items`, `PUT /api/cart/items/:itemId`, `DELETE /api/cart/items/:itemId`, `DELETE /api/cart`: Strict per-user cart isolation (`403` across users), closed-restaurant blocking (`409`), dietary/allergen blocking (`422`), and backend pricing.
- `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/simulate`: Atomic CSPRNG `confirmationId` verification, snapshot integrity (`computeCartSnapshotHash`), `OrderStatusHistory` auditing across `PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, and cancellation restrictions.
- Updated Prisma schema (`OrderStatus` enum + `Dish.allergensVerified`) migrated via `20261224034200_phase2_order_states_and_allergen_verification` on both `twiggy_genie` and isolated `twiggy_genie_test`.

---

## 2. Test Results

- **Isolated Test Database**: `postgresql://postgres:postgres_twiggy@localhost:5434/twiggy_genie_test` (migrated & seeded with 120 restaurants, 3,000 dishes).
- **Vitest (`npm test`)**: **4 test files passed, 17/17 tests passed**:
  - `tests/unit/dataset.test.ts` (3 tests): Zod validation of all 120 restaurants, 3,000 dishes, 40 intents; duplicate dish names preserved; 7 allergen tokens verified.
  - `tests/unit/mcp-contract.test.ts` (1 test): Exact 8 MCP tool names verified (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
  - `tests/unit/safety-eta-pricing.test.ts` (7 tests): Allergen alias normalization, 4-diet matrix, Jain rules, unknown/missing allergen rejection, closed restaurant & budget validation, deterministic ETA, server-side totals.
  - `tests/integration/commerce-api.test.ts` (6 multi-scenario integration suites covering items 1–22): Signup, login, invalid password, profile update, `/api/eval/token` across all 4 diets + `/api/auth/me` + `/mcp`, restaurant/cuisine/price/ETA filters, cart CRUD + isolation + server-side pricing, peanut/multi-allergen/Jain/veg/eggetarian/unknown-allergen/closed-restaurant enforcement, order lifecycle, deterministic simulator, ownership isolation, and cancellation restrictions.

---

## 3. Terminal Output (Typecheck, Tests, Build, DB Verify & Live HTTP Checks A–G)

### Build, Typecheck, Tests & DB Verify (`task-230`)
```text
> twiggy-genie@0.1.0 typecheck
> tsc --noEmit && npm --workspace=@twiggy/shared run typecheck && npm --workspace=@twiggy/mcp run typecheck

> twiggy-genie@0.1.0 test
> vitest run
 ✓ tests/integration/commerce-api.test.ts (6 tests) 2152ms
 ✓ tests/unit/safety-eta-pricing.test.ts (7 tests) 5ms
 ✓ tests/unit/dataset.test.ts (3 tests) 44ms
 ✓ tests/unit/mcp-contract.test.ts (1 test) 27ms
 Test Files  4 passed (4)
      Tests  17 passed (17)

> twiggy-genie@0.1.0 build
> next build
 ✓ Compiled successfully in 5.0s
   Generating static pages (16/16)

> twiggy-genie@0.1.0 db:verify
> tsx prisma/verify.ts
{
  "firstImport": { "restaurants": 120, "dishes": 3000, "duplicateDishNameCount": 882 },
  "secondImport": { "restaurants": 120, "dishes": 3000, "duplicateDishNameCount": 882 },
  "openRestaurants": 111,
  "closedRestaurants": 9,
  "r001Dishes": 25
}
```

### Live HTTP Verification (`npx tsx scripts/verify-phase2-http.ts`)
```text
A. POST /api/eval/token => 200 { hasToken: true }
   GET /mcp (Bearer) => 200 {
  server: 'twiggy-genie-mcp',
  authenticated: true,
  userId: 'cmy10nmul00009w1c3e1tje2g',
  tools: [
    'search_restaurants',
    'get_menu',
    'add_to_cart',
    'view_cart',
    'preview_order',
    'place_order',
    'track_order',
    'cancel_order'
  ]
}
B. GET /api/auth/me => 200 {
  id: 'cmy10nmul00009w1c3e1tje2g',
  diet: 'veg',
  allergens: [ 'peanut' ],
  city: 'Hyderabad'
}
C. GET /api/restaurants => 200 {
  count: 2,
  first: { id: 'R040', name: 'Sweet Express 40', estimatedEtaMinutes: 31 }
}
D. GET /api/cart => 201 200 {
  restaurantId: 'R094',
  itemCount: 1,
  subtotal: 403,
  taxes: 20,
  deliveryFee: 40,
  total: 463,
  etaMinutes: 56
}
E. Unsafe dish rejected => 422 {
  ok: false,
  error: {
    code: 'DIET_VIOLATION',
    message: `Dish "Kung Pao Chicken (Large)" (D0258) is classified as 'nonveg', which violates a 'veg' diet.`
  }
}
F. Cross-user cart isolation => {
  userBCartItems: 0,
  crossUserDeleteStatus: 403,
  crossUserDeleteBody: {
    ok: false,
    error: {
      code: 'FORBIDDEN',
      message: "Cannot delete another user's cart item"
    }
  }
}
G. Closed restaurant rejected => 409 {
  ok: false,
  error: {
    code: 'RESTAURANT_CLOSED',
    message: 'Restaurant Urban Junction 52 (R052) is currently closed and cannot accept orders.'
  }
}
```

---

## 4. Known Limitations (Pending Subsequent Phases)
1. **MCP JSON-RPC Tool Dispatch (`POST /mcp`)**: Currently authenticates Bearer tokens via `requireAuthenticatedUser` and returns `501` until Phase 3/4 binds live `commerce-service.ts` handlers over Streamable HTTP transport.
2. **Gemini Multi-Turn AI Orchestration (`POST /api/chat`)**: Deferred to Phase 5 per implementation roadmap.
3. **Genie AI Web Frontend Pages (`/login`, `/signup`, interactive Chat/Cart/Orders UI)**: Deferred to Phase 6; `/` currently renders live Phase 1 status.
4. **Rate Limiting & External Token Revocation**: In-memory/Redis rate limiting on `/api/auth/login` and `/api/eval/token` and JWT revocation blocklists are not implemented yet (JWT expiration handles session TTL).
