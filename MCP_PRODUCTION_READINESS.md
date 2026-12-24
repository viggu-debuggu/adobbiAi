# Twiggy Genie — MCP Session Persistence & Production Readiness Report

## 1. Root Cause of the Session Persistence Risk
- **Prior implementation**: [src/app/mcp/route.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/app/mcp/route.ts) stored every Streamable HTTP session (`{ userId, server, transport, lastSeenAt }`) exclusively in a process-local `globalThis.mcpSessions` `Map`.
- **Failure mode in production**: Twiggy Genie is a Next.js 15 App Router modular monolith (`export const dynamic = "force-dynamic"` on `/mcp`) targeting multi-instance containers or serverless workers (e.g., Vercel, Cloud Run, multi-replica Render/Railway). When Request 1 (`initialize`) lands on Instance A and Request 2 (`notifications/initialized`, `tools/list`, `tools/call`, `GET`, or `DELETE`) lands on Instance B (or after a container restart/scale-in), Instance B has an empty process-local `Map` and rejects the valid `Mcp-Session-Id` with `404 Session not found or expired`.
- **Transport protocol dependency**: `@modelcontextprotocol/sdk`'s stateful `WebStandardStreamableHTTPServerTransport` requires `_initialized === true` and `sessionId === req.headers.get("mcp-session-id")` on every subsequent `POST`, `GET`, and `DELETE` request.

---

## 2. Architecture Before vs. After

### Before
```text
Client ──POST initialize──▶ Instance A (saves session in globalThis Map)
Client ──POST tools/list──▶ Instance B (empty Map ──▶ 404 Session not found)
```

### After (Modular Monolith Preserved + Shared PostgreSQL Store)
```text
                          ┌──────────────────────────────┐
Client ──POST initialize─▶│ Instance A                   │
                          │  ├─ Auth Bearer JWT -> userId│
                          │  ├─ Insert mcp_sessions row  ├──▶ PostgreSQL 16 (mcp_sessions)
                          │  └─ Cache local warm entry   │       ▲
                          └──────────────────────────────┘       │
                                                                 │ (Authoritative lookup,
Client ──POST tools/call─▶┌──────────────────────────────┐       │  ownership check, TTL refresh,
  (with Mcp-Session-Id)   │ Instance B (cold worker)     ├───────┘  & atomic DELETE closedAt)
                          │  ├─ Auth Bearer JWT -> userId│
                          │  ├─ Verify userId & expiresAt│
                          │  ├─ Rehydrate SDK Server +   │
                          │  │  WebStandardStreamableHTTP│
                          │  └─ Execute exact 8 MCP tools│
                          └──────────────────────────────┘
```

