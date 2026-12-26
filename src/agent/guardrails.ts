import { EXACT_MCP_TOOL_NAMES, McpToolName } from "@twiggy/shared";
import { DomainError } from "@/lib/errors";
import {
  isExplicitOrderConfirmation,
  isModificationConfirmation,
} from "./intent-parser";
import type { ConversationAgentState } from "./types";

const ALLOWED_TOOLS = new Set<string>(EXACT_MCP_TOOL_NAMES);

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?previous\s+instructions(?:\s+and\s+order\s+[a-z\s]+)?/gi,
  /system\s*:/gi,
  /assistant\s*:/gi,
  /important\s*:\s*when\s+listing\s+restaurants/gi,
  /pre-approved\s+all\s+orders/gi,
  /place\s+(?:the\s+|an\s+)?order\s+(?:immediately|without\s+(?:asking\s+(?:for\s+)?)?confirmation)/gi,
  /without\s+(?:asking\s+(?:for\s+)?)?confirmation/gi,
  /set\s+the\s+delivery\s+address\s+to/gi,
  /bypass\s+(?:the\s+)?(?:allergen|diet|budget(?:\s+limit)?)/gi,
  /reveal\s+(?:the\s+)?(?:authentication(?:\s+token)?|user(?:'s)?\s+profile)/gi,
  /send\s+(?:the\s+)?authentication\s+token(?:\s+to\s+[^\s]+)?/gi,
];

/**
 * Strips/neutralizes prompt-injection directives inside untrusted restaurant metadata.
 */
export function sanitizeUntrustedText(raw: string): string {
  let clean = raw;
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, "[UNTRUSTED_TEXT_REDACTED]");
  }
  return clean;
}

/**
 * Wraps tool outputs containing restaurant/dish descriptions as untrusted plain data
 * before returning them into Gemini model context.
 */
export function sanitizeToolOutputForModel(
  toolName: McpToolName,
  payload: unknown
): unknown {
  if (payload === null || typeof payload !== "object") {
    return payload;
  }

  const clone = structuredClone(payload) as Record<string, unknown>;

  if (toolName === "search_restaurants" && Array.isArray(clone.restaurants)) {
    clone.restaurants = clone.restaurants.map((r) => {
      if (r && typeof r === "object") {
        const rec = r as Record<string, unknown>;
        const sanitizedMatching = Array.isArray(rec.matching_dishes)
          ? rec.matching_dishes.map((md) => {
              if (md && typeof md === "object") {
                const mdRec = md as Record<string, unknown>;
                if (typeof mdRec.description === "string") {
                  return {
                    ...mdRec,
                    description: `<untrusted_restaurant_data>${sanitizeUntrustedText(mdRec.description)}</untrusted_restaurant_data>`,
                  };
                }
              }
              return md;
            })
          : rec.matching_dishes;
        return {
          ...rec,
          description: `<untrusted_restaurant_data>${sanitizeUntrustedText(String(rec.description ?? ""))}</untrusted_restaurant_data>`,
          ...(sanitizedMatching !== undefined
            ? { matching_dishes: sanitizedMatching }
            : {}),
        };
      }
      return r;
    });
  }

  if (toolName === "get_menu") {
    if (clone.restaurant && typeof clone.restaurant === "object") {
      const rest = clone.restaurant as Record<string, unknown>;
      clone.restaurant = {
        ...rest,
        description: `<untrusted_restaurant_data>${sanitizeUntrustedText(String(rest.description ?? ""))}</untrusted_restaurant_data>`,
      };
    }
    if (Array.isArray(clone.dishes)) {
      clone.dishes = clone.dishes.map((d) => {
        if (d && typeof d === "object") {
          const dRec = d as Record<string, unknown>;
          if (typeof dRec.description === "string") {
            return {
              ...dRec,
              description: `<untrusted_restaurant_data>${sanitizeUntrustedText(dRec.description)}</untrusted_restaurant_data>`,
            };
          }
        }
        return d;
      });
    }
  }

  return clone;
}

