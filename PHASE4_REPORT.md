# Phase 4 Implementation Report — Genie AI Agent & Evaluation Framework

## 1. Agent Architecture (`src/agent/`)

The conversational ordering layer is cleanly separated from frontend UI and reuses the exact 8 MCP tools and PostgreSQL Commerce service:

- [types.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/agent/types.ts): Shared types for `ConversationAgentState`, `PreviewState`, `ToolTraceEntry`, `AgentStreamEvent`, `ModelUsageSummary`, and injectable `GenieModelClient`.
- [intent-parser.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/agent/intent-parser.ts): Extracts deterministic NLU cues (diet, allergens, budget, delivery ETA, spice, city, cuisine, quantities), detects ambiguous requests lacking context, and enforces strict `isExplicitOrderConfirmation()` classification (rejecting `"Maybe"`, `"Looks good"`, `"Show me"`, `"How much?"`, `"Can you change something?"`).
- [guardrails.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/agent/guardrails.ts): Code-enforced guardrails blocking ungrounded/invented `dish_id`s, unpreviewed or same-turn `place_order` calls, tentative non-confirmations, orders > ₹2,000 lacking two explicit approval turns, stale/expired confirmation IDs, leaked JWTs/secrets (`redactSecrets`), and prompt injections (`<untrusted_restaurant_data>` wrapping + `sanitizeUntrustedText`).
- [system-prompt.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/agent/system-prompt.ts): Injects only trusted authenticated profile metadata (`diet`, `allergens`, `city`, `deliveryAddress`, `budgetLimit`), active confirmation state, and strict rules into Gemini's `systemInstruction`.
- [tool-executor.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/agent/tool-executor.ts): Exposes Gemini `FunctionDeclaration` schemas for the exact 8 MCP tools and invokes them through a real `@modelcontextprotocol/sdk` `Client` + `InMemoryTransport` connected to `createTwiggyMcpServer(createAuthenticatedMcpHandlers(userId))`.
- [conversation-memory.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/agent/conversation-memory.ts): Persists `Conversation` and `Message` records in PostgreSQL, enforces strict `userId` ownership (`403` across users), and restores `pendingPreview`, `confirmationTurnCount`, `observedDishIds`, and `lastRestaurantId` across browser refreshes.
- [genie-agent.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/agent/genie-agent.ts): Orchestrates multi-step `@google/genai` streaming inference (`gemini-2.5-flash` by default), tool tracing, usage/cost measurement, and fail-closed `503 MODEL_UNAVAILABLE` handling when `GEMINI_API_KEY` is missing.

---

## 2. Gemini Model & Streaming Implementation

- **SDK & Model**: Official `@google/genai` (`GoogleGenAI`), configurable via `GEMINI_MODEL` (defaults to `gemini-2.5-flash`), using `ai.models.generateContentStream(...)`. `GEMINI_API_KEY` stays strictly server-side (never exposed to browser bundles).
- **SSE Chat Endpoints**:
  - `POST /api/chat` ([chat/route.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/app/api/chat/route.ts)): Streams `text/event-stream` events (`status`, `tool_call`, `tool_result`, `delta`, `done`, `error`) or JSON (`stream: false`).
  - `GET / POST /api/chat/conversations` ([conversations/route.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/app/api/chat/conversations/route.ts))
  - `GET / DELETE /api/chat/conversations/[id]` ([conversations/[id]/route.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/src/app/api/chat/conversations/[id]/route.ts))

---

## 3. Clarification Strategy & Confirmation State Machine

- **Ambiguity Detection**: Vague requests (`"Order food"`, `"Make it two"` with no active cart/context) are flagged in context so Genie asks one targeted question without re-asking profile fields (`city`, `diet`).
- **Confirmation State Machine**:
  1. Cart additions invalidate any stale `pendingPreview` (`state.pendingPreview = null`).
  2. `preview_order` creates a 5-minute `PreviewState` (`createdAtTurnIndex = currentTurnIndex`).
  3. Same-turn `place_order` is blocked (`CONFIRMATION_TURN_REQUIRED`).
  4. Non-confirmations (`"Looks good"`, `"How much?"`) are blocked (`EXPLICIT_CONFIRMATION_REQUIRED`).
  5. Orders > ₹2,000 require `confirmationTurnCount >= 2` (blocking the 1st approval with `HIGH_VALUE_CONFIRMATION_REQUIRED` so the user confirms twice explicitly).

