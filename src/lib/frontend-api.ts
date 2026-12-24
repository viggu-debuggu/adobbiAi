import type { DietPreference, McpToolName } from "@twiggy/shared";
import type {
  AgentStreamEvent,
  PreviewState,
  ToolTraceEntry,
} from "@/agent/types";
import { consumeSseResponse } from "./sse-parser";

export interface UiUser {
  id: string;
  email: string;
  isEvalUser: boolean;
  fullName: string;
  city: string;
  diet: DietPreference;
  allergens: string[];
  budget: number | null;
  budgetLimit: number | null;
  deliveryAddress: string;
}

export interface UiConversationSummary {
  id: string;
  title: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UiMessage {
  id: string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  toolTrace?: ToolTraceEntry[];
  createdAt: string;
}

export interface UiCartItem {
  id: string;
  dishId: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
}

export interface UiCart {
  cartId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    openHours: string;
  } | null;
  items: UiCartItem[];
  subtotal: number;
  taxes: number;
  deliveryFee: number;
  total: number;
  itemCount: number;
  etaMinutes: number | null;
}

export interface UiOrderPreview {
  confirmationId: string;
  expiresAt: string;
  restaurant: { id: string; name: string; city: string };
  items: Array<{
    dishId: string;
    name: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  subtotal: number;
  taxes: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  requiresDoubleCheck: boolean;
  withinBudget: boolean;
  budgetWarning: string | null;
}

export interface UiOrder {
  id: string;
  orderNumber: string;
  status: string;
  restaurant: { id: string; name: string; city: string; cuisine: string };
  total: number;
  etaMinutes: number;
  createdAt: string;
}

export interface ToolActivityItem {
  id: string;
  tool: McpToolName;
  label: string;
  status: "running" | "success" | "error";
  summary?: string;
  errorMessage?: string;
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
  }
}

export function formatToolDisplayName(tool: McpToolName): string {
  switch (tool) {
    case "search_restaurants":
      return "Searching restaurants";
    case "get_menu":
      return "Getting menus";
    case "add_to_cart":
      return "Adding items";
    case "view_cart":
      return "Viewing cart";
    case "preview_order":
      return "Previewing order";
    case "place_order":
      return "Placing order";
    case "track_order":
      return "Tracking order";
    case "cancel_order":
      return "Cancelling order";
  }
}

export function summarizeToolPayload(
  tool: McpToolName,
  payload: unknown
): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const obj = payload as Record<string, unknown>;
  if (obj.error && typeof obj.error === "object") {
    const msg = (obj.error as { message?: string }).message;
    return msg ? String(msg) : undefined;
  }
  if (tool === "search_restaurants" && typeof obj.count === "number") {
    return `${obj.count} restaurant${obj.count === 1 ? "" : "s"} found`;
  }
  if (tool === "get_menu" && Array.isArray(obj.dishes)) {
    const name =
      (obj.restaurant as { name?: string } | undefined)?.name ?? "menu";
    return `${obj.dishes.length} dishes loaded from ${name}`;
  }
  if ((tool === "add_to_cart" || tool === "view_cart") && typeof obj.final_amount === "number") {
    return `${obj.item_count ?? 0} item(s) · ₹${obj.final_amount}`;
  }
  if (tool === "preview_order" && typeof obj.final_amount === "number") {
    return `Preview ready · ₹${obj.final_amount}${obj.eta_minutes ? ` · ~${obj.eta_minutes} min` : ""}`;
  }
  if (tool === "place_order" && typeof obj.order_number === "string") {
    return `Order ${obj.order_number} placed`;
  }
  if (tool === "track_order" && typeof obj.status === "string") {
    return `Status: ${obj.status}`;
  }
  if (tool === "cancel_order" && typeof obj.status === "string") {
    return `Order ${obj.status}`;
  }
  return undefined;
}

async function parseApiJson<T>(res: Response): Promise<T> {
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new ApiClientError(
      "INVALID_RESPONSE",
      `Server returned HTTP ${res.status}`,
      res.status
    );
  }

  if (!res.ok || body.ok === false) {
    const err = body.error as { code?: string; message?: string } | undefined;
    throw new ApiClientError(
      err?.code ?? "API_ERROR",
      err?.message ?? `Request failed (${res.status})`,
      res.status
    );
  }

  return (body.data ?? body) as T;
}

export async function fetchMe(): Promise<UiUser> {
  const res = await fetch("/api/auth/me", { credentials: "include" });
  const data = await parseApiJson<{ user: UiUser }>(res);
  return data.user;
}

export async function signupAccount(payload: {
  email: string;
  password: string;
  fullName: string;
  city: string;
  diet: DietPreference;
  allergens: string[];
  budget?: number;
  deliveryAddress: string;
}): Promise<UiUser> {
  const res = await fetch("/api/auth/signup", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ user: UiUser }>(res);
  return data.user;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<UiUser> {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ user: UiUser }>(res);
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  const res = await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "include",
  });
  await parseApiJson<{ loggedOut: boolean }>(res);
}

