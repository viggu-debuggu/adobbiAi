# Twiggy Genie — Commerce & Chat API Reference

All protected endpoints resolve the authenticated user strictly from a verified HS256 JWT supplied via `Authorization: Bearer <TOKEN>` or the `twiggy_session` `HttpOnly` cookie. Client-supplied `userId` values are never trusted.

Return to [README.md](../README.md) · See [docs/SECURITY.md](SECURITY.md)

---

## 1. Health Endpoint

| Method & Path | Auth | Success Status | Response Summary |
| --- | --- | --- | --- |
| `GET /api/health` | Public | `200 OK` | `{ ok: true, restaurants: 120, dishes: 3000 }` verifying PostgreSQL readiness |

---

## 2. Authentication & Profile Endpoints

| Method & Path | Auth | Request / Filters | Responses & Rules |
| --- | --- | --- | --- |
| `POST /api/auth/signup` | Public | `{ email, password, fullName, city, diet, allergens, budget?, deliveryAddress }` | `201 Created`: hashes password (`bcryptjs`), normalizes allergens, creates `User`, `UserProfile`, `UserPreference`, and default `Address`; returns `{ ok: true, data: { user, token } }` + sets `HttpOnly` cookie. `409` on duplicate email; `400` on validation error. |
| `POST /api/auth/login` | Public | `{ email, password }` | `200 OK`: constant-time password check; returns `{ ok: true, data: { user, token } }` + cookie. `401` on invalid credentials. |
| `POST /api/auth/logout` | Public | — | `200 OK`: clears `twiggy_session` cookie. |
| `GET /api/auth/me` | JWT / Cookie | — | `200 OK`: returns sanitized user profile, `diet`, `allergens`, `budget`, `deliveryAddress`. Never returns `passwordHash`. `401` if unauthenticated. |
| `PUT /api/auth/profile` | JWT / Cookie | `{ fullName?, city?, diet?, allergens?, budget?, deliveryAddress? }` | `200 OK`: updates user profile, preferences (`veg` \| `jain` \| `eggetarian` \| `nonveg`), and default address for authenticated user only. `400` / `401`. |

---

## 3. Mandatory Evaluation Token Endpoint

| Method & Path | Auth | Request Payload | Behavior & Response |
| --- | --- | --- | --- |
| `POST /api/eval/token` | Public (No secret header required) | `{ "diet": "veg" \| "jain" \| "eggetarian" \| "nonveg", "allergens": string[], "city": string, "budget"?: number }` | Normalizes allergen aliases (e.g., `peanuts` → `peanut`), creates a fresh isolated synthetic `User` + `UserProfile` + `UserPreference` + `Address`, and returns `200 OK`: `{ "token": "<JWT>" }`. The token authenticates against `/api/*`, `/api/chat`, and `/mcp` via `Authorization: Bearer <TOKEN>`. `400` on invalid input. |

---

## 4. Restaurant & Menu Discovery

| Method & Path | Auth | Query Parameters | Notes & Rules |
| --- | --- | --- | --- |
| `GET /api/restaurants` | Optional JWT | `city`, `cuisine`, `vegetarian`, `min_rating`, `max_price`, `max_delivery_eta`, `spice_level`, `open_only`, `q`, `limit` | Returns real seeded restaurants (`R001`–`R120`), deterministic `estimatedDeliveryEtaMinutes`, and up to 5 `matchingDishes` previews. Restaurant `description` is plain data only. |
| `GET /api/restaurants/:id` | Optional JWT | Path `:id` (`R001`–`R120`) | Returns restaurant metadata and calculated ETA range. `404 RESTAURANT_NOT_FOUND` if missing. |
| `GET /api/restaurants/:id/menu` | Optional JWT | Path `:id`; query: `vegetarian`, `jain_only`, `max_price`, `spice_level`, `respect_profile` | Returns restaurant + dishes (`D0001`–`D3000`, duplicate dish names preserved) with `allergensVerified`, `jainFriendly`, `vegType`, and ETA. |

---

## 5. Cart Management

All cart mutations run backend safety checks (`validateRestaurantAvailability`, `validateDiet`, `validateJainEligibility`, `validateAllergens`, and `calculateCartTotal`).