### Key Implementation Details
1. **PostgreSQL Schema ([prisma/schema.prisma](file:///c:/Users/vigne/Downloads/TwiggyGenie/prisma/schema.prisma))**: Added `McpSession` (`mcp_sessions` table, migration `20261224161542_add_mcp_sessions`) storing `id` (`Mcp-Session-Id` UUID), `userId` (`onDelete: Cascade`), `protocolVersion`, `clientName`, `clientVersion`, `capabilitiesJson`, `lastSeenAt`, `expiresAt`, and `closedAt`. **Zero JWTs, passwords, or secrets are stored.**
2. **Session Lifecycle Store ([src/mcp/session-store.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/mcp/session-store.ts))**:
   - **Authoritative DB verification on every request**: `verifyAndTouchMcpSession` checks PostgreSQL before using any local cache (`404` if missing/closed/expired, `403` if owned by another user) and slides `expiresAt` forward atomically when active.
   - **Cold-worker SDK rehydration**: When a request lands on an instance without a warm entry, `resolveMcpTransportForSession` instantiates a fresh `createTwiggyMcpServer` + `WebStandardStreamableHTTPServerTransport` bound to `sessionIdGenerator: () => session.id` and executes an internal `initialize` handshake through the public SDK API before dispatching the request.
   - **Bounded local warm cache (`MAX_WARM_SESSIONS = 250`)**: Speeds single-instance reuse while evicting oldest warm objects locally without deleting persisted DB sessions.
   - **Termination & Expiry Pruning**: `DELETE /mcp` invokes `closePersistentMcpSession`, atomically marking `closedAt` in PostgreSQL so every instance rejects replays (`404`). `pruneExpiredMcpSessions` removes expired sessions and aged closed tombstones (`CLOSED_RETENTION_MS = 5m`).

---

## 3. Infrastructure & Environment Variables

- **Required Infrastructure**: Existing PostgreSQL 16+ database (`DATABASE_URL`) — no Redis or external microservice required.
- **Environment Variables** (see [.env.example](file:///c:/Users/vigne/Downloads/TwiggyGenie/.env.example)):
  - `DATABASE_URL`: PostgreSQL connection string (`?schema=public`)
  - `JWT_SECRET`: Server-side HS256 signing key (min 32 chars in production; shared consistently across Commerce API and `/mcp`)
  - `GEMINI_API_KEY`: Server-side Google Gemini API key (for `/api/chat` and `eval`)
  - `GEMINI_MODEL`: Defaults to `gemini-3.5-flash-lite`
  - `MCP_SESSION_TTL_MINUTES`: Optional sliding idle TTL in minutes (defaults to `30`)

---

## 4. Verification Summary

| Check | Scope & Environment | Observed Result |
| --- | --- | --- |
| `npm run typecheck` | Root, `@twiggy/shared`, `@twiggy/mcp` | **Passed** (`0` TS errors) |
| `npm test` | All `9` suites against isolated `twiggy_genie_test` PostgreSQL DB (incl. cross-instance cold rehydration, process-local failure contrast, cross-user `403`, missing `400`, expired/deleted `404`, `GET /mcp` SSE stream, cleanup, Genie-to-MCP agent, Commerce API) | **Passed (`35 / 35` tests)** |
| `npm run build` | Next.js `15.5.31` production bundle (`23` routes) | **Passed** |
| `npm run db:verify` | Idempotent seed & schema verification (`twiggy_genie`) | **Passed** (`120` restaurants, `3,000` dishes, `mcp_sessions` present) |
| `npx tsx scripts/verify-mcp-inspector.ts` | Official `@modelcontextprotocol/inspector` CLI against compiled `next start` (`localhost:3102/mcp`) | **Passed** (unauth rejected; all 8 tools discovered & executed end-to-end) |
| `npm run eval` | Live Gemini 40-intent suite | **Not re-run** to preserve Gemini Free Tier quota |

---

## 5. Multi-Request `/mcp` Verification & Deployment Commands

### Deploy
```bash
npx prisma migrate deploy
npm run db:seed
npm run build
npm run start
```

### Verify Multi-Request `/mcp` Session Lifecycle
```bash
# 1. Mint a Bearer token
TOKEN=$(curl -s -X POST https://YOUR-MCP-DOMAIN/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).token)")

# 2. Initialize and capture Mcp-Session-Id
curl -i -s -X POST https://YOUR-MCP-DOMAIN/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"verify-cli","version":"1.0.0"}}}'

# 3. Call tools/list with Mcp-Session-Id (works even if routed to a different instance)
curl -s -X POST https://YOUR-MCP-DOMAIN/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Session-Id: YOUR_SESSION_ID" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

# 4. Terminate session globally
curl -i -s -X DELETE https://YOUR-MCP-DOMAIN/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Mcp-Session-Id: YOUR_SESSION_ID"
```

---

## 6. Remaining Production Deployment Limitations
1. **Long-Lived `GET /mcp` SSE Streams on Serverless Hosts**: `POST /mcp` JSON-RPC tool calls (`search_restaurants` through `cancel_order`) and session state are fully serverless-safe via PostgreSQL persistence and rehydration. However, keeping a persistent `GET /mcp` SSE push stream open is constrained by serverless execution timeouts (e.g. Vercel function max duration) and does not replay cross-node in-flight server-initiated notifications (`eventStore` is not backed by an external pub/sub broker because Twiggy Genie's 8 tools return synchronous structured JSON responses over `POST`).
2. **Same-Process Verification vs Live Multi-Replica Cluster**: Cross-instance recovery was verified deterministically by clearing the warm transport cache between live HTTP calls and by running `next start` with MCP Inspector CLI; deployment onto a live multi-replica platform (Vercel/Cloud Run) has not yet been executed in this local workspace.
