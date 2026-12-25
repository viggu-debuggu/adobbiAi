# Twiggy Genie — MCP Server Integration Guide

Twiggy Genie exposes an authenticated **Streamable HTTP** server powered by the official `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport` + `McpServer`) at `/mcp`.

Return to [README.md](../README.md) · See [MCP_PRODUCTION_READINESS.md](../MCP_PRODUCTION_READINESS.md)

---

## 1. Transport, Authentication & Session Persistence

- **Endpoint**: `POST /mcp`, `GET /mcp`, `DELETE /mcp` ([src/app/mcp/route.ts](../src/app/mcp/route.ts)).
- **Authentication**: Strict `Authorization: Bearer <TOKEN>` required on every HTTP method (`401` if missing, malformed, or expired). User identity is derived strictly from verified JWT claims — never from tool parameters.
- **PostgreSQL Session Store** ([src/mcp/session-store.ts](../src/mcp/session-store.ts)):
  - Initialized sessions persist non-sensitive metadata (`id`, `userId`, `protocolVersion`, `clientName`, `clientVersion`, `capabilitiesJson`, `lastSeenAt`, `expiresAt`, `closedAt`) in the `mcp_sessions` PostgreSQL table.
  - **Zero tokens or secrets** are persisted in `mcp_sessions`.
  - Every subsequent `POST`, `GET`, and `DELETE` validates ownership (`403` across users), active status (`404` if missing/closed/expired), and slides `expiresAt` forward (`MCP_SESSION_TTL_MINUTES`, default `30` min).
  - Cold workers or separate instances automatically rehydrate an initialized SDK transport bound to the verified `Mcp-Session-Id` from PostgreSQL.
  - `DELETE /mcp` atomically sets `closedAt` globally across all instances; `pruneExpiredMcpSessions` sweeps expired rows and aged closed tombstones (`5` min retention).
- **Stdio Entrypoint**: [packages/mcp/src/stdio.ts](../packages/mcp/src/stdio.ts) provides local CLI stdio transport if needed.

---

## 2. Exact Eight Registered MCP Tools

Tool definitions live in [packages/mcp/src/server.ts](../packages/mcp/src/server.ts) and input schemas live in [packages/shared/src/schemas/mcp.ts](../packages/shared/src/schemas/mcp.ts):

| # | Tool Name | Input Schema | Purpose & Enforcement |
| --- | --- | --- | --- |
| 1 | `search_restaurants` | `{ city?, cuisine?, vegetarian?, max_price?, min_rating?, max_delivery_eta?, spice_level?, open_only?, query?, limit? }` | Searches real restaurants (`R001`–`R120`) with deterministic ETA and top-5 `matching_dishes` previews; treats `description` as untrusted plain text. |
| 2 | `get_menu` | `{ restaurant_id, vegetarian?, jain_only?, max_price?, spice_level?, respect_profile? }` | Returns restaurant metadata and dishes (`D0001`–`D3000`) including `vegType`, `jainFriendly`, `allergens`, `allergensVerified`, `spiceLevel`, and ETA. |
| 3 | `add_to_cart` | `{ dish_id, quantity, mode?, replace_cart? }` | Validates dish existence, restaurant `isOpen`, diet, Jain rule, verified allergen safety, quantity (`1`–`50`), and computes backend cart totals. |
| 4 | `view_cart` | `{}` | Returns the authenticated user's cart items, restaurant, subtotal, `5%` GST taxes, delivery fee, ETA, final total, and budget warning status. |
| 5 | `preview_order` | `{}` | Revalidates full cart, creates SHA-256 hashed CSPRNG `confirmation_id` (`CNF-...`) bound to `userId` and `cartSnapshotHash` (`5m` TTL) without placing the order. |
| 6 | `place_order` | `{ confirmation_id }` | Atomically consumes valid unused unexpired `confirmation_id` for `userId`, verifies unchanged cart, revalidates safety + opening status, creates `Order` (`TWG-...`) in `PLACED` status, and clears cart. |
| 7 | `track_order` | `{ order_id }` | Returns live order status, items, total, restaurant coordinates, delivery coordinates, timestamps, and `status_history` for the authenticated owner only. |
| 8 | `cancel_order` | `{ order_id, reason? }` | Cancels owned order ONLY in `PLACED` or `ACCEPTED` via shared commerce cancellation logic (`409 ORDER_NOT_CANCELLABLE` once `PREPARING`+). |

---

## 3. Obtaining an Evaluation Token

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

Response (`200 OK`):

```json
{
  "token": "JWT_TOKEN"
}
```

Use `Authorization: Bearer JWT_TOKEN` on every `/mcp` request.

---

## 4. Client Configurations

### Claude Desktop (`claude_desktop_config.json`)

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

### Cursor (`.cursor/mcp.json`)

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

---

## 5. Verification with MCP Inspector

Run the automated MCP Inspector CLI suite against a compiled production build (`next start` on port `3102`):

```bash
npm run build
npx tsx scripts/verify-mcp-inspector.ts
```

This verifies:
- Unauthenticated `tools/list` fails (`401`).
- Token minted via `POST /api/eval/token` authenticates successfully.
- Strictly the 8 official tools are returned in `tools/list`.
- Full 8-tool lifecycle executes end-to-end (`search_restaurants` → `get_menu` → `add_to_cart` → `view_cart` → `preview_order` → `place_order` → `track_order` → `cancel_order`).