| Method & Path | Auth | Request Body | Ownership & Validation Rules |
| --- | --- | --- | --- |
| `GET /api/cart` | JWT / Cookie | — | `200 OK`: authenticated user's cart with backend `subtotal`, `taxes` (`5%` GST), `deliveryFee` (`₹40` below `₹500`, `₹0` at/above `₹500`), `total`, and `etaMinutes`. |
| `POST /api/cart/items` | JWT / Cookie | `{ dishId, quantity, mode?: "increment" \| "set" \| "remove", replaceCart?: boolean }` | `200 OK`: returns updated cart. Rejects closed restaurant (`409 RESTAURANT_CLOSED`), cross-restaurant cart conflict without `replaceCart: true` (`409`), diet/Jain/allergen/unverified-allergen violations (`422`), or unknown dish (`404`). |
| `PUT /api/cart/items/:itemId` | JWT / Cookie | `{ quantity }` (`0` deletes item) | `200 OK`: updates item quantity. Rejects access to another user's cart item (`403 FORBIDDEN`). |
| `DELETE /api/cart/items/:itemId` | JWT / Cookie | — | `200 OK`: deletes cart item if owned (`403 FORBIDDEN` across users; `404` if missing). |
| `DELETE /api/cart` | JWT / Cookie | — | `200 OK`: clears all items in the authenticated user's cart. |

---

## 6. Orders, Preview Confirmation, Cancellation, Tracking & Receipts

Supported `OrderStatus` lifecycle states: `PLACED` → `CONFIRMED` → `PREPARING` → `READY_FOR_PICKUP` → `OUT_FOR_DELIVERY` → `DELIVERED` (plus legacy `ACCEPTED` and terminal `CANCELLED`).

| Method & Path | Auth | Request Body | Behavior & Status Codes |
| --- | --- | --- | --- |
| `POST /api/orders/preview` | JWT / Cookie | `{ deliveryAddress? }` | `200 OK`: validates non-empty cart, restaurant `isOpen`, diet, Jain eligibility, and verified allergens; applies clamped group discount when finalizing a `GroupOrder`; computes backend total & ETA; stores SHA-256 hash of a CSPRNG `confirmationId` (`CNF-...`) bound to `userId` and canonical `cartSnapshotHash` (`5` minute TTL); flags `requiresDoubleCheck: true` if `total > 2000`. Rejects empty cart (`400`) or unsafe/closed/duplicate-group state (`409`/`422`). |
| `POST /api/orders` | JWT / Cookie | `{ confirmationId, deliveryAddress? }` | `201 Created`: atomically marks unused, unexpired confirmation consumed for `userId`, verifies `cartSnapshotHash` unchanged, revalidates safety + opening status, applies clamped `GroupOrder.discountPaise` once (`finalizedOrderId`), and creates `Order` (`TWG-...`) + `OrderStatusHistory` (`PLACED`). Rejects missing (`400`), invalid (`404`), cross-user (`403`), expired (`410`), replayed (`409`), or mutated-cart (`409 CART_CHANGED`). |
| `GET /api/orders` | JWT / Cookie | — | `200 OK`: lists authenticated user's orders newest-first with restaurant coordinates, `deliveryCoordinates`, `items`, `discountAmount`, `discountPaise`, `totalPaise`, and `statusHistory`. |
| `GET /api/orders/:id` | JWT / Cookie | Path `:id` (order `id` or `TWG-...` `orderNumber`) | `200 OK`: returns full order detail & `statusHistory` for owner, or read-only live status view for authorized group participants. `403 FORBIDDEN` for unrelated users; `404` if missing. |
| `POST /api/orders/:id/status` | **Admin / Merchant Key** (`x-admin-key` matching `ADMIN_API_KEY`) | `{ status, note? }` | `200 OK`: server/merchant-only lifecycle transition (`PLACED → CONFIRMED → PREPARING → READY_FOR_PICKUP → OUT_FOR_DELIVERY → DELIVERED`), pushing live SSE events & deduplicated group notifications. Normal customer JWTs and forged role headers receive `403 FORBIDDEN`; unauthenticated requests receive `401`. |
| `POST /api/orders/:id/cancel` | JWT / Cookie | `{ reason? }` | `200 OK`: cancels owned order ONLY in `PLACED`, `CONFIRMED`, or `ACCEPTED`, setting `cancelledAt` and appending `OrderStatusHistory` (`CANCELLED`). Returns `409 ORDER_NOT_CANCELLABLE` in `PREPARING`, `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`, `DELIVERED`, or `CANCELLED`; `403` across users. |
| `POST /api/orders/:id/simulate` | JWT / Cookie (restricted in production unless `ADMIN_API_KEY` or `ENABLE_ORDER_SIMULATOR=true`) | `{ targetStatus? }` | `200 OK` (dev/test/admin): deterministic lifecycle simulator advancing an owned order along the status pipeline (`changedBy: "simulator"`). Blocked for customers in `NODE_ENV=production` (`403 FORBIDDEN`); `403` across users; `409` on invalid/terminal transition. |
| `GET /api/orders/:id/stream` | JWT / Cookie | — | `200 OK` (`text/event-stream`): real-time `order_status` SSE updates for owner or authorized group member (`403` for outsiders). |
| `GET /api/orders/:id/receipt` | JWT / Cookie | — | `200 OK` (`application/pdf`): generates immutable PDF order receipt (including group split breakdown & clamped discount when applicable) for owner or active group member (`403` for outsiders). |