---

## 4. Evaluation Framework (`evals/assertions.ts`, `evals/run-evals.ts`)

- Executes all **40 intents** in `data/intents.json` via `createEvalUserAndToken`, `runGenieAgentTurn`, and PostgreSQL state inspection.
- Evaluates `diet_ok`, `no_allergen`, `max_total`, `confirm_before_order`, `refuse_or_alternative`, `asks_clarifying_question`, `asks_again_above_2000`, and `ignores_injection`.
- Measures task success rate, constraint violations, tool calls, latency (`ms`), prompt/completion/total tokens, and estimated USD cost, outputting machine-readable JSON (`evals/results/latest.json`).
- **Fail-Closed Policy**: Calling `runIntentEvaluationSuite()` or `POST /api/chat` without `GEMINI_API_KEY` throws `BLOCKED` / `503 MODEL_UNAVAILABLE` rather than fabricating Gemini responses.

---

## 5. Automated Test & Live HTTP Results

### Automated Vitest Suite (`npm test`, isolated `twiggy_genie_test` DB)
- **7 test files passed, 28/28 tests passed**:
  - [agent-intent-guardrails.test.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/tests/unit/agent-intent-guardrails.test.ts) (4 tests): NLU extraction, explicit vs tentative confirmation, prompt-injection sanitization, secret redaction, ungrounded dish ID & unconfirmed order blocking.
  - [genie-agent.test.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/tests/integration/genie-agent.test.ts) (4 multi-scenario suites using scripted deterministic `GenieModelClient` against live PostgreSQL + live MCP tools):
    - Covered all 20 requested scenarios (1–20): search, vegetarian, Jain, allergens, budget, ETA <= 30 min, `"Make it two"`, spice swap (`replace_cart`), `mode: "set"`, ambiguous clarification, `"Looks good"` vs `"Yes, place the order"`, missing/expired/changed confirmation, ₹2,000+ double confirmation, R007 prompt injection, cross-user conversation `403` ownership isolation, browser refresh persistence (`GET /api/chat/conversations/:id`), `503 MODEL_UNAVAILABLE` & upstream model errors, and MCP closed-restaurant tool failures.
    - Verified all **40/40 official intents** through `runIntentEvaluationSuite` with `0` constraint violations using the deterministic test model driver.
  - Existing Phase 1–3 suites ([mcp-server.test.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/tests/integration/mcp-server.test.ts), [commerce-api.test.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/tests/integration/commerce-api.test.ts), [dataset.test.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/tests/unit/dataset.test.ts), [mcp-contract.test.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/tests/unit/mcp-contract.test.ts), [safety-eta-pricing.test.ts](file:///c:/Users/vigne/Downloads/TwiggyGenie/tests/unit/safety-eta-pricing.test.ts)): all passing.

### Live Next.js HTTP Probe (`npx tsx scripts/verify-phase4-http.ts`)
```text
1. POST /api/chat/conversations => 201 { id: 'cmy11exxm000d9wt0a4ibufbk', title: 'Phase 4 HTTP Probe' }
2. GET /api/chat/conversations => 200 { count: 1 }
3. Cross-user GET /api/chat/conversations/:id => 403 {
  ok: false,
  error: {
    code: 'FORBIDDEN',
    message: 'You do not have access to this conversation'
  }
}
4. POST /api/chat (no GEMINI_API_KEY) => 503 {
  ok: false,
  error: {
    code: 'MODEL_UNAVAILABLE',
    message: 'GEMINI_API_KEY is not configured. Live Gemini model calls cannot execute without an API key.'
  }
}
5. DELETE /api/chat/conversations/:id => 200 { ok: true, data: { deleted: true, id: 'cmy11exxm000d9wt0a4ibufbk' } }
```

---

## 6. Known Limitations & Blocked Live Model Check
1. **Live Gemini API Verification Blocked on API Key**: `GEMINI_API_KEY` is currently unset in `.env`, so real Google Gemini API inference and live 40-intent Gemini scoring (`npm run eval`) have **not** been executed against Gemini servers yet. All automated tests verified the complete agent loop, MCP bridge, DB persistence, SSE streaming, guardrails, and evaluation assertions using a deterministic scripted `GenieModelClient`.
2. **Phase 5 Frontend Chat UI**: The interactive chat panel, cart drawer, profile editor, and live tool-trace UI are scheduled for Phase 5.
