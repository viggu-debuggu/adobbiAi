# Twiggy Genie — Production Deployment Guide

Return to [README.md](../README.md) · See [MCP_PRODUCTION_READINESS.md](../MCP_PRODUCTION_READINESS.md)

---

## 1. Prerequisites
- **Node.js**: 20+ (tested on Node 24)
- **PostgreSQL**: 16+ (managed PostgreSQL such as Cloud SQL, Neon, RDS, Supabase, or Railway; local dev provided via [docker-compose.yml](../docker-compose.yml))
- **Google Gemini API Key**: Required server-side for live `/api/chat` and `npm run eval`

---

## 2. Production Environment Configuration

Configure these server-side environment variables in your hosting provider (never expose secrets with `NEXT_PUBLIC_`):

| Variable | Required | Example / Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | `postgresql://USER:PASS@HOST:5432/twiggy_genie?schema=public` | Primary PostgreSQL 16+ database |
| `JWT_SECRET` | Yes | 256-bit random CSPRNG hex/base64 string (`>= 32` chars) | HS256 JWT signing across Commerce API and `/mcp` |
| `GEMINI_API_KEY` | Yes (for AI chat) | Server-side key from Google AI Studio | Powers `/api/chat` (`@google/genai`) |
| `GEMINI_MODEL` | Optional | `gemini-3.5-flash-lite` | Target Gemini model ID |
| `MCP_SESSION_TTL_MINUTES` | Optional | `30` | Idle expiration in minutes for PostgreSQL-backed `mcp_sessions` |
| `ADMIN_API_KEY` | Yes (prod) | High-entropy random secret | Timing-safe `x-admin-key` secret for `POST /api/orders/:id/status`, `/api/orders/:id/simulate`, and `POST /api/nutrition` |
| `ENABLE_ORDER_SIMULATOR` | Optional | `false` | Set `"true"` only if authenticated customers may run demo `/simulate` in production |
| `ENABLE_LIVE_WEATHER` | Optional | `true` | Enables live Open-Meteo lookups on `GET /api/suggestions` (falls back gracefully on timeout/offline) |

---

## 3. Vercel Single-Project Deployment (Recommended)

Deploy Twiggy Genie as a **single Next.js monolith deployment** on Vercel. The root [`vercel.json`](../vercel.json) pins the single Next.js application (`framework: "nextjs"`, `installCommand: "npm install"`, `buildCommand: "npm run build"`) without any multi-service split, so Vercel does not misdetect `packages/mcp` or a nonexistent `app/` directory as separate services. `@twiggy/mcp` and `@twiggy/shared` remain internal npm workspace libraries bundled automatically via `next.config.ts` (`transpilePackages`), and `prisma/schema.prisma` includes `binaryTargets = ["native", "rhel-openssl-3.0.x"]` for Vercel's Linux serverless runtime.

### Exact Vercel Dashboard Settings
- **Root Directory**: `.` *(leave blank / repository root; never set to `app` or `packages/mcp`)*
- **Framework Preset**: `Next.js`
- **Install Command**: `npm install` *(runs `postinstall: "prisma generate"` cleanly)*
- **Build Command**: `npm run build` *(`prisma generate && next build`)*
- **Public App URL**: `https://adobbi-ai.vercel.app/`
- **Public MCP Endpoint**: `https://adobbi-ai.vercel.app/mcp` *(authenticated via `Authorization: Bearer <TOKEN>` from `/api/eval/token` or `/api/auth/login`)*
- **Function Runtime & Timeout**: `src/app/api/chat/route.ts` and `src/app/mcp/route.ts` explicitly export `runtime = "nodejs"` and `maxDuration = 60` (compatible with Vercel Hobby/Pro plans).

### Managed PostgreSQL Migration & One-Time Seeding
Database schema migrations, catalog seeding, and nutrition enrichment must **not** execute inside Vercel's per-deploy build step. Instead, run them once (or per schema release) from a trusted terminal using a **direct** PostgreSQL connection string (`DATABASE_URL` without PgBouncer transaction pooling), while configuring Vercel's runtime `DATABASE_URL` with your provider's **pooled** connection string (e.g., Neon `-pooler` or Supabase `?pgbouncer=true&connection_limit=1`):

```bash
# Run locally or in CI against direct managed PostgreSQL URL:
npx prisma migrate deploy
npm run db:seed
npm run nutrition:enrich
npm run db:verify
```

---

## 4. Container & Bare-Metal Build Sequence

Docker image build (multi-stage non-root Node 22 container in [Dockerfile](../Dockerfile)):
```bash
docker build -t twiggy-genie:latest .
```

Bare-metal release commands:

Execute these exact package commands during release:

```bash
npm ci
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run build
npm run start
```

- `npx prisma migrate deploy` applies all SQL migrations including `20261224161542_add_mcp_sessions`.
- `npm run db:seed` idempotently seeds the 120 official restaurants and 3,000 dishes without duplicating rows.

---

## 4. Post-Deployment Verification

### Health & Dataset Integrity
```bash
curl -s https://YOUR-DOMAIN/api/health
```
Expected response (`200 OK`):
```json
{ "ok": true, "data": { "restaurants": 120, "dishes": 3000 } }
```

### Multi-Request `/mcp` Session Verification
Verify PostgreSQL session persistence and authenticated Streamable HTTP execution across separate requests:

```bash
# 1. Mint evaluation token
TOKEN=$(curl -s -X POST https://YOUR-DOMAIN/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).token)")

# 2. Initialize session & inspect Mcp-Session-Id header
curl -i -s -X POST https://YOUR-DOMAIN/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"prod-smoke","version":"1.0.0"}}}'

# 3. Call tools/list with captured Mcp-Session-Id
curl -s -X POST https://YOUR-DOMAIN/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Session-Id: YOUR_SESSION_ID" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

# 4. Terminate session globally
curl -i -s -X DELETE https://YOUR-DOMAIN/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Mcp-Session-Id: YOUR_SESSION_ID"
```

---

## 5. Deployment Notes & Constraints
- **Modular Monolith**: Next.js App Router, Commerce REST APIs, Genie AI agent, and `/mcp` deploy together as a single service backed by PostgreSQL (`src/lib/db.ts` reuses a global singleton `PrismaClient` across warm serverless invocations).
- **MCP Persistence & Long-Lived SSE Limitations on Vercel Serverless**:
  - `POST /mcp` (`enableJsonResponse: true`) and `DELETE /mcp` work reliably across stateless serverless invocations via PostgreSQL `mcp_sessions` cold-worker rehydration (`src/mcp/session-store.ts`).
  - Persistent `GET /mcp` and `GET /api/orders/[id]/stream` SSE streams are bounded by serverless function execution timeouts (`maxDuration`) and in-memory event broadcasting; UI views (`OrderTrackerModal`, `SplitBillModal`) maintain automatic HTTP polling fallback cleanly.
- **Local Verification vs Hosted Deployment**: All automated suites (`npm test`), production build (`npm run build`), database verification (`npm run db:verify`), and live compiled `verify-mcp-inspector.ts` checks have been verified locally; hosted Vercel deployment awaits user trigger.
