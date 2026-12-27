# Twiggy Genie

**AI-powered food ordering with conversational intelligence and MCP integration.**

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma)](https://www.prisma.io/)
[![Gemini API](https://img.shields.io/badge/Gemini_API-@google%2Fgenai-8E75B2?logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-orange)](https://modelcontextprotocol.io/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/Live_Demo-adobbi--ai.vercel.app-FF5A1F?logo=vercel)](https://adobbi-ai.vercel.app/)

Twiggy Genie is a full-stack AI food ordering platform where users discover meals, manage carts, preview totals, confirm orders, and track or cancel deliveries through a Gemini-powered chat assistant (`Genie`) and an authenticated Model Context Protocol (`/mcp`) server. Every dietary rule, allergen restriction, restaurant opening check, price calculation, and order confirmation invariant is enforced in shared backend TypeScript/PostgreSQL code—never left solely to LLM prompts.

- **Live Deployment (Incognito-Ready):** [https://adobbi-ai.vercel.app/](https://adobbi-ai.vercel.app/)
- **Public MCP Endpoint:** [https://adobbi-ai.vercel.app/mcp](https://adobbi-ai.vercel.app/mcp) *(requires `Authorization: Bearer <TOKEN>`)*
- **Health Check:** [https://adobbi-ai.vercel.app/api/health](https://adobbi-ai.vercel.app/api/health)

---

## Feature Status

| Area | Status | Details & Verification |
| --- | --- | --- |
| **Auth, Profiles & Isolation** | **Implemented & Verified** | Signup/login (`bcryptjs`), `HS256` JWT cookies/Bearer tokens, `POST /api/eval/token` (no secret header), strict per-user IDOR guards |
| **Dataset & Multi-City Dishes** | **Implemented & Verified** | `120` official restaurants (`R001`–`R120`), `3,000` official dishes (`D0001`–`D3000`) + `/api/seed-dishes` all-city expansion (`46` base varieties across 6 cities) |
| **Exact 8 MCP Tools (`/mcp`)** | **Implemented & Verified** | `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` via `@modelcontextprotocol/sdk` + PostgreSQL `mcp_sessions` |
| **Dietary, Allergen & Budget Guardrails** | **Implemented & Verified** | Enforces `veg`, `jain`, `eggetarian`, `nonveg`, all `7` allergens (fails closed if unverified), inclusive spend caps (`tax + delivery`), prompt-injection sanitization |
| **Order Confirmation & Checkout** | **Implemented & Verified** | CSPRNG `confirmation_id` (SHA-256 stored, 5-min TTL, snapshot-bound, atomic consume) + double confirmation above `₹2,000` |
| **Live Tracking, Cancel & PDF Receipts** | **Implemented & Verified** | 1-second live telemetry countdown UI + SSE/polling sync, admin-gated `/status`, eligible cancel (`PLACED`/`CONFIRMED`/`ACCEPTED`), delivered ratings, `jspdf` receipts |
| **Hindi / English / Hinglish Voice Agent** | **Implemented & Verified** | Hindi (`hi-IN`) default + `en-IN` + `Hinglish` Web Speech UI, editable transcripts, confirmation parity (manual text fallback if browser lacks Speech API) |
| **Nutrition Ordering & Daily Tracker** | **Implemented & Verified** | `3,000 / 3,000` documented `ESTIMATED` profiles (`USDA SR Legacy / ICMR-NIN`, auto-populated when sparse), daily goals & manual logs |
| **Group Order & Bill Splitting** | **Implemented & Verified** | Invite link/code (`GRP-XXXXXX`), independent participant diets, Hamilton integer-paise split (`EQUAL`/`ITEM_BASED`), clamped discounts, simulated payment notice |
| **Taste Profile, Like/Dislike & Reorder** | **Implemented & Verified** | Persistent `Like`/`Dislike`/`Favorite` toggles & undo across modals, safe Smart Reorder, Compare Dishes, time/weather picks (`Open-Meteo` optional) |
| **Live 40-Intent Gemini Evaluation** | **Historical `39/40` (`97.5%`)** | Intent `#5` resolved & passing; post-eval deterministic `SPEND_CAP_EXCEEDED` fix tested locally via Vitest while full live rerun awaits Gemini Free Tier daily quota |

---

## Screenshots & Demo

Full capture details and interactive previews live in [docs/screenshots/README.md](docs/screenshots/README.md):

| Genie Chat & Tool Timeline | Discovery & Filtered Menus |
| :---: | :---: |
| ![Genie Chat](docs/screenshots/01-genie-chat.png) | ![Restaurant Discovery](docs/screenshots/02-restaurant-discovery.png) |

| Live Cart & Nutrition | Order Preview & Confirmation |
| :---: | :---: |
| ![Menu and Cart](docs/screenshots/03-menu-and-cart.png) | ![Order Preview Confirmation](docs/screenshots/04-order-preview-confirmation.png) |

| Live Tracker & Cancel Dialog | MCP Inspector (8 / 8 Tools) |
| :---: | :---: |
| ![Order Tracking and Cancel](docs/screenshots/05-order-tracking-and-cancel.png) | ![MCP Inspector Tools](docs/screenshots/06-mcp-inspector-tools.png) |

---

## Core Features

- **AI Conversational Food Discovery**: Multi-turn natural language ordering powered by `@google/genai`, persistent PostgreSQL conversation history, and Server-Sent Events (`status`, `tool_call`, `tool_result`, `delta`, `done`, `error`).
- **Personalized Dietary Preferences**: Backend enforcement for `veg`, `jain`, `eggetarian`, and `nonveg` user profiles.
- **Allergen Protection**: Enforces all 7 tracked allergens (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`), normalizes plural/variant names (`peanuts` → `peanut`), and fails closed on missing or unverified allergen metadata.
- **Restaurant & Menu Search**: Query 120 seeded restaurants and 3,000 dishes across 6 cities with ETA (`prepMinutes + Haversine travel`), spice level, vegetarian/Jain filtering, and open-status enforcement.
- **Live Cart & Server-Side Pricing**: Authoritative `subtotal`, `5%` GST, `₹40` delivery fee below `₹500` (`Free` at/above `₹500`), inclusive spend-cap validation (`SPEND_CAP_EXCEEDED`), and per-dish visual thumbnails.
- **Order Preview & Explicit Confirmation**: Two-step `preview_order` → `place_order` flow using CSPRNG `confirmation_id` tokens (SHA-256 hashed in DB, bound to `userId` and canonical `cartSnapshotHash`, 5-minute TTL) plus mandatory double confirmation above `₹2,000`.
- **Order Tracking, Cancellation, Live Notifications, Ratings & PDF Receipts**: 7-state lifecycle (`PLACED` → `CONFIRMED` → `PREPARING` → `READY_FOR_PICKUP` → `OUT_FOR_DELIVERY` → `DELIVERED`, plus legacy `ACCEPTED` and terminal `CANCELLED`), real-time SSE streams (`GET /api/orders/:id/stream`), deduplicated persistent notifications (`GET /api/notifications`, `POST /api/notifications/read`), strict merchant/admin lifecycle authorization (`POST /api/orders/:id/status` requiring `x-admin-key` matching `ADMIN_API_KEY`), verified-purchase dish & restaurant reviews (`GET/POST /api/reviews/dishes`, `/api/reviews/restaurants`), deterministic order cancellation (`PLACED`/`CONFIRMED`/`ACCEPTED` allowed; `PREPARING`+ rejected with `409`), verified OpenStreetMap / Google Maps coordinate links, and downloadable immutable PDF receipts (`GET /api/orders/:id/receipt`, `GET /api/groups/:id/receipt`).
- **Hindi-First Voice Order Agent**: Top navigation tab with microphone icon (`Voice Order | Split Bill | Nutrition | My Taste Profile | Compare Dishes`), `hi-IN` default alongside `en-IN` and `Hinglish`, Hindi UI & speech synthesis (`SpeechSynthesis`), editable transcripts, permission/browser fallbacks, zero raw audio uploads, and identical preview/double-confirmation safeguards (`docs/VOICE_ORDER_AGENT.md`).
- **Nutrition-Based Smart Ordering & Today's Nutrition Tracker (`GET /api/nutrition`, `/api/nutrition/today`, `/api/nutrition/goals`, `/api/nutrition/logs`, `npm run nutrition:enrich`)**: `DECIMAL(10,2)` 8-nutrient coverage across all `3,000 / 3,000` dishes (`1,782` USDA/ICMR recipe estimates + `1,218` documented category estimates flagged internally for review, never using `0` for missing data), macro/micro/price/meal-type filters (`breakfast`, `lunch`, `dinner`, `snacks`), user-defined daily nutrition goals with IANA timezone tracking, separate manual meal logging vs completed Twiggy orders, partial-cart warnings, and clean verified/estimated badges with data provenance metadata preserved internally on the server (`docs/NUTRITION_INTELLIGENCE.md`).
- **Dynamic Order Modification & Veg ↔ Non-Veg Order Switching (`POST /api/cart/modify`)**: Natural language and UI cart replacement (English, Hindi, Hinglish) showing verified price deltas, restaurant-switch warnings, and nutrition comparisons requiring explicit confirmation before updating the cart, plus order-scoped vegetarian/non-vegetarian switching that preserves permanent profile settings, allergens, and Jain conflict checks.
- **Verified Food Photography (`public/images/dishes/`)**: `44 / 46` base dishes (`2,869 / 3,000` catalog rows) paired with locally optimized CC/PD food photos from Wikimedia Commons and verified platter fallback (`reports/dish-image-report.md`).
- **AI Smart Reorder (`GET /api/reorder/suggestions`, `POST /api/reorder`)**: Analyzes completed non-cancelled orders to identify favorite dishes, frequent restaurants, and recurring cadence, displaying dish images and verified prices and routing one-click reorders through full safety/budget cart validation (with safe alternatives when an item is unavailable).
- **Group Ordering, Participant Diets & AI Bill Splitting (`GET/POST/PATCH /api/groups`, `/join`, `/participants/:participantId`, `/items/:itemId`, `/payments`, `/finalize`)**: Compact invite link copy and invite code/link join (`GRP-XXXXXX`), independent per-participant dietary preferences (`veg`/`jain`/`eggetarian`/`nonveg`) & permanent allergens enforced per selector, integer-paise Hamilton largest-remainder reconciliation (`sum === finalTotalPaise`), organizer opt-in/out (`includeOrganizer`), active participant removal, exact integer-paise group discount consistency across preview/order/split/PDF receipts without double application, explicit `"Simulated payment — no real money will be charged."` status recording, and organizer-only atomic finalization (`docs/BILL_SPLITTING.md`).
- **AI Taste Profile (`GET/DELETE /api/taste-profile`, `POST /api/taste-profile/feedback`)**: Deterministically learns preferred cuisines, spice levels, and categories from real non-cancelled orders plus `Like`/`Dislike`/`Favorite` feedback, preserves explicit dietary/allergen guardrails, isolates per user, and supports full taste reset (`tasteResetAt`) without deleting historical orders.
- **AI Dish Comparison (`POST /api/dishes/compare`)**: Compares 2 to 3 real PostgreSQL dishes side-by-side (price, inclusive total, prep time, spice, veg/Jain/allergen compatibility, and verified nutrition or `"Not available"`), disabling cart addition for incompatible options.
- **Time & Weather-Based Safe Picks (`GET /api/suggestions`)**: Detects local meal windows (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`), fetches optional real-time weather via Open-Meteo (failing gracefully to time-of-day picks without fabricating weather), filters open dishes strictly by user diet, verified allergens, and budget, and stays completely decoupled from checkout.
- **MCP Integration**: Authenticated `/mcp` endpoint built with `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`) and PostgreSQL-backed cross-instance session persistence (`mcp_sessions`).
- **User Authentication & History**: `bcryptjs` password hashing, `HS256` JWTs (`HttpOnly` cookies & `Bearer` headers), `POST /api/eval/token` evaluation provisioning, and per-user conversation/cart/order isolation.

---

## Architecture

Twiggy Genie is a **modular monolith inside a TypeScript monorepo** backed by PostgreSQL 16 and Prisma ORM.

```mermaid
flowchart TD
  User["User / MCP Client"] --> UI["Next.js 15 App Router UI (src/app, src/components)"]
  User --> RestApi["Commerce & Auth REST API (/api/*)"]
  User --> McpHttp["Streamable HTTP /mcp Endpoint (PostgreSQL mcp_sessions)"]
  UI --> ChatApi["/api/chat SSE Endpoint"]
  ChatApi --> Agent["Genie AI Agent (src/agent/* + @google/genai)"]
  Agent --> McpClient["Official MCP Client (InMemoryTransport)"]
  McpClient --> McpTools["8 Exact MCP Tools (@twiggy/mcp + src/mcp/*)"]
  McpHttp --> McpTools
  McpTools --> Domain["Shared Commerce Domain (src/lib/*)"]
  RestApi --> Domain
  Domain --> Prisma["Prisma ORM (prisma/schema.prisma)"]
  Prisma --> Postgres[("PostgreSQL 16")]
```

### Repository Structure

| Path | Responsibility |
| --- | --- |
| `packages/shared` | Shared TypeScript types, diet/allergen normalization constants, Zod schemas for dataset, API, and exact 8 MCP tool inputs |
| `packages/mcp` | Official `@modelcontextprotocol/sdk` `McpServer` factory registering strictly the 8 required MCP tools + stdio entrypoint |
| `src/app` | Next.js 15 UI pages, Commerce/Auth REST APIs (`/api/*`), Genie chat endpoint (`/api/chat`), and Streamable HTTP `/mcp` route |
| `src/lib` | Core domain logic: JWT/password auth, diet/allergen safety, Haversine ETA, server pricing & budget math, order simulator, and transactional `commerce-service` |
| `src/agent` | Gemini agent orchestration, system prompt, NLU cue parser, conversation memory state machine, tool-execution guardrails, and prompt-injection sanitization |
| `src/mcp` | Authenticated MCP handlers bridging to `commerce-service` plus PostgreSQL-backed session lifecycle store (`session-store.ts`) |
| `prisma` | Prisma schema (`users`, `profiles`, `restaurants`, `dishes`, `carts`, `orders`, `order_confirmations`, `conversations`, `messages`, `mcp_sessions`), migrations, idempotent `seed.ts`, and `verify.ts` |
| `data` | Official Twiggy Genie dataset (`120` restaurants, `3,000` dishes, `40` sample evaluation intents) |
| `evals` | Automated 40-intent evaluation runner (`run-evals.ts`) and constraint assertions (`assertions.ts`) |
| `tests` | Unit suites (`tests/unit/*`) and isolated-DB integration suites (`tests/integration/*`) covering Commerce API, MCP persistence, Genie agent, and UI |

---

## Quick Start

### 1. Copy Environment Variables

**Windows PowerShell:**
```powershell
Copy-Item .env.example .env
```

**Linux / macOS:**
```bash
cp .env.example .env
```

Edit `.env` to set `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and optional `MCP_SESSION_TTL_MINUTES`.

### 2. Start PostgreSQL, Migrate & Seed

```bash
docker compose up -d --wait
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run nutrition:enrich
```

### 3. Verify & Run

```bash
npm run typecheck
npm test
npm run db:verify
npm run dev
```

Open `http://localhost:3000` (or the next free port logged by Next.js).

---

## Environment Variables

| Variable | Required | Default / Example | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | `postgresql://postgres:postgres_twiggy@localhost:5434/twiggy_genie?schema=public` | PostgreSQL 16 connection string |
| `JWT_SECRET` | Yes | 32+ char CSPRNG secret | Signing secret for HS256 JWT tokens across REST APIs and `/mcp` |
| `GEMINI_API_KEY` | Yes (live AI) | Server-side key | Google Gemini API credential (`@google/genai`); never exposed with `NEXT_PUBLIC_` |
| `GEMINI_MODEL` | Optional | `gemini-3.5-flash-lite` | Model name used by `src/agent/genie-agent.ts` |
| `MCP_SESSION_TTL_MINUTES` | Optional | `30` | Idle expiration (in minutes) for PostgreSQL-backed `/mcp` sessions |
| `ADMIN_API_KEY` | Optional (Required in prod for admin routes) | Secret token | Required in `x-admin-key` header for merchant/admin order status updates (`POST /api/orders/:id/status`), production order simulation, and nutrition ingestion (`POST /api/nutrition`) |
| `ENABLE_ORDER_SIMULATOR` | Optional | `false` | When `true` in production, allows authenticated demo order progression via `POST /api/orders/:id/simulate` (disabled by default in production unless `ADMIN_API_KEY` is provided) |
| `USDA_FDC_API_KEY` | Optional | USDA FDC key | Enables live [USDA FoodData Central](https://fdc.nal.usda.gov/api-guide.html) lookups during `npm run nutrition:enrich` |

---

## Test Logins & Evaluation Access

Twiggy Genie does **not** ship hardcoded static user passwords in the repository or seed database. Reviewers can test any profile cleanly in an incognito browser or via API/MCP in two ways:

1. **Interactive Web UI (`/`)**: Open the app in an incognito window and click **Create Account (Sign Up)** with your chosen email, password (`8+` chars), city, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and budget.
2. **Instant Passwordless Evaluation Token (`POST /api/eval/token`)**: Creates a fresh isolated user and returns a signed `Bearer` JWT compatible with `/mcp`, `/api/chat`, and `/api/*` (no extra secret header required):

```bash
# Example 1: Vegetarian + Peanut-free in Bengaluru (₹500 budget)
curl -X POST https://adobbi-ai.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

# Example 2: Jain + Gluten-free in Mumbai
curl -X POST https://adobbi-ai.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"jain","allergens":["gluten"],"city":"Mumbai"}'

# Example 3: Non-Veg + Shellfish-free in Chennai
curl -X POST https://adobbi-ai.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"nonveg","allergens":["shellfish"],"city":"Chennai"}'
```

---

## AI Usage Log

| Surface | Model / Provider | Role & Guardrails | Verification |
| --- | --- | --- | --- |
| **Runtime Conversational Agent** | Google Gemini API (`@google/genai`, `gemini-3.5-flash-lite`) | Multi-turn intent understanding (English, Hindi, Hinglish) and tool selection over strictly the 8 MCP tools (`src/agent/genie-agent.ts`). Never trusts LLM math/safety directly: backend enforces diet, allergens, closed restaurants, budget caps, prompt-injection sanitization, and 2-step confirmation (`src/agent/guardrails.ts`, `src/lib/commerce-service.ts`). | Verified via `tests/unit/agent-intent-guardrails.test.ts`, `tests/integration/genie-agent.test.ts`, and `evals/run-evals.ts` (`39/40` historical live score) |
| **Nutritional Dataset Enrichment** | Deterministic recipe estimator (`src/lib/nutrition-providers/indian-recipe-estimator.ts`) + optional USDA FoodData Central (`USDA_FDC_API_KEY`) | Computed all `3,000` dish nutrition rows in `data/dish-nutrition.json` from USDA SR Legacy & ICMR-NIN ingredient references (`ESTIMATED`, never marked `VERIFIED` without authoritative proof). | Verified across all `3,000` dishes in `tests/unit/dataset.test.ts` and `reports/nutrition-enrichment-report.json` |
| **Engineering & Coding Workflow** | AI coding assistant workflow paired with manual architecture review | Used for iterative scaffolding, test expansion, Vercel deployment debugging, and documentation audits; every edit was independently checked via `npm run typecheck`, `vitest`, `next build`, and git diff audits. | All checks re-executed after edits (`typecheck`, `38/38` unit tests, `33`-route `next build`) |

---

## MCP Documentation

Twiggy Genie implements Streamable HTTP (`/mcp` for `POST`, `GET`, `DELETE`) via the official `@modelcontextprotocol/sdk`, authenticates every request using `Authorization: Bearer <TOKEN>`, stores zero credentials in session rows, and persists active session state in PostgreSQL (`mcp_sessions`) with sliding TTL and cross-instance cold-worker rehydration.

Exposed tools (strictly these 8 names):
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Full configuration for `POST /api/eval/token`, Claude Desktop, Cursor, and MCP Inspector is in [docs/MCP.md](docs/MCP.md) and [MCP_PRODUCTION_READINESS.md](MCP_PRODUCTION_READINESS.md).

---

## API & Security Documentation

- **Commerce & Chat API Reference**: Full endpoint table, payloads, HTTP status codes, and ownership rules moved to [docs/API.md](docs/API.md).
- **Security Controls**: Details on JWT/bcrypt auth, per-user IDOR guards, 4-diet & 7-allergen enforcement, unknown-allergen rejection, inclusive spend-cap validation, snapshot replay protection, prompt-injection isolation, and XSS-safe Markdown rendering live in [docs/SECURITY.md](docs/SECURITY.md).

---

## Evaluation Results

| Verification Mode | Model / Scope | Result | Key Metrics |
| --- | --- | --- | --- |
| **Live Gemini 40-Intent Eval** (`npm run eval`) | `gemini-3.5-flash-lite` + real `/api/eval/token`, MCP & PostgreSQL | **Historical `39 / 40` passed (`97.5%`)** | Intent #5 resolved & passing (`8` tools, double confirmation enforced); `0` diet, allergen, unconfirmed-order, or prompt-injection violations; `150` tool calls; `32,332 ms` avg latency (with `4.2s`/call Free-Tier pacing); `1,110,060` tokens (`$0.170615`); Intent `#1` failed (`₹326 > ₹300`) prior to deterministic spend-cap fix — **`40 / 40` is not claimed** until a full live re-evaluation confirms it |
| **Deterministic Code Budget & Security Fixes** (post-eval) | Code-enforced `SPEND_CAP_EXCEEDED`, tax + delivery math, admin lifecycle auth, exact paise group discount | **Verified in unit/integration tests** | Full live `npm run eval` rerun pending Gemini Free Tier daily quota availability (`429`, `500` RPD limit) |
| **Automated Vitest Suite** (`npm test`) | Isolated `twiggy_genie_test` PostgreSQL DB + scripted agent & `jsdom` UI | **`17 / 17` files, `79 / 79` tests passed** | Covers auth, admin-only status transitions, group invite/discount consistency, diet/allergen/closed guardrails, cross-instance MCP persistence, spend caps, order cancellation, ratings, receipts, voice UI, Hinglish, nutrition, reorder, taste profile, time/weather picks, and maps |

See [PHASE6_REPORT.md](PHASE6_REPORT.md) for the full per-intent breakdown.

---

## Testing & Verification Commands

```bash
npm run typecheck
npm test
npm run build
npm run db:verify
npx tsx scripts/verify-mcp-inspector.ts
```

Optional live Gemini evaluation (requires `GEMINI_API_KEY` and available quota):

```bash
npm run eval
```

---

## Deployment

Twiggy Genie deploys cleanly on **Vercel as a single Next.js application from repository root `.`** (do not use multi-service `vercel.json`; `@twiggy/mcp` is an internal workspace library transpiled by Next.js and `/mcp` is exposed directly by `src/app/mcp/route.ts`).

- **Live Production URL**: [https://adobbi-ai.vercel.app/](https://adobbi-ai.vercel.app/)
- **Vercel Settings**: Root Directory `.`, Framework Preset `Next.js`, `postinstall: "prisma generate"`, `runtime = "nodejs"` + `maxDuration = 60` on `/api/chat` and `/mcp`, and pooled managed PostgreSQL `DATABASE_URL`.
- **Public MCP Endpoint**: [https://adobbi-ai.vercel.app/mcp](https://adobbi-ai.vercel.app/mcp) (`Authorization: Bearer <TOKEN>` via `/api/eval/token`).
- **Database One-Time Setup** *(run separately with a direct PostgreSQL URL, never during every deploy)*: `npx prisma migrate deploy`, `npm run db:seed`, `npm run nutrition:enrich`.
- **Serverless SSE Note**: `POST /mcp` and `DELETE /mcp` are fully serverless-safe via `mcp_sessions`; long-lived SSE streams (`GET /mcp`, `/api/orders/[id]/stream`) are bounded by function execution duration and use UI HTTP polling fallbacks cleanly.

Full managed PostgreSQL, Vercel settings, environment variable names, health checks, and multi-request `/mcp` curl checks live in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Documentation Links

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [MCP_PRODUCTION_READINESS.md](MCP_PRODUCTION_READINESS.md)
- [docs/API.md](docs/API.md)
- [docs/MCP.md](docs/MCP.md)
- [docs/SECURITY.md](docs/SECURITY.md)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- [docs/AI_WALKTHROUGH_PREPARATION.md](docs/AI_WALKTHROUGH_PREPARATION.md)
- [docs/VOICE_ORDER_AGENT.md](docs/VOICE_ORDER_AGENT.md)
- [docs/NUTRITION_INTELLIGENCE.md](docs/NUTRITION_INTELLIGENCE.md)
- [docs/SMART_REORDER.md](docs/SMART_REORDER.md)
- [docs/BILL_SPLITTING.md](docs/BILL_SPLITTING.md)
- [docs/NUTRITION_ASSISTANT.md](docs/NUTRITION_ASSISTANT.md)
- [docs/TASTE_PROFILE.md](docs/TASTE_PROFILE.md)
- [docs/DISH_COMPARISON.md](docs/DISH_COMPARISON.md)
- [PHASE6_REPORT.md](PHASE6_REPORT.md)
- [reports/FINAL_HACKATHON_RUBRIC_AUDIT.md](reports/FINAL_HACKATHON_RUBRIC_AUDIT.md)
- [reports/FINAL_SUBMISSION_READINESS.md](reports/FINAL_SUBMISSION_READINESS.md)

---

## License

The Twiggy Genie application source code (`src/`, `packages/`, `prisma/`, `tests/`, `evals/`, `scripts/`, and project documentation) is licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 K Vignesh`).

**Third-Party & Challenge Dataset Disclaimer**: The MIT License applies strictly to the original application source code in this repository. The official India AI Open Round 2 dataset under `data/` (`restaurants.*`, `dishes.*`, `intents.json`, `data/README.md`), third-party food photography assets in `public/images/dishes/` (`CC0`, `CC BY`, `CC BY-SA`, `GFDL`, Public Domain — documented in [data/dish-images.json](data/dish-images.json) and [reports/dish-image-report.md](reports/dish-image-report.md)), and third-party packages or external APIs remain subject to their respective licenses and challenge terms.
