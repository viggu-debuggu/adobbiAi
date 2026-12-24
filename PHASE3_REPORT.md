# Phase 3 Implementation Report — Twiggy MCP Server

## 1. MCP Architecture

Twiggy Genie's MCP server sits cleanly between external MCP clients / AI agents and the authoritative PostgreSQL-backed Commerce service layer:

```text
External Client / MCP Inspector / AI Agent
   │  Authorization: Bearer <JWT>
   │  Mcp-Session-Id: <UUID>
   ▼
Next.js Route Handler: src/app/mcp/route.ts
   │  - Verifies JWT via src/lib/auth.ts (same config as Commerce API)
   │  - Binds userId strictly to the MCP session
   │  - Routes POST / GET / DELETE to WebStandardStreamableHTTPServerTransport
   ▼
packages/mcp/src/server.ts (@twiggy/mcp)
   │  - Registers strictly the exact 8 tools using strict Zod schemas
   │  - Formats structuredContent + JSON text responses
   ▼
src/mcp/handlers.ts -> src/lib/commerce-service.ts -> PostgreSQL (Prisma)
```

---

## 2. Transport Implementation (`src/app/mcp/route.ts`)

- **SDK Transport**: Uses `@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js` (`WebStandardStreamableHTTPServerTransport`) on `/mcp`.
- **Supported HTTP Methods**:
  - `POST /mcp`: Handles `initialize` (creating a session UUID via `crypto.randomUUID()`), `notifications/*`, `tools/list`, and `tools/call`. Rejects malformed JSON (`400 -32700`), non-initialize requests missing `Mcp-Session-Id` (`400 -32000`), and unknown sessions (`404 -32000`).
  - `GET /mcp`: Validates Bearer JWT + `Mcp-Session-Id` and opens the Streamable HTTP SSE stream for server-initiated events/notifications.
  - `DELETE /mcp`: Validates Bearer JWT + `Mcp-Session-Id`, closes the transport, invokes `onsessionclosed`, and removes the session cleanly.
- **Session & Disconnect Safety**: Stateful session map stored on `globalThis` with 30-minute idle TTL eviction, `onclose` cleanup, and request `abort` handling so disconnected clients do not leak resources.

---

## 3. Authentication Flow

1. Client calls `POST /api/eval/token` (or `/api/auth/login`) to obtain a signed `HS256` JWT:
   ```json
   POST /api/eval/token
   { "diet": "veg", "allergens": ["peanuts"], "city": "Hyderabad", "budget": 500 }
   -> { "token": "<JWT>" }
   ```
2. Client sends `Authorization: Bearer <TOKEN>` on every `POST /mcp`, `GET /mcp`, and `DELETE /mcp` request.
3. `authenticateMcpRequest()` calls `verifyAccessToken()` + `loadAuthenticatedUserById()` from [src/lib/auth.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/lib/auth.ts) — the exact same verifier used by the Commerce API.
4. Invalid, missing, or expired tokens return HTTP `401` (`-32001`). Tokens are never logged.
5. `Mcp-Session-Id` lookups verify `session.userId === authenticatedUser.id` and return `403` (`-32003`) if another user attempts to use the session ID.

---

## 4. Exact Eight MCP Tools & Zod Schemas (`packages/shared/src/schemas/mcp.ts`)

All 8 schemas use `.strict()` so unrecognized or spoofed parameters (such as injected `user_id` or `delivery_address`) are rejected by Zod before tool execution.

| # | Tool Name | Strict Zod Input Schema | Description |
| --- | --- | --- | --- |
| 1 | `search_restaurants` | `{ city?, cuisine?, vegetarian?, max_price?, min_rating?, max_delivery_eta?, spice_level?, open_only?, query?, limit? }` | Searches real seeded restaurants with deterministic ETA, diet, spice, and price filters. |
| 2 | `get_menu` | `{ restaurant_id, vegetarian?, jain_only?, max_price?, spice_level?, respect_profile? }` | Returns official menu items with `dish_id`, `name`, `price`, `diet_classification`, `jain_friendly`, `spice_level`, `allergens`, `prep_minutes`, `available`, and ETA. |
| 3 | `add_to_cart` | `{ dish_id, quantity (1..50), replace_cart? }` | Calls Commerce service; strictly enforces diet, Jain eligibility, all 7 allergens (plus unknown/unverified allergen rejection), restaurant opening status, and budget feedback. |
| 4 | `view_cart` | `{}` | Returns user's cart (`restaurant`, `dishes`, quantities, unit prices, `subtotal`, `taxes`, `delivery_charges`, `final_amount`, `eta_minutes`). |
| 5 | `preview_order` | `{}` | Validates full cart + safety + opening status, stores SHA-256 hash of CSPRNG `confirmation_id` bound to user & `cartSnapshotHash` with 5-minute TTL, and returns preview without creating an order. |
| 6 | `place_order` | `{ confirmation_id }` | Atomically consumes confirmation hash via `updateMany` inside `prisma.$transaction`, verifies unchanged snapshot, revalidates safety/status/prices, and creates `Order` (`PLACED`). |
| 7 | `track_order` | `{ order_id }` | Returns current status, items, totals, `status_history`, and timestamps strictly for the authenticated owner (`403` otherwise). |
| 8 | `cancel_order` | `{ order_id, reason? }` | Enforces ownership and cancellation restrictions (`PLACED`/`ACCEPTED` only). |