export async function updateProfile(payload: {
  fullName?: string;
  city?: string;
  diet?: DietPreference;
  allergens?: string[];
  budget?: number | null;
  deliveryAddress?: string;
}): Promise<UiUser> {
  const res = await fetch("/api/auth/profile", {
    method: "PUT",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ user: UiUser }>(res);
  return data.user;
}

export async function fetchConversations(): Promise<UiConversationSummary[]> {
  const res = await fetch("/api/chat/conversations", {
    credentials: "include",
  });
  const data = await parseApiJson<{ conversations: UiConversationSummary[] }>(
    res
  );
  return data.conversations;
}

export async function createConversation(title?: string): Promise<{
  id: string;
  title: string | null;
}> {
  const res = await fetch("/api/chat/conversations", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(title ? { title } : {}),
  });
  const data = await parseApiJson<{
    conversation: { id: string; title: string | null };
  }>(res);
  return data.conversation;
}

export async function fetchConversationDetail(id: string): Promise<{
  id: string;
  title: string | null;
  messages: UiMessage[];
  pendingPreview: PreviewState | null;
}> {
  const res = await fetch(`/api/chat/conversations/${id}`, {
    credentials: "include",
  });
  const data = await parseApiJson<{
    conversation: {
      id: string;
      title: string | null;
      messages: Array<{
        id: string;
        role: "user" | "assistant" | "tool" | "system";
        content: string;
        toolCallsJson?: {
          toolTrace?: ToolTraceEntry[];
          agentState?: { pendingPreview?: PreviewState | null };
        } | null;
        createdAt: string;
      }>;
    };
  }>(res);

  let latestPreview: PreviewState | null = null;
  const messages: UiMessage[] = data.conversation.messages.map((m) => {
    const toolTrace = m.toolCallsJson?.toolTrace;
    if (m.role === "assistant" && m.toolCallsJson?.agentState) {
      latestPreview = m.toolCallsJson.agentState.pendingPreview ?? null;
    }
    return {
      id: m.id,
      role: m.role,
      content: m.content,
      toolTrace,
      createdAt: m.createdAt,
    };
  });

  return {
    id: data.conversation.id,
    title: data.conversation.title,
    messages,
    pendingPreview: latestPreview,
  };
}

export async function deleteConversation(id: string): Promise<void> {
  const res = await fetch(`/api/chat/conversations/${id}`, {
    method: "DELETE",
    credentials: "include",
  });
  await parseApiJson<{ deleted: boolean }>(res);
}

export async function fetchCart(): Promise<UiCart> {
  const res = await fetch("/api/cart", { credentials: "include" });
  const data = await parseApiJson<{ cart: UiCart }>(res);
  return data.cart;
}

export async function updateCartItemQty(
  itemId: string,
  quantity: number
): Promise<UiCart> {
  const res = await fetch(`/api/cart/items/${itemId}`, {
    method: "PUT",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quantity }),
  });
  const data = await parseApiJson<{ cart: UiCart }>(res);
  return data.cart;
}

export async function removeCartItemById(itemId: string): Promise<UiCart> {
  const res = await fetch(`/api/cart/items/${itemId}`, {
    method: "DELETE",
    credentials: "include",
  });
  const data = await parseApiJson<{ cart: UiCart }>(res);
  return data.cart;
}

export async function clearCartItems(): Promise<UiCart> {
  const res = await fetch("/api/cart", {
    method: "DELETE",
    credentials: "include",
  });
  const data = await parseApiJson<{ cart: UiCart }>(res);
  return data.cart;
}

export async function previewCurrentOrder(): Promise<UiOrderPreview> {
  const res = await fetch("/api/orders/preview", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  const data = await parseApiJson<{ preview: UiOrderPreview }>(res);
  return data.preview;
}

export async function fetchUserOrders(): Promise<UiOrder[]> {
  const res = await fetch("/api/orders", { credentials: "include" });
  const data = await parseApiJson<{ orders: UiOrder[] }>(res);
  return data.orders;
}

export async function streamChatMessage(params: {
  conversationId?: string;
  message: string;
  signal?: AbortSignal;
  onEvent: (event: AgentStreamEvent) => void;
}): Promise<void> {
  const res = await fetch("/api/chat", {
    method: "POST",
    credentials: "include",
    signal: params.signal,
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
    },
    body: JSON.stringify({
      conversationId: params.conversationId,
      message: params.message,
      stream: true,
    }),
  });

  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.includes("text/event-stream")) {
    await parseApiJson(res);
    return;
  }

  await consumeSseResponse(res, params.onEvent);
}
