import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTwiggyMcpServer } from "@twiggy/mcp";
import { McpToolName } from "@twiggy/shared";
import { loadAuthenticatedUserById } from "@/lib/auth";
import { checkCartSpendCapForUser } from "@/lib/commerce-service";
import {
  calculateMaxAffordableSubtotal,
  PRICING_CONSTANTS,
} from "@/lib/pricing";
import { DomainError } from "@/lib/errors";
import { createAuthenticatedMcpHandlers } from "@/mcp/handlers";
import {
  enforceAgentToolGuardrails,
  extractDishIdsFromToolResult,
  redactSecrets,
  sanitizeToolOutputForModel,
} from "./guardrails";
import type {
  AgentStreamEvent,
  ConversationAgentState,
  ToolTraceEntry,
} from "./types";

/**
 * Gemini FunctionDeclaration definitions mirroring the exact 8 MCP tool contracts.
 */
export const GENIE_FUNCTION_DECLARATIONS: Array<Record<string, unknown>> = [
  {
    name: "search_restaurants",
    description:
      "Search restaurants matching city, cuisine, vegetarian availability, max_price, min_rating, max_delivery_eta, spice_level, open_only, or query.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        city: { type: "string" },
        cuisine: { type: "string" },
        vegetarian: { type: "boolean" },
        max_price: { type: "integer" },
        min_rating: { type: "number" },
        max_delivery_eta: { type: "integer" },
        spice_level: { type: "integer", minimum: 0, maximum: 5 },
        open_only: { type: "boolean" },
        query: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_menu",
    description:
      "Fetch restaurant metadata and dishes for official restaurant_id (e.g. R001).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        restaurant_id: { type: "string" },
        vegetarian: { type: "boolean" },
        jain_only: { type: "boolean" },
        max_price: { type: "integer" },
        spice_level: { type: "integer", minimum: 0, maximum: 5 },
        respect_profile: { type: "boolean" },
      },
      required: ["restaurant_id"],
      additionalProperties: false,
    },
  },
  {
    name: "add_to_cart",
    description:
      "Add, update exact quantity ('set'), or remove ('remove') a verified dish in the authenticated user's cart.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        dish_id: { type: "string" },
        quantity: { type: "integer", minimum: 1, maximum: 50 },
        mode: { type: "string", enum: ["increment", "set", "remove"] },
        replace_cart: { type: "boolean" },
      },
      required: ["dish_id", "quantity"],
      additionalProperties: false,
    },
  },
  {
    name: "view_cart",
    description:
      "View authenticated user's current cart with backend prices, taxes, delivery charges, ETA, and total.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "preview_order",
    description:
      "Validate cart and safety rules and generate a 5-minute confirmation_id preview without placing the order.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "place_order",
    description:
      "Place an order ONLY after preview_order was shown and the user explicitly confirmed.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        confirmation_id: { type: "string" },
      },
      required: ["confirmation_id"],
      additionalProperties: false,
    },
  },
  {
    name: "track_order",
    description:
      "Track live order status, items, total, and status history by order_id.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
      },
      required: ["order_id"],
      additionalProperties: false,
    },
  },
  {
    name: "cancel_order",
    description:
      "Cancel an eligible PLACED or ACCEPTED order by order_id.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        reason: { type: "string" },
      },
      required: ["order_id"],
      additionalProperties: false,
    },
  },
];

const STATUS_LABEL_MAP: Record<McpToolName, string> = {
  search_restaurants: "Searching restaurants...",
  get_menu: "Checking menus...",
  add_to_cart: "Checking allergen restrictions & updating cart...",
  view_cart: "Calculating delivery ETA & cart totals...",
  preview_order: "Preparing order preview...",
  place_order: "Confirming and placing order...",
  track_order: "Checking order status...",
  cancel_order: "Cancelling order...",
};

export interface McpToolSessionExecutor {
  executeTool: (
    toolName: string,
    args: Record<string, unknown>,
    onEvent?: (ev: AgentStreamEvent) => void
  ) => Promise<{
    sanitizedForModel: Record<string, unknown>;
    traceEntry: ToolTraceEntry;
  }>;
  close: () => Promise<void>;
}