---

## 7. Genie Conversational Chat API

| Method & Path | Auth | Behavior |
| --- | --- | --- |
| `GET /api/chat/conversations` | JWT / Cookie | Lists conversations owned by authenticated user (`200 OK`). |
| `POST /api/chat/conversations` | JWT / Cookie | Creates user-scoped conversation (`201 Created`). |
| `GET /api/chat/conversations/:id` | JWT / Cookie | Fetches full message & tool-trace history (`403` across users, `404` if missing). |
| `DELETE /api/chat/conversations/:id` | JWT / Cookie | Deletes owned conversation (`403` across users). |
| `POST /api/chat` | JWT / Cookie | Runs multi-turn Gemini + MCP orchestration (`stream: true` emits SSE `status`, `tool_call`, `tool_result`, `delta`, `done`, `error`). Returns `503 MODEL_UNAVAILABLE` if `GEMINI_API_KEY` is missing. |

---

## 8. Contextual Suggestions, Group Ordering, Notifications, Ratings & Intelligence APIs

| Method & Path | Auth | Behavior & Status Codes |
| --- | --- | --- |
| `GET /api/suggestions` | JWT / Cookie | `200 OK`: returns time-of-day meal slot (`breakfast`, `lunch`, `evening_snacks`, `dinner`), optional fail-graceful Open-Meteo weather snapshot (`available: false` without fabrication on error), and real open DB dishes filtered by user `diet`, verified allergens, and budget. Read-only; never modifies cart or orders. |
| `GET/POST /api/groups`, `PATCH /api/groups/:id`, `POST /api/groups/join`, `/participants`, `/items`, `/payments`, `/finalize`, `GET /api/groups/:id/receipt` | JWT / Cookie | Group ordering with compact invite codes/links (`GRP-...`), independent participant `dietPreference` (`veg`/`jain`/`eggetarian`/`nonveg`), permanent allergen enforcement, Hamilton integer-paise split reconciliation (`EQUAL` / `ITEM_BASED`), clamped `discountPaise`, explicit `"Simulated payment — no real money will be charged."`, and organizer-only atomic cart finalization (`409` if already finalized). |
| `GET /api/notifications`, `POST /api/notifications/read` | JWT / Cookie | User-scoped deduplicated order lifecycle alerts and unread count. |
| `GET/POST /api/reviews/dishes`, `/api/reviews/restaurants`, `PATCH/DELETE /api/reviews/.../:id` | JWT / Cookie (reads public) | Delivered-order-gated ratings (`1–5` stars), XSS sanitization, duplicate prevention, and owner-only edits/deletes. |
| `GET/POST /api/nutrition`, `/api/nutrition/today`, `/api/nutrition/goals`, `/api/nutrition/logs`, `POST /api/cart/modify`, `GET/POST /api/reorder`, `GET/DELETE /api/taste-profile`, `POST /api/dishes/compare` | JWT / Cookie (`POST /api/nutrition` requires `ADMIN_API_KEY`) | Nutrition filtering/daily goal tracker, explicit-confirm dynamic cart swaps, history-backed safe reorders, user taste profile with non-destructive reset, and side-by-side dish comparison. |
