# Twiggy Genie

AI-powered food ordering platform built with Next.js 15 App Router, TypeScript, PostgreSQL, Prisma ORM, Zod, Official MCP TypeScript SDK, Gemini API, and Tailwind CSS.

---

## Project Architecture (Monorepo)

- `packages/shared` (`@twiggy/shared`): Shared TypeScript types, dietary/allergen normalization helpers, and Zod validation schemas (dataset schemas, domain API schemas, and exact 8 MCP tool input schemas).
- `packages/mcp` (`@twiggy/mcp`): Dedicated MCP server workspace registering the exact 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
- `src/app`: Next.js 15 App Router frontend, Twiggy Commerce API (`/api/*`), and authenticated `/mcp` endpoint.
- `src/lib`: Shared backend domain layer (`auth.ts`, `safety.ts`, `eta.ts`, `pricing.ts`, `security.ts`, `commerce-service.ts`, `order-simulator.ts`).
- `prisma`: PostgreSQL schema, SQL migrations, idempotent Zod-validated dataset importer (`seed.ts`), and verification script (`verify.ts`).
- `data`: Official Twiggy Genie dataset (`120` restaurants, `3,000` dishes, `40` sample intents).

---

## Quick Start

1. **Copy environment variables**:
   ```bash
   cp .env.example .env
   ```
2. **Start PostgreSQL 16 (`localhost:5434`)**:
   ```bash
   docker compose up -d --wait
   ```
3. **Install dependencies, run migrations & seed dataset**:
   ```bash
   npm install
   npx prisma generate
   npx prisma migrate deploy
   npm run db:seed
   ```
4. **Run verification & dev server**:
   ```bash
   npm run typecheck
   npm test
   npm run dev
   ```

---

## Commerce API Reference (Phase 2)

All protected endpoints resolve user identity strictly from a verified HS256 JWT supplied via `Authorization: Bearer <TOKEN>` or the `twiggy_session` `HttpOnly` cookie. Never pass `userId` in client requests.

### Authentication & Profile
| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `POST /api/auth/signup` | Public | Creates user (`bcryptjs` hash), profile, preferences (`veg` \| `jain` \| `eggetarian` \| `nonveg`, normalized allergens, `budget`), and default delivery address; returns `{ ok: true, data: { user, token } }` (`201`). |
| `POST /api/auth/login` | Public | Validates email & password; returns `{ ok: true, data: { user, token } }` (`200`) or `401`. |
| `POST /api/auth/logout` | Public | Clears `twiggy_session` cookie. |
| `GET /api/auth/me` | JWT | Returns authenticated user profile, dietary preferences, allergens, budget, and saved addresses (`200` / `401`). |
| `PUT /api/auth/profile` | JWT | Updates user name, city, diet preference, normalized allergens, budget limit, and default delivery address. |

### Evaluation Token
| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `POST /api/eval/token` | Public | Accepts `{ diet, allergens, city, budget? }` (supports `veg`, `jain`, `eggetarian`, `nonveg`; normalizes e.g. `peanuts` -> `peanut`). Creates a fresh isolated user + profile and returns `{ "token": "<JWT>" }`. Authenticates against `/api/*` and `/mcp` via `Authorization: Bearer <TOKEN>`. |

### Restaurants & Menus
| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/restaurants` | Optional JWT | Searches actual seeded restaurants (`city`, `cuisine`, `vegetarian`, `min_rating`, `max_price`, `max_delivery_eta`, `spice_level`, `open_only`, `q`, `limit`) with deterministic delivery ETA calculation. |
| `GET /api/restaurants/:id` | Optional JWT | Returns restaurant metadata (`R001`–`R120`) and calculated ETA range (`404` if missing). |
| `GET /api/restaurants/:id/menu` | Optional JWT | Returns restaurant and dishes (`D0001`–`D3000`, preserving duplicate dish names) with optional `vegetarian`, `jain_only`, `max_price`, `spice_level`, `respect_profile` filters. |

### Cart Management
| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/cart` | JWT | Returns authenticated user's cart with backend-computed `subtotal`, `taxes` (5%), `deliveryFee` (₹40 under ₹500, ₹0 >= ₹500), `total`, and `etaMinutes`. |
| `POST /api/cart/items` | JWT | Adds `{ dishId, quantity, replaceCart? }`. Enforces open restaurant status (`409`), diet & Jain rules (`422`), and allergen safety (`422`). |
| `PUT /api/cart/items/:itemId` | JWT | Updates quantity (`0` deletes item); enforces item ownership (`403` across users) and safety revalidation. |
| `DELETE /api/cart/items/:itemId` | JWT | Removes item owned by authenticated user (`403` across users). |
| `DELETE /api/cart` | JWT | Clears all items in the authenticated user's cart. |

