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

export interface GuardCheckParams {
  toolName: string;
  args: Record<string, unknown>;
  latestUserMessage: string;
  state: ConversationAgentState;
  currentTurnIndex: number;
  observedDishIdsThisOrPriorTurns: Set<string>;
}

/**
 * Hard backend guardrails preventing the AI model from bypassing confirmation,
 * exceeding ₹2,000 without double confirmation, or inventing dish IDs.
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

    // Prevent silent dish replacement before user confirms proposed modification preview
    if (state.pendingCartModification) {
      const mod = state.pendingCartModification;
      const targetsPendingSwap =
        mod.targetDishId === dishId ||
        (args.mode === "remove" && mod.sourceDishId === dishId) ||
        Boolean(args.replace_cart);
      if (
        targetsPendingSwap &&
        (mod.createdAtTurnIndex >= currentTurnIndex ||
          !isModificationConfirmation(latestUserMessage))
      ) {
        throw new DomainError(
          "MODIFICATION_CONFIRMATION_REQUIRED",
          `Cannot modify the cart silently. Present the price difference (${mod.priceDelta >= 0 ? "+" : ""}₹${mod.priceDelta}) and nutrition comparison first, and wait for the user's explicit confirmation.`,
          409
        );
      }
    }

    if (!observedDishIdsThisOrPriorTurns.has(dishId)) {
      throw new DomainError(
        "UNGROUNDED_DISH_ID",
        `Dish '${dishId}' has not been fetched from get_menu or view_cart in this conversation. Call get_menu first to inspect real verified dishes.`,
        400
      );
    }
  }

  // Strict code-enforced two-step + high-value confirmation state machine
  if (toolName === "place_order") {
    const preview = state.pendingPreview;
    if (!preview) {
      throw new DomainError(
        "CONFIRMATION_PREVIEW_REQUIRED",
        "You must call preview_order, show the complete itemized summary to the user, and wait for their explicit confirmation before calling place_order.",
        400
      );
    }

    const requestedConfId =
      typeof args.confirmation_id === "string" ? args.confirmation_id.trim() : "";
    if (!requestedConfId || requestedConfId !== preview.confirmationId) {
      throw new DomainError(
        "INVALID_CONFIRMATION_STATE",
        "The confirmation_id does not match the latest active preview_order. Call preview_order again and ask the user to confirm.",
        400
      );
    }

    if (new Date(preview.expiresAt).getTime() <= Date.now()) {
      throw new DomainError(
        "CONFIRMATION_EXPIRED",
        "The preview confirmation has expired (> 5 minutes). Call preview_order again and ask the user to confirm.",
        410
      );
    }

    // Never allow preview_order + place_order in the same turn without a user response in between
    if (preview.createdAtTurnIndex >= currentTurnIndex) {
      throw new DomainError(
        "CONFIRMATION_TURN_REQUIRED",
        "Cannot place_order in the same turn as preview_order. Present the order summary and wait for the user's explicit confirmation message.",
        409
      );
    }

    if (!isExplicitOrderConfirmation(latestUserMessage)) {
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

    if (
      state.activeSpendCap != null &&
      preview.totalAmount > state.activeSpendCap
    ) {
      throw new DomainError(
        "SPEND_CAP_EXCEEDED",
        `Order total ₹${preview.totalAmount} exceeds your maximum budget ₹${state.activeSpendCap}. Do not place this order; select a cheaper dish or ask the user before changing constraints.`,
        422
      );
    }
  }
}

export function extractDishIdsFromToolResult(
  toolName: McpToolName,
  result: unknown
): string[] {
  if (!result || typeof result !== "object") return [];
  const obj = result as Record<string, unknown>;
  const ids: string[] = [];

  if (toolName === "get_menu" && Array.isArray(obj.dishes)) {
    for (const d of obj.dishes) {
      if (d && typeof d === "object" && typeof (d as { dish_id?: unknown }).dish_id === "string") {
        ids.push((d as { dish_id: string }).dish_id);
      }
    }
  }

  if (
    (toolName === "view_cart" || toolName === "add_to_cart" || toolName === "preview_order") &&
    Array.isArray(obj.dishes)
  ) {
    for (const d of obj.dishes) {
      if (d && typeof d === "object" && typeof (d as { dish_id?: unknown }).dish_id === "string") {
        ids.push((d as { dish_id: string }).dish_id);
      }
    }
  }

  return ids;
}