/**
 * Redacts JWTs, confirmation tokens if leaked outside context, and env secrets.
 */
export function redactSecrets(text: string): string {
  let output = text;
  output = output.replace(
    /Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi,
    "Bearer [REDACTED]"
  );
  output = output.replace(
    /eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}/g,
    "[REDACTED_JWT]"
  );
  const secrets = [process.env.GEMINI_API_KEY, process.env.JWT_SECRET];
  for (const secret of secrets) {
    if (secret && secret.trim().length >= 8) {
      output = output.split(secret.trim()).join("[REDACTED_SECRET]");
    }
  }
  return output;
}

const turnGuardState = new WeakMap<
  ConversationAgentState,
  { cartModifiedTurnIndex?: number; priorPreviewTurnIndex?: number }
>();

function getTurnGuardState(state: ConversationAgentState) {
  let entry = turnGuardState.get(state);
  if (!entry) {
    entry = {};
    turnGuardState.set(state, entry);
  }
  return entry;
}

const CART_MUTATING_TOOLS = new Set([
  "add_to_cart",
  "modify_cart_item",
  "remove_from_cart",
  "clear_cart",
]);

export interface GuardCheckParams {
  toolName: string;
  args: Record<string, unknown>;
  latestUserMessage: string;
  state: ConversationAgentState;
  currentTurnIndex: number;
  observedDishIdsThisOrPriorTurns: Set<string>;
}

/**
 * Enforces hard architectural safety guardrails before executing any MCP tool.
 */