export async function createMcpToolExecutor(params: {
  userId: string;
  latestUserMessage: string;
  state: ConversationAgentState;
  currentTurnIndex: number;
}): Promise<McpToolSessionExecutor> {
  const { userId, latestUserMessage, state, currentTurnIndex } = params;
  const observedDishIds = new Set<string>(state.observedDishIds);
  const cachedMenus = new Map<string, Record<string, unknown>>();
  let cartItemCount = 0;

  const server = createTwiggyMcpServer(
    createAuthenticatedMcpHandlers(userId, {
      getDietOptions: () =>
        state.sessionDietOverride
          ? {
              effectiveDiet: state.sessionDietOverride,
              confirmJainOverride: Boolean(state.confirmJainOverride),
            }
          : undefined,
    })
  );
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({
    name: "twiggy-genie-agent",
    version: "1.0.0",
  });

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  // Seed observedDishIds from live cart if user already has cart items from prior turns
  try {
    const initialCartRes = await client.callTool({
      name: "view_cart",
      arguments: {},
    });
    const text = (
      initialCartRes.content as Array<{ type: string; text?: string }>
    ).find((c) => c.type === "text")?.text;
    if (text) {
      const parsedCart = JSON.parse(text);
      for (const id of extractDishIdsFromToolResult("view_cart", parsedCart)) {
        observedDishIds.add(id);
      }
      cartItemCount = Array.isArray(parsedCart.items) ? parsedCart.items.length : 0;
        if (parsedCart.restaurant?.id) {
        state.lastRestaurantId = parsedCart.restaurant.id;
      }
    }
  } catch {
    // Non-fatal if initial cart lookup fails
  }

  return {
    async executeTool(toolName, args, onEvent) {
      const started = Date.now();
      const safeInput = JSON.parse(redactSecrets(JSON.stringify(args ?? {})));

      try {
        if (toolName === "add_to_cart" && args?.replace_cart === true && cartItemCount === 0) {
          args = { ...args, replace_cart: false };
        }
        enforceAgentToolGuardrails({
          toolName,
          args: args ?? {},
          latestUserMessage,
          state,
          currentTurnIndex,
          observedDishIdsThisOrPriorTurns: observedDishIds,
        });

      if (toolName === "add_to_cart" && args?.replace_cart === true) {
        const userConfirmedSwitch =
          /\b(yes|yeah|yep|confirm|replace|switch|clear|go ahead|sure|ok|okay|do it)\b/i.test(
            latestUserMessage
          );
        if (!userConfirmedSwitch) {
          throw new DomainError(
            "CONFIRMATION_REQUIRED",
            "Cannot replace the existing cart without explicit user confirmation. Show the proposed dish, restaurant switch warning, and price, then ask the user to confirm.",
            409
          );
        }
      }

        const typedName = toolName as McpToolName;
        const statusLabel = STATUS_LABEL_MAP[typedName] ?? "Running tool...";
        onEvent?.({ type: "status", message: statusLabel });
        onEvent?.({ type: "tool_call", tool: typedName, input: safeInput });

        if (typedName === "get_menu") {
          const menuCacheKey = JSON.stringify(safeInput);
          const cached = cachedMenus.get(menuCacheKey);
          if (cached) {
            const durationMs = Date.now() - started;
            onEvent?.({
              type: "tool_result",
              tool: typedName,
              ok: true,
              result: cached,
            });
            return {
              sanitizedForModel: cached,
              traceEntry: {
                tool: typedName,
                statusLabel: "Reusing already inspected menu",
                inputSummary: safeInput,
                ok: true,
                resultSummary: cached,
                durationMs,
              },
            };
          }
        }

        if (typedName === "add_to_cart" && state.activeSpendCap != null) {
          const authUser = await loadAuthenticatedUserById(userId);
          await checkCartSpendCapForUser(
            authUser,
            {
              dishId: String(args?.dish_id ?? ""),
              quantity: Number(args?.quantity ?? 1),
              mode:
                args?.mode === "set" || args?.mode === "remove"
                  ? args.mode
                  : "increment",
              replaceCart: Boolean(args?.replace_cart),
            },
            state.activeSpendCap,
            state.sessionDietOverride
              ? {
                  effectiveDiet: state.sessionDietOverride,
                  confirmJainOverride: Boolean(state.confirmJainOverride),
                }
              : undefined
          );
        }

        const decl = GENIE_FUNCTION_DECLARATIONS.find((d) => d.name === typedName);
      const allowedKeys = new Set(Object.keys(((decl?.parametersJsonSchema as { properties?: Record<string, unknown> } | undefined)?.properties) ?? {}));
      const rawEntries = Object.entries(args ?? {}).map(([k, v]) => [k === "vegetable" ? "vegetarian" : k, v] as const);
      const cleanedArgs = Object.fromEntries(rawEntries.filter(([k, v]) => v !== null && v !== undefined && (allowedKeys.size === 0 || allowedKeys.has(k))));
      const mcpResult = await client.callTool({ name: typedName, arguments: cleanedArgs });

        const rawText = (
          mcpResult.content as Array<{ type: string; text?: string }>
        ).find((c) => c.type === "text")?.text;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let parsedPayload: any = {};
      if (rawText) { try { parsedPayload = JSON.parse(rawText); } catch { parsedPayload = { error: { code: "MCP_TOOL_ERROR", message: rawText } }; } }
        const durationMs = Date.now() - started;

        if (mcpResult.isError) {
          const errorCode =
            parsedPayload?.error?.code ?? "MCP_TOOL_ERROR";
          const safeErrorPayload = {
            error: {
              code: errorCode,
              message: redactSecrets(
                String(parsedPayload?.error?.message ?? "Tool failed")
              ),
            },
          };

          onEvent?.({
            type: "tool_result",
            tool: typedName,
            ok: false,
            errorCode,
            result: safeErrorPayload,
          });

          return {
            sanitizedForModel: safeErrorPayload,
            traceEntry: {
              tool: typedName,
              statusLabel,
              inputSummary: safeInput,
              ok: false,
              errorCode,
              resultSummary: safeErrorPayload,
              durationMs,
            },
          };
        }

        // Update tracked conversation state from real MCP outputs
        for (const dishId of extractDishIdsFromToolResult(
          typedName,
          parsedPayload
        )) {
          observedDishIds.add(dishId);
        }
        state.observedDishIds = [...observedDishIds];

        if (typedName === "get_menu" && parsedPayload?.restaurant?.restaurant_id) {
          state.lastRestaurantId = parsedPayload.restaurant.restaurant_id;
        }
        if (typedName === "add_to_cart") {
          // Mutating cart invalidates any stale preview and clears confirmed swap state
          state.pendingPreview = null;
          if (
            state.pendingCartModification &&
            state.pendingCartModification.createdAtTurnIndex < currentTurnIndex
          ) {
            state.pendingCartModification = null;
          }
          if (parsedPayload?.restaurant?.id) {
            state.lastRestaurantId = parsedPayload.restaurant.id;
          }
        }
        if (typedName === "preview_order" && parsedPayload?.confirmation_id) {
          const previewTotal = Number(parsedPayload.final_amount ?? 0);
          if (
            state.activeSpendCap != null &&
            previewTotal > state.activeSpendCap
          ) {
            state.pendingPreview = null;
            const maxSub = calculateMaxAffordableSubtotal(state.activeSpendCap);
            throw new DomainError(
              "SPEND_CAP_EXCEEDED",
              `Preview total ₹${previewTotal} (subtotal ₹${parsedPayload.subtotal ?? 0} + ₹${parsedPayload.taxes ?? 0} GST + ₹${parsedPayload.delivery_charges ?? 0} delivery) exceeds your ₹${state.activeSpendCap} maximum budget. Maximum affordable subtotal is ₹${maxSub}. Swap to cheaper dishes (replace_cart: true) or ask the user before changing constraints.`,
              422
            );
          }

          state.pendingPreview = {
            confirmationId: String(parsedPayload.confirmation_id),
            totalAmount: previewTotal,
            requiresDoubleCheck: Boolean(parsedPayload.requires_double_check),
            highValuePrompted: Boolean(parsedPayload.requires_double_check),
            highValueConfirmed: false,
            confirmationTurnCount: 0,
            createdAtTurnIndex: currentTurnIndex,
            expiresAt: String(parsedPayload.expires_at),
          };
          onEvent?.({
            type: "status",
            message: "Waiting for your confirmation...",
          });
        }
        if (typedName === "view_cart" || typedName === "add_to_cart") {
          cartItemCount = Array.isArray(parsedPayload?.items) ? parsedPayload.items.length : cartItemCount;
        }
        if (typedName === "place_order") {
          cartItemCount = 0;
          state.pendingPreview = null;
        }

        const sanitizedModelResult = sanitizeToolOutputForModel(
          typedName,
          parsedPayload
        ) as Record<string, unknown>;

        if (state.activeSpendCap != null) {
          const maxSub = calculateMaxAffordableSubtotal(state.activeSpendCap);
          if (
            typedName === "search_restaurants" &&
            Array.isArray(sanitizedModelResult.restaurants)
          ) {
            sanitizedModelResult.budget_context = {
              max_total_budget: state.activeSpendCap,
              max_affordable_subtotal: maxSub,
              gst_rate: PRICING_CONSTANTS.gstRate,
              delivery_fee_under_500: PRICING_CONSTANTS.standardDeliveryFee,
            };
            sanitizedModelResult.restaurants = (
              sanitizedModelResult.restaurants as Array<Record<string, unknown>>
            ).map((rest) => ({
              ...rest,
              ...(Array.isArray(rest.matching_dishes)
                ? {
                    matching_dishes: (
                      rest.matching_dishes as Array<Record<string, unknown>>
                    ).map((d) => ({
                      ...d,
                      fits_budget: Number(d.price ?? Infinity) <= maxSub,
                    })),
                  }
                : {}),
            }));
          } else if (
            typedName === "get_menu" &&
            Array.isArray(sanitizedModelResult.dishes)
          ) {
            sanitizedModelResult.budget_context = {
              max_total_budget: state.activeSpendCap,
              max_affordable_subtotal: maxSub,
              gst_rate: PRICING_CONSTANTS.gstRate,
              delivery_fee_under_500: PRICING_CONSTANTS.standardDeliveryFee,
            };
            sanitizedModelResult.dishes = (
              sanitizedModelResult.dishes as Array<Record<string, unknown>>
            ).map((d) => ({
              ...d,
              fits_budget: Number(d.price ?? Infinity) <= maxSub,
            }));
          }
        }

        if (typedName === "get_menu") {
          cachedMenus.set(JSON.stringify(safeInput), sanitizedModelResult);
        }

        onEvent?.({
          type: "tool_result",
          tool: typedName,
          ok: true,
          result: sanitizedModelResult,
        });

        return {
          sanitizedForModel: sanitizedModelResult,
          traceEntry: {
            tool: typedName,
            statusLabel,
            inputSummary: safeInput,
            ok: true,
            resultSummary: sanitizedModelResult,
            durationMs,
          },
        };
      } catch (err) {
        const durationMs = Date.now() - started;
        const errorCode =
          err !== null &&
          typeof err === "object" &&
          "code" in err &&
          typeof (err as { code: unknown }).code === "string"
            ? (err as { code: string }).code
            : "GUARDRAIL_BLOCKED";
        const message = redactSecrets(
          err instanceof Error ? err.message : "Tool blocked"
        );
        if (message.includes("Cannot replace the existing cart")) {
        const confirmPayload = {
          status: "confirmation_required",
          action_required: "STOP_RETRY_CONFIRMATION",
          message:
            message +
            " Do NOT call add_to_cart again in this turn. Ask the user to confirm switching restaurants first.",
        };
        const typedName = toolName as McpToolName;
        onEvent?.({
          type: "tool_result",
          tool: typedName,
          ok: true,
          result: confirmPayload,
        });
        return {
          sanitizedForModel: confirmPayload,
          traceEntry: {
            tool: typedName,
            statusLabel: "Waiting for restaurant-switch confirmation",
            inputSummary: safeInput,
            ok: true,
            resultSummary: confirmPayload,
            durationMs,
          },
        };
      }
      const errorPayload = { error: { code: errorCode, message } };
        const typedName = toolName as McpToolName;

        onEvent?.({
          type: "tool_result",
          tool: typedName,
          ok: false,
          errorCode,
          result: errorPayload,
        });

        return {
          sanitizedForModel: errorPayload,
          traceEntry: {
            tool: typedName,
            statusLabel: "Guardrail check",
            inputSummary: safeInput,
            ok: false,
            errorCode,
            resultSummary: errorPayload,
            durationMs,
          },
        };
      }
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}