### Order Foundation & Lifecycle
Supported `OrderStatus` values: `PLACED` -> `ACCEPTED` -> `PREPARING` -> `OUT_FOR_DELIVERY` -> `DELIVERED`, or `CANCELLED`.

| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `POST /api/orders/preview` | JWT | Validates non-empty cart, availability, diet, allergens, and budget; returns itemized preview and CSPRNG `confirmationId` whose SHA-256 hash is stored bound to user & cart snapshot (`5m` TTL). |
| `POST /api/orders` | JWT | Requires `confirmationId`; rejects invalid/expired/used/cross-user/mutated-cart requests; atomically consumes confirmation and creates `Order` (`PLACED`) + `OrderStatusHistory`. |
| `GET /api/orders` | JWT | Lists orders owned by the authenticated user. |
| `GET /api/orders/:id` | JWT | Fetches order details and `statusHistory` (strict `403` ownership check). |
| `POST /api/orders/:id/cancel` | JWT | Cancels owned orders in `PLACED` or `ACCEPTED` state (`409 ORDER_NOT_CANCELLABLE` once `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or `CANCELLED`). |
| `POST /api/orders/:id/simulate` | JWT | Deterministic simulator advancing order state along `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` for testing. |

---

## Deterministic ETA & Safety Guardrails

- **Delivery ETA**: `etaMinutes = prepMinutes + max(5, round(distanceKm * 2.5) + 4)`, using Haversine distance when user coordinates exist and deterministic city centroids (`CITY_CENTROIDS`) otherwise.
- **Diet & Allergen Enforcement**: Runs in backend domain functions (`validateDiet`, `validateJainEligibility`, `validateAllergens`, `validateBudget`, `validateRestaurantAvailability`, `calculateDeliveryETA`, `calculateCartTotal`) inside `add_to_cart`, `preview_order`, and `place_order`. Dishes with unverified allergen flags (`allergensVerified: false`), missing allergen arrays, or untracked user allergen categories are always treated as unsafe.

---

## MCP Server (Streamable HTTP) — `/mcp`

Twiggy Genie exposes an official `@modelcontextprotocol/sdk` Streamable HTTP endpoint at:

```text
https://YOUR-MCP-DOMAIN/mcp
```

Supporting `POST` (initialize, `tools/list`, `tools/call`, notifications), `GET` (SSE notification stream with `Mcp-Session-Id`), and `DELETE` (session termination), backed by PostgreSQL (`mcp_sessions`, configurable `MCP_SESSION_TTL_MINUTES`, default `30` minutes) so sessions survive worker restarts and multi-instance/serverless routing, exposing **strictly** the 8 tools:
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. See [MCP_PRODUCTION_READINESS.md](file:///c:/Users/vigne/Downloads/TwiggyGenie/MCP_PRODUCTION_READINESS.md) for deployment architecture and cross-request session verification.

### 1. Obtain a Bearer Token (`POST /api/eval/token`)

```bash
curl -s -X POST https://YOUR-MCP-DOMAIN/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Hyderabad",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "JWT_TOKEN"
}
```

Use `Authorization: Bearer JWT_TOKEN` on every `/mcp` request.

### 2. Claude Desktop Configuration Example

In `claude_desktop_config.json` (using `mcp-remote` for Streamable HTTP + Bearer Auth):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://YOUR-MCP-DOMAIN/mcp",
        "--header",
        "Authorization: Bearer ${TWIGGY_MCP_TOKEN}"
      ],
      "env": {
        "TWIGGY_MCP_TOKEN": "JWT_TOKEN"
      }
    }
  }
}
```

### 3. Cursor Configuration Example

In `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://YOUR-MCP-DOMAIN/mcp",
      "headers": {
        "Authorization": "Bearer JWT_TOKEN"
      }
    }
  }
}
```

### 4. Verify with MCP Inspector

Run end-to-end automated MCP Inspector CLI checks against a freshly built Next.js server:

```bash
npm run build
npx tsx scripts/verify-mcp-inspector.ts
```

---

## Genie AI Agent & Chat API (Phase 4)