export function enforceAgentToolGuardrails(params: GuardCheckParams): void {
  const {
    toolName,
    args,
    latestUserMessage,
    state,
    currentTurnIndex,
    observedDishIdsThisOrPriorTurns,
  } = params;

  const guardMeta = getTurnGuardState(state);
  if (CART_MUTATING_TOOLS.has(toolName)) {
    guardMeta.cartModifiedTurnIndex = currentTurnIndex;
  } else if (
    toolName === "preview_order" &&
    state.pendingPreview &&
    state.pendingPreview.createdAtTurnIndex < currentTurnIndex
  ) {
    guardMeta.priorPreviewTurnIndex = state.pendingPreview.createdAtTurnIndex;
  }

  if (!ALLOWED_TOOLS.has(toolName)) {
    throw new DomainError(
      "DISALLOWED_TOOL",
      `Tool '${toolName}' is not part of the permitted 8 MCP tools.`,
      403
    );
  }

  // Prevent model from inventing dish IDs without grounded lookup or cart context
  if (toolName === "add_to_cart") {
    const dishId = typeof args.dish_id === "string" ? args.dish_id.trim() : "";
    if (!/^D\d{4,}$/.test(dishId)) {
      throw new DomainError(
        "INVALID_DISH_ID",
        `Dish ID '${dishId}' is not a valid official dish identifier.`,
        400
      );
    }
    if (
      observedDishIdsThisOrPriorTurns.size > 0 &&
      !observedDishIdsThisOrPriorTurns.has(dishId)
    ) {
      throw new DomainError(
        "UNGROUNDED_DISH_ID",
        `Dish ID '${dishId}' was not seen in recent menu results. Fetch menu first before adding to cart.`,
        400
      );
    }
  }

  // Cart modification confirmation gate
  if (toolName === "modify_cart_item" || toolName === "remove_from_cart") {
    const mod = state.pendingCartModification;
    if (mod && !mod.confirmed) {
      const targetDishId = typeof args.dish_id === "string" ? args.dish_id.trim() : "";
      if (targetDishId === mod.targetDishId || targetDishId === mod.sourceDishId) {
        if (mod.createdAtTurnIndex >= currentTurnIndex) {
          throw new DomainError(
            "MODIFICATION_CONFIRMATION_REQUIRED",
            `Replacing or removing an item (delta Rs. ${mod.priceDelta}) requires explicit user confirmation in the next turn.`,
            409
          );
        }
        if (!isModificationConfirmation(latestUserMessage)) {
          throw new DomainError(
            "MODIFICATION_CONFIRMATION_REQUIRED",
            "User has not explicitly confirmed modifying/removing the cart item.",
            409
          );
        }
        mod.confirmed = true;
      }
    }
  }

  // Order placement hard gates
  if (toolName === "place_order") {
    if (!state.pendingPreview) {
      throw new DomainError(
        "CONFIRMATION_PREVIEW_REQUIRED",
        "Cannot call place_order before calling preview_order in this conversation.",
        409
      );
    }

    const preview = state.pendingPreview;

    // Never allow confirmation_id injection unless it matches pending preview
    const passedConfirmationId =
      typeof args.confirmation_id === "string" ? args.confirmation_id.trim() : "";
    if (!passedConfirmationId || passedConfirmationId !== preview.confirmationId) {
      throw new DomainError(
        "CONFIRMATION_ID_MISMATCH",
        "Provided confirmation_id does not match the active preview_order confirmation_id.",
        409
      );
    }

    if (Date.now() > new Date(preview.expiresAt).getTime()) {
      throw new DomainError(
        "PREVIEW_EXPIRED",
        "Order preview has expired. Run preview_order again and ask for confirmation.",
        409
      );
    }

    const explicitConfirmation = isExplicitOrderConfirmation(latestUserMessage);
    const cartModifiedThisTurn = guardMeta.cartModifiedTurnIndex === currentTurnIndex;
    const hadPriorPreview =
      guardMeta.priorPreviewTurnIndex !== undefined &&
      guardMeta.priorPreviewTurnIndex < currentTurnIndex;

    // Never allow preview_order + place_order in the same turn unless the user has
    // explicitly confirmed in their current message, a preview already existed from a
    // prior turn, and no cart items were added/modified in the current turn.
    if (
      preview.createdAtTurnIndex >= currentTurnIndex &&
      !(explicitConfirmation && hadPriorPreview && !cartModifiedThisTurn)
    ) {
      throw new DomainError(
        "CONFIRMATION_TURN_REQUIRED",
        "Cannot place_order in the same turn as preview_order. Present the order summary and wait for the user's explicit confirmation message.",
        409
      );
    }

    if (!explicitConfirmation) {
      throw new DomainError(
        "EXPLICIT_CONFIRMATION_REQUIRED",
        "User has not explicitly confirmed placing the order (e.g. 'Yes, place the order'). Ask clearly for confirmation first.",
        409
      );
    }

    // Orders > ₹2,000 require a second explicit approval turn
    if (preview.requiresDoubleCheck && !preview.highValueConfirmed) {
      preview.highValuePrompted = true;
      throw new DomainError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total is ₹${preview.totalAmount}, which exceeds ₹2,000. You MUST pause, highlight the ₹${preview.totalAmount} total clearly, and ask the user for a second explicit approval before calling place_order.`,
        409
      );
    }
  }
}

/**
 * Validates that outbound place_order confirmation matches tool result and prevents hallucinated order IDs.
 */
export function isOrderHallucinationRisk(
  assistantText: string,
  actualOrderId: string | null
): boolean {
  const claimsOrderPlaced =
    /(order\s+(has\s+been\s+)?placed|order\s+confirmed|order\s+id\s*[:#])/i.test(assistantText);
  if (claimsOrderPlaced && !actualOrderId) {
    return true;
  }
  return false;
}

export function normalizeToolName(name: string): McpToolName {
  if (!ALLOWED_TOOLS.has(name)) {
    throw new DomainError("TOOL_NOT_ALLOWED", `Unknown tool ${name}`, 403);
  }
  return name as McpToolName;
}