---

## 5. Two-Step Confirmation & Concurrency Mechanism

- **Hash-Only Storage**: `preview_order` generates a 128-bit CSPRNG `CNF-...` ID, computes `SHA-256(confirmation_id)` via `hashConfirmationId()`, stores only the hash in `order_confirmations.confirmationId`, and sets `expiresAt = now + 5 minutes`.
- **Atomic Single-Use Claim**: Inside `prisma.$transaction`, `place_order` runs `updateMany({ where: { confirmationId: hash, userId, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })`. Under concurrent `Promise.all` requests, PostgreSQL row-level locks ensure `count === 1` for only one caller while duplicates fail with `CONFIRMATION_ALREADY_USED`.
- **Snapshot Binding**: Recomputes `SHA-256` over `{ userId, restaurantId, sortedItems(dishId, quantity, unitPrice), deliveryAddress, totalAmount }`; any cart edit or price change after preview triggers `CART_CHANGED`.

---

## 6. Security Decisions

- **Untrusted Descriptions**: Restaurant & dish `description` fields are treated strictly as plain string data (`description`) with zero prompt parsing, directive following, or secret interpolation. Verified against both dataset injections (`R007`, `R023`, `R041`) and a synthetic adversarial restaurant attempting to bypass allergens, alter diet, auto-place orders, and leak `JWT_SECRET`.
- **Backend Authority**: Even if tool calls pass invalid arguments or come from a compromised prompt, `commerce-service.ts` + `safety.ts` + strict Zod schemas independently enforce user identity, diet, Jain rules, allergens, restaurant status, and confirmation ownership.
- **No Raw Token Logging or Storage**: Confirmation IDs are hashed with SHA-256 before DB persistence; Bearer tokens are verified in memory and redacted/omitted from error logs.

---

## 7. MCP Inspector Testing Results & Actual Examples (`scripts/verify-mcp-inspector.ts`)

Tested with `@modelcontextprotocol/inspector` (`v2.13.0`) in `--cli` HTTP mode against the compiled Next.js server (`http://localhost:3102/mcp`):

```text
0. Unauthenticated MCP Inspector rejected: Command failed: ... --cli http://localhost:3102/mcp --transport http -q --method tools/list
1. Inspector tools/list => [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order'
]
2. Inspector search_restaurants => { count: 2, first: 'R040' }
3. Inspector get_menu => {
  restaurant: 'R040',
  safeDishesReturned: 6,
  firstDish: {
    dish_id: 'D0981',
    name: 'Veg Thali (Coastal) (Regular)',
    price: 399
  }
}
4. Inspector add_to_cart => { item_count: 1, final_amount: 459 }
5. Inspector view_cart => {
  restaurant: 'R040',
  subtotal: 399,
  taxes: 20,
  delivery_charges: 40,
  final_amount: 459
}
6. Inspector preview_order => {
  confirmation_id: 'CNF-JXFSo5GrXEPhMiiSOv9cLg',
  final_amount: 459,
  expires_at: '2026-12-24T03:57:09.063Z'
}
7. Inspector place_order => {
  order_id: 'cmy10zglp000d9w607yllfpll',
  order_number: 'TWG-BHJIBVN6Z4X6',
  status: 'PLACED',
  final_amount: 459
}
8. Inspector track_order => {
  order_id: 'cmy10zglp000d9w607yllfpll',
  status: 'PLACED',
  historyCount: 1
}
9. Inspector cancel_order => {
  order_id: 'cmy10zglp000d9w607yllfpll',
  status: 'CANCELLED',
  cancelled_at: '2026-12-24T03:52:12.618Z'
}
```

---

## 8. Integration & Verification Output (`npm run typecheck`, `npm test`, `npm run build`)

Executed against the isolated `twiggy_genie_test` PostgreSQL database (`tests/integration/mcp-server.test.ts` + Phase 1/2 suites):

- `npm run typecheck`: Passed across root, `@twiggy/shared`, and `@twiggy/mcp`.
- `npm test`: **5 test files passed, 20/20 tests passed**:
  - `tests/integration/mcp-server.test.ts` (3 multi-scenario suites covering all 22 MCP protocol, concurrency, confirmation expiry/replay/hijack/cart-change, allergen, diet, closed restaurant, and prompt-injection tests).
  - `tests/integration/commerce-api.test.ts` (6 suites covering Phase 2 API endpoints 1–22).
  - `tests/unit/safety-eta-pricing.test.ts` (7 tests).
  - `tests/unit/dataset.test.ts` (3 tests).
  - `tests/unit/mcp-contract.test.ts` (1 test).
- `npm run build`: Passed (`next build`, exit code `0`).

---

## 9. Remaining Limitations
1. **In-Memory MCP Session Map (`globalThis.mcpSessions`)**: Suitable for a single Node.js instance/container; horizontal multi-instance scaling would require a shared Redis session/event store or stateless transport mode.
2. **Gemini AI Orchestrator (`POST /api/chat`) & Web Frontend UI**: Deferred to Phase 4 / Phase 5 per project phases.
3. **`src/mcp/stdio.ts` Standalone Entrypoint**: Root Next.js app binds `/mcp` Streamable HTTP; standalone stdio execution with authenticated DB handlers (`TWIGGY_MCP_TOKEN`) can be wired if desktop stdio transport without `mcp-remote` is desired.