- **Architecture**: `src/agent/` (`genie-agent.ts`, `system-prompt.ts`, `tool-executor.ts`, `conversation-memory.ts`, `intent-parser.ts`, `guardrails.ts`) connects Google Gemini (`@google/genai`, configured default `gemini-3.5-flash-lite`) directly to the 8 official MCP tools over `InMemoryTransport` while enforcing backend safety, prompt-injection isolation (`<untrusted_restaurant_data>`), per-turn `get_menu` result caching, a bounded `MAX_TOOL_LOOP_ITERATIONS = 12` safety ceiling, and two-turn / ₹2,000+ confirmation state in code.
- **Endpoints**:
  - `POST /api/chat`: Multi-turn conversational ordering with SSE streaming (`event: status | tool_call | tool_result | delta | done | error`) or JSON (`stream: false`). Fails closed (`503 MODEL_UNAVAILABLE`) when `GEMINI_API_KEY` is absent.
  - `GET / POST /api/chat/conversations`: List or create user-scoped conversations.
  - `GET / DELETE /api/chat/conversations/:id`: Fetch full message + tool-trace history (across browser refreshes) or delete a conversation (`403 FORBIDDEN` across users).
- **40-Intent Evaluation Suite (`evals/`)**:
  ```bash
  GEMINI_API_KEY=... npm run eval
  ```
  Executes all 40 scenarios in [intents.json](file:///c:/Users/vigne/Downloads/TwiggyGenie/data/intents.json) through real `/api/eval/token` users and MCP tools, writing machine-readable latency, token, cost, and constraint-violation metrics to `evals/results/latest.json` (gitignored). See [PHASE6_REPORT.md](file:///c:/Users/vigne/Downloads/TwiggyGenie/PHASE6_REPORT.md) for full run metrics (`39/40` passed on `gemini-3.5-flash-lite`, Intent #5 resolved and passing).

---

## Genie AI Web Application UI (Phase 5)

- **Three-Pane Responsive Workspace** (`/`):
  - **Left Sidebar**: Twiggy Genie branding, `+ New chat`, persistent conversation list with delete support, user dietary/city profile modal (`PUT /api/auth/profile`), and logout (`POST /api/auth/logout`).
  - **Main Chat Workspace**: Auth gate (`Sign in` / `Create account` with diet, 7-allergen selector, city, budget, delivery address), tailored welcome prompts, live SSE streaming bubbles, readable tool-activity timeline (`Searching restaurants`, `Getting menus`, `Adding items`, `Viewing cart`, `Previewing order`, `Placing order`, `Tracking order`), error retry controls, and explicit confirmation prompts (`> ₹2,000` double-check notice).
  - **Right-Side Live Cart Panel**: Authoritative restaurant open/closed status, item quantities (`+`/`−`/remove), `Subtotal`, `Taxes (GST 5%)`, `Delivery fee`, `Total`, delivery ETA, `Preview order` (`POST /api/orders/preview`), and latest order status card.
  - **Mobile Responsive Drawers**: Compact header controls open accessible slide-over drawers for Conversations (`Menu`) and Cart (`Cart`).

---

## Demo Login, Testing & Deployment Guide

### Demo Account / Quick Start
1. Start the database and seed the dataset (`docker compose up -d --wait && npx prisma migrate deploy && npm run db:seed`), then launch `npm run dev` (or `npm run build && npm run start`).
2. Open `http://localhost:3000`, switch to the **Create account** tab, and register with your chosen email, password (min 8 chars), city, diet (`veg` \| `jain` \| `eggetarian` \| `nonveg`), allergens, and budget, **or** mint a headless evaluation JWT via `POST /api/eval/token`.

### Test Commands
- **TypeScript check across all workspaces**: `npm run typecheck`
- **All unit & integration suites (isolated `twiggy_genie_test` DB)**: `npm test`
- **Idempotent dataset verification**: `npm run db:verify`
- **Production Next.js build**: `npm run build`
- **MCP Inspector CLI end-to-end check**: `npx tsx scripts/verify-mcp-inspector.ts`
- **Live Gemini 40-intent evaluation (requires `GEMINI_API_KEY`)**: `npm run eval`

### Production Deployment Checklist
1. Provision managed PostgreSQL 16+ and set production `DATABASE_URL` and a 256-bit `JWT_SECRET`.
2. Add your private server-side `GEMINI_API_KEY`, optional `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`), and optional `MCP_SESSION_TTL_MINUTES` (defaults to `30`) — never prefix secrets with `NEXT_PUBLIC_`.
3. Run `npx prisma migrate deploy && npm run db:seed && npm run build && npm run start`.
4. Verify `GET /api/health` returns `{ ok: true, restaurants: 120, dishes: 3000 }` and verify multi-request `/mcp` sessions (`initialize` -> `tools/list` -> `DELETE`) using authenticated requests (see [MCP_PRODUCTION_READINESS.md](file:///c:/Users/vigne/Downloads/TwiggyGenie/MCP_PRODUCTION_READINESS.md)).
