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
  imageUrl?: string | null;
  nutrition?: UiNutritionInfo;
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
  discountAmount?: number;
  discountPaise?: number;
  total: number;
  totalPaise?: number;
  itemCount: number;
  etaMinutes: number | null;
  nutritionSummary?: UiNutritionAggregateSummary;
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
  discountAmount?: number;
  discountPaise?: number;
  total: number;
  totalPaise?: number;
  etaMinutes: number;
  deliveryAddress: string;
  requiresDoubleCheck: boolean;
  withinBudget: boolean;
  budgetWarning: string | null;
}

export interface UiOrder {
  id: string;
  orderNumber: string;
  status:
    | "PLACED"
    | "CONFIRMED"
    | "ACCEPTED"
    | "PREPARING"
    | "READY_FOR_PICKUP"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "CANCELLED"
    | string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    lat?: number;
    lng?: number;
  };
  deliveryCoordinates?: {
    lat: number;
    lng: number;
    distanceKm: number;
    usedFallback: boolean;
  };
  items?: Array<{
    id: string;
    dishId: string;
    name: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    imageUrl?: string | null;
    nutritionSnapshot?: UiNutritionInfo;
  }>;
  nutritionSummary?: UiNutritionAggregateSummary;
  subtotal?: number;
  taxes?: number;
  deliveryFee?: number;
  total: number;
  etaMinutes: number;
  deliveryAddress?: string;
  cancelledAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  statusHistory?: Array<{
    id: string;
    status: string;
    note: string | null;
    changedBy: string;
    createdAt: string;
  }>;
}

export interface ToolActivityMenuDish {
  id: string;
  name: string;
  price: number;
  vegType?: "veg" | "egg" | "nonveg";
  cuisine?: string;
  imageUrl?: string | null;
}

export interface ToolActivityItem {
  id: string;
  tool: McpToolName;
  label: string;
  status: "running" | "success" | "error";
  summary?: string;
  errorMessage?: string;
  menuDishes?: ToolActivityMenuDish[];
}

export function extractMenuPreviewDishes(
  tool: McpToolName,
  payload: unknown
): ToolActivityMenuDish[] | undefined {
  if (tool !== "get_menu" || !payload || typeof payload !== "object") {
    return undefined;
  }
  const obj = payload as Record<string, unknown>;
  if (!Array.isArray(obj.dishes) || obj.dishes.length === 0) {
    return undefined;
  }
  const restaurantCuisine =
    obj.restaurant && typeof obj.restaurant === "object"
      ? String((obj.restaurant as { cuisine?: unknown }).cuisine ?? "")
      : undefined;

  return obj.dishes
    .slice(0, 4)
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === "object"))
    .map((d): ToolActivityMenuDish => {
      const rawVeg = d.vegType ?? d.veg_type;
      const vegType: ToolActivityMenuDish["vegType"] =
        rawVeg === "veg" || rawVeg === "egg" || rawVeg === "nonveg"
          ? rawVeg
          : undefined;
      return {
        id: String(d.id ?? ""),
        name: String(d.name ?? "Dish"),
        price: Number(d.price ?? 0),
        vegType,
        cuisine: restaurantCuisine || undefined,
        imageUrl: typeof d.imageUrl === "string" ? d.imageUrl : null,
      };
    })
    .filter((d) => d.id.length > 0 && d.name.length > 0);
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
  preferredLanguage: "hi-IN" | "en-IN" | "hinglish";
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
          agentState?: {
            pendingPreview?: PreviewState | null;
            preferredLanguage?: "hi-IN" | "en-IN" | "hinglish";
          };
        } | null;
        createdAt: string;
      }>;
    };
  }>(res);

  let latestPreview: PreviewState | null = null;
  let latestLanguage: "hi-IN" | "en-IN" | "hinglish" = "hi-IN";
  const messages: UiMessage[] = data.conversation.messages.map((m) => {
    const toolTrace = m.toolCallsJson?.toolTrace;
    if (m.role === "assistant" && m.toolCallsJson?.agentState) {
      latestPreview = m.toolCallsJson.agentState.pendingPreview ?? null;
      if (
        m.toolCallsJson.agentState.preferredLanguage === "en-IN" ||
        m.toolCallsJson.agentState.preferredLanguage === "hinglish" ||
        m.toolCallsJson.agentState.preferredLanguage === "hi-IN"
      ) {
        latestLanguage = m.toolCallsJson.agentState.preferredLanguage;
      }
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
    preferredLanguage: latestLanguage,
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

export async function fetchOrderDetail(orderId: string): Promise<UiOrder> {
  const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
    credentials: "include",
  });
  const data = await parseApiJson<{ order: UiOrder }>(res);
  return data.order;
}

export async function cancelOrderById(
  orderId: string,
  reason?: string
): Promise<UiOrder> {
  const res = await fetch(
    `/api/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(reason ? { reason } : {}),
    }
  );
  const data = await parseApiJson<{ order: UiOrder }>(res);
  return data.order;
}

export async function simulateOrderStep(
  orderId: string,
  targetStatus?: string
): Promise<UiOrder> {
  const res = await fetch(
    `/api/orders/${encodeURIComponent(orderId)}/simulate`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(targetStatus ? { targetStatus } : {}),
    }
  );
  const data = await parseApiJson<{ order: UiOrder }>(res);
  return data.order;
}

export async function streamChatMessage(params: {
  conversationId?: string;
  message: string;
  language?: "hi-IN" | "en-IN" | "hinglish";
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
      ...(params.language ? { language: params.language } : {}),
    }),
  });

  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.includes("text/event-stream")) {
    await parseApiJson(res);
    return;
  }

  await consumeSseResponse(res, params.onEvent);
}

export interface UiReorderAlternative {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  cuisine: string;
  price: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  rating: number;
  reason: string;
}

export interface UiReorderDishSuggestion {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  cuisine: string;
  restaurantIsOpen: boolean;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  imageUrl?: string | null;
  lastOrderedAt: string;
  lastOrderId: string;
  lastOrderNumber: string;
  lastPricePaid: number;
  currentPrice: number;
  priceChanged: boolean;
  orderCount: number;
  totalQuantityOrdered: number;
  patternLabel: string | null;
  availableToOrder: boolean;
  unavailableReason: string | null;
  budgetWarning: string | null;
  alternatives: UiReorderAlternative[];
}

export interface UiReorderOverview {
  hasOrderHistory: boolean;
  analyzedOrderCount: number;
  recurringPatternSummary: string | null;
  suggestedPrompt: string | null;
  frequentDishes: UiReorderDishSuggestion[];
  frequentRestaurants: Array<{
    restaurantId: string;
    restaurantName: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    orderCount: number;
    lastOrderedAt: string;
  }>;
}

export interface UiGroupOrderDetail {
  id: string;
  inviteCode?: string;
  invitePath?: string;
  title: string;
  organizerId: string;
  isOrganizer?: boolean;
  myParticipantId?: string | null;
  allowCrossDiet?: boolean;
  status: "OPEN" | "FINALIZED" | "CANCELLED";
  splitMode: "ITEM_BASED" | "EQUAL";
  discountPaise: number;
  finalizedOrderId?: string | null;
  finalizedOrder?: {
    id: string;
    orderNumber: string;
    status: string;
    etaMinutes: number;
    updatedAt: string;
    statusHistory: Array<{
      id: string;
      status: string;
      note: string | null;
      createdAt: string;
    }>;
  } | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  } | null;
  paymentSummary?: {
    totalOrderPaise: number;
    totalPaidPaise: number;
    totalPendingPaise: number;
    failedParticipantCount: number;
    allPaid: boolean;
    demoOnly: boolean;
  };
  split: {
    splitMode: "ITEM_BASED" | "EQUAL";
    paymentCollected: false;
    allocationExplanation: string;
    activeParticipantCount?: number;
    totalParticipantCount?: number;
    subtotalPaise: number;
    taxesPaise: number;
    deliveryFeePaise: number;
    discountPaise: number;
    finalTotalPaise: number;
    reconciledSumPaise: number;
    reconcilesExact: boolean;
    validationMessage?: string | null;
    participants: Array<{
      participantId: string;
      userId?: string | null;
      name: string;
      isOrganizer: boolean;
      isParticipating?: boolean;
      isActive?: boolean;
      dietPreference?: "veg" | "jain" | "eggetarian" | "nonveg";
      allergens?: string[];
      paymentStatus?: "PENDING" | "PAID" | "FAILED";
      paidPaise?: number;
      pendingPaise?: number;
      latestPayment?: {
        id: string;
        status: "PENDING" | "PAID" | "FAILED";
        amountPaise: number;
        provider: string;
        transactionRef: string;
        isDemo: boolean;
        note: string | null;
        createdAt: string;
      } | null;
      items: Array<{
        itemId?: string;
        dishId: string;
        dishName: string;
        restaurantId?: string;
        restaurantName?: string;
        vegType?: "veg" | "egg" | "nonveg";
        jainFriendly?: boolean;
        allergens?: string[];
        imageUrl?: string | null;
        nutrition?: UiNutritionInfo | null;
        unitPriceInr: number;
        unitPricePaise?: number;
        quantity: number;
        lineSubtotalPaise: number;
      }>;
      itemSubtotalPaise: number;
      chargedSubtotalPaise: number;
      taxSharePaise: number;
      deliverySharePaise: number;
      discountSharePaise: number;
      payablePaise: number;
      payableInrFormatted: string;
    }>;
  };
}

export interface UiNutritionInfo {
  available: boolean;
  isVerified: boolean;
  isEstimated?: boolean;
  verificationStatus?: "VERIFIED" | "ESTIMATED" | "UNAVAILABLE";
  label: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  saturatedFatG?: number | null;
  fiberG: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
  servingSize: string | null;
  servingSizeGrams?: number | null;
  servingUnit?: string;
  measurementUnit?: string;
  ingredients: string[];
  source: string | null;
  dataSource?: string | null;
  sourceReference?: string | null;
  estimationMethod?: string | null;
  updatedAt?: string | null;
  lastUpdatedAt?: string | null;
}

export interface UiNutritionAggregateSummary {
  completeness: "COMPLETE" | "PARTIAL" | "UNAVAILABLE";
  isComplete: boolean;
  hasEstimatedValues: boolean;
  statusLabel: string;
  coveredDishCount: number;
  totalDishCount: number;
  coveredItemCount: number;
  totalItemCount: number;
  missingDishes: string[];
  totals: {
    calories: number | null;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
    saturatedFatG: number | null;
    fiberG: number | null;
    sugarG: number | null;
    sodiumMg: number | null;
  };
  disclaimer: string;
}

export interface UiNutritionDish {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  cuisine: string;
  price: number;
  prepMinutes: number;
  spiceLevel: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
  imageUrl?: string | null;
  nutrition: UiNutritionInfo;
}

export interface UiTasteProfile {
  userId: string;
  hasLearnedData: boolean;
  analyzedOrdersSinceReset: number;
  tasteResetAt: string | null;
  preferredCuisines: Array<{ cuisine: string; orderCount: number; score: number }>;
  preferredSpiceLevel: number | null;
  favoriteCategories: string[];
  frequentRestaurants: Array<{
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    visitCount: number;
  }>;
  likedDishes: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    spiceLevel: number;
    imageUrl?: string | null;
    sentiment: "LIKE" | "DISLIKE" | null;
    isFavorite: boolean;
    available: boolean;
  }>;
  dislikedDishes: Array<{
    dishId: string;
    dishName: string;
    restaurantName: string;
  }>;
  favoriteDishes: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    available: boolean;
  }>;
  personalizedSummary: string;
  recommendations: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    spiceLevel: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    imageUrl?: string | null;
    matchReason: string;
  }>;
}

export interface UiDishComparison {
  comparedCount: number;
  budgetCapApplied: number | null;
  servingSizeNote?: string | null;
  dishes: Array<{
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    restaurantCity: string;
    restaurantIsOpen: boolean;
    cuisine: string;
    price: number;
    estimatedOrderTotal: number;
    prepMinutes: number;
    spiceLevel: number;
    rating: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    allergens: string[];
    allergensVerified: boolean;
    imageUrl?: string | null;
    dietCompatible: boolean;
    allergenSafe: boolean;
    withinBudget: boolean;
    eligibleForCart: boolean;
    safetyReasons: string[];
    nutrition: UiNutritionInfo;
  }>;
  missingQueries: string[];
  recommendedDishId: string | null;
  summary: string;
}

export async function fetchReorderOverview(): Promise<UiReorderOverview> {
  const res = await fetch("/api/reorder", { credentials: "include" });
  const data = await parseApiJson<{ reorder: UiReorderOverview }>(res);
  return data.reorder;
}

export async function runSmartReorder(payload: {
  orderId?: string;
  dishId?: string;
  quantity?: number;
  replaceCart?: boolean;
}): Promise<{
  status: "ADDED_TO_CART" | "UNAVAILABLE_WITH_ALTERNATIVES";
  cart: UiCart | null;
  message: string;
  rejectedItems: Array<{
    dishId: string;
    dishName: string;
    reason: string;
    alternatives: UiReorderAlternative[];
  }>;
}> {
  const res = await fetch("/api/reorder", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    result: {
      status: "ADDED_TO_CART" | "UNAVAILABLE_WITH_ALTERNATIVES";
      cart: UiCart | null;
      message: string;
      rejectedItems: Array<{
        dishId: string;
        dishName: string;
        reason: string;
        alternatives: UiReorderAlternative[];
      }>;
    };
  }>(res);
  return data.result;
}

export async function fetchGroupOrders(): Promise<UiGroupOrderDetail[]> {
  const res = await fetch("/api/groups", { credentials: "include" });
  const data = await parseApiJson<{ groups: UiGroupOrderDetail[] }>(res);
  return data.groups;
}

export async function createGroupOrderApi(payload: {
  title: string;
  restaurantId?: string;
  splitMode?: "ITEM_BASED" | "EQUAL";
  organizerDietPreference?: "veg" | "jain" | "eggetarian" | "nonveg";
}): Promise<UiGroupOrderDetail> {
  const res = await fetch("/api/groups", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function fetchGroupOrderByIdApi(
  groupId: string
): Promise<UiGroupOrderDetail> {
  const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}`, {
    credentials: "include",
  });
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function joinGroupOrderApi(payload: {
  inviteCode?: string;
  groupId?: string;
  dietPreference?: "veg" | "jain" | "eggetarian" | "nonveg";
  name?: string;
}): Promise<UiGroupOrderDetail> {
  const res = await fetch("/api/groups/join", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function addGroupParticipantApi(
  groupId: string,
  payload: {
    name: string;
    email?: string;
    dietPreference?: "veg" | "jain" | "eggetarian" | "nonveg";
  }
): Promise<UiGroupOrderDetail> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/participants`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function updateGroupParticipantApi(
  groupId: string,
  participantId: string,
  payload: {
    isParticipating?: boolean;
    dietPreference?: "veg" | "jain" | "eggetarian" | "nonveg";
  }
): Promise<UiGroupOrderDetail> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/participants/${encodeURIComponent(participantId)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function simulateGroupDemoPaymentApi(
  groupId: string,
  payload: {
    participantId: string;
    outcome: "PAID" | "FAILED";
    note?: string;
  }
): Promise<{
  group: UiGroupOrderDetail;
  payment: {
    provider: string;
    isDemo: boolean;
    status: "PAID" | "FAILED";
    transactionRef: string;
    amountPaise: number;
    note: string;
  };
}> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/payments`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  return parseApiJson(res);
}

export async function addGroupItemApi(
  groupId: string,
  payload: { participantId?: string; dishId: string; quantity: number }
): Promise<UiGroupOrderDetail> {
  const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/items`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function updateGroupSplitApi(
  groupId: string,
  payload: {
    splitMode: "ITEM_BASED" | "EQUAL";
    discountPaise?: number;
    includeOrganizer?: boolean;
  }
): Promise<UiGroupOrderDetail> {
  const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function removeGroupParticipantApi(
  groupId: string,
  participantId: string
): Promise<UiGroupOrderDetail> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/participants/${encodeURIComponent(participantId)}`,
    {
      method: "DELETE",
      credentials: "include",
    }
  );
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function updateGroupItemQtyApi(
  groupId: string,
  itemId: string,
  quantity: number
): Promise<UiGroupOrderDetail> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quantity }),
    }
  );
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function removeGroupItemApi(
  groupId: string,
  itemId: string
): Promise<UiGroupOrderDetail> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: "DELETE",
      credentials: "include",
    }
  );
  const data = await parseApiJson<{ group: UiGroupOrderDetail }>(res);
  return data.group;
}

export async function finalizeGroupOrderApi(groupId: string): Promise<{
  group: UiGroupOrderDetail;
  cart: UiCart | null;
  pendingPaymentWarning?: string | null;
  message: string;
}> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/finalize`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: "{}",
    }
  );
  return parseApiJson(res);
}

export interface UiDailyMetricProgress {
  consumed: number | null;
  goal: number | null;
  remaining: number | null;
  exceededBy: number | null;
  progressPct: number | null;
}

export interface UiDailyNutritionGoals {
  dailyCalorieGoal: number | null;
  dailyProteinGoal: number | null;
  dailyCarbsGoal: number | null;
  dailyFatGoal: number | null;
  dailyFiberGoal: number | null;
  dailySodiumGoal: number | null;
  timezone: string;
}

export interface UiDailyIntakeEntry {
  id: string;
  sourceType: "TWIGGY_ORDER" | "MANUAL";
  title: string;
  subtitle: string;
  mealType: string | null;
  timestamp: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
}

export interface UiDailyTracker {
  localDate: string;
  timeZone: string;
  completedOrderCount: number;
  manualMealCount: number;
  consumed: {
    calories: number | null;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
    saturatedFatG: number | null;
    fiberG: number | null;
    sugarG: number | null;
    sodiumMg: number | null;
  };
  goals: UiDailyNutritionGoals;
  progress: {
    calories: UiDailyMetricProgress;
    proteinG: UiDailyMetricProgress;
    carbsG: UiDailyMetricProgress;
    fatG: UiDailyMetricProgress;
    fiberG: UiDailyMetricProgress;
    sodiumMg: UiDailyMetricProgress;
  };
  entries: UiDailyIntakeEntry[];
}

export interface UiCartModificationPreview {
  requiresConfirmation: true;
  actionType: "replace_item" | "remove_item" | "switch_diet_order";
  sourceItem: {
    cartItemId: string;
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    imageUrl: string;
  } | null;
  targetDish: {
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    restaurantCity: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    imageUrl: string;
    nutrition: UiNutritionInfo;
  } | null;
  restaurantChanged: boolean;
  requiresRestaurantSwitchConfirmation: boolean;
  pricing: {
    previousTotal: number;
    newTotal: number;
    priceDelta: number;
  };
  nutritionDelta: {
    caloriesDelta: number | null;
    proteinDelta: number | null;
    carbsDelta: number | null;
    fatDelta: number | null;
  };
  summaryMessage: string;
}

export async function fetchNutritionDishes(params: {
  verifiedOnly?: boolean;
  minCalories?: number;
  maxCalories?: number;
  minProteinG?: number;
  maxCarbsG?: number;
  maxFatG?: number;
  minFiberG?: number;
  maxSodiumMg?: number;
  maxPrice?: number;
  dietFilter?: DietPreference | "all";
  allowOrderDietSwitch?: boolean;
  mealType?: "breakfast" | "lunch" | "dinner" | "snacks";
  restaurantQuery?: string;
  query?: string;
} = {}): Promise<{
  effectiveDiet?: DietPreference;
  verifiedDishesInCatalog: number;
  estimatedDishesInCatalog?: number;
  disclaimer: string;
  dishes: Array<UiNutritionDish & { mealTypes?: string[] }>;
}> {
  const qs = new URLSearchParams();
  if (params.verifiedOnly) qs.set("verified_only", "true");
  if (params.minCalories != null) qs.set("min_calories", String(params.minCalories));
  if (params.maxCalories != null) qs.set("max_calories", String(params.maxCalories));
  if (params.minProteinG != null) qs.set("min_protein", String(params.minProteinG));
  if (params.maxCarbsG != null) qs.set("max_carbs", String(params.maxCarbsG));
  if (params.maxFatG != null) qs.set("max_fat", String(params.maxFatG));
  if (params.minFiberG != null) qs.set("min_fiber", String(params.minFiberG));
  if (params.maxSodiumMg != null) qs.set("max_sodium", String(params.maxSodiumMg));
  if (params.maxPrice != null) qs.set("max_price", String(params.maxPrice));
  if (params.dietFilter) qs.set("diet", params.dietFilter);
  if (params.allowOrderDietSwitch) qs.set("allow_diet_switch", "true");
  if (params.mealType) qs.set("meal_type", params.mealType);
  if (params.restaurantQuery) qs.set("restaurant", params.restaurantQuery);
  if (params.query) qs.set("q", params.query);
  const res = await fetch(`/api/nutrition?${qs.toString()}`, {
    credentials: "include",
  });
  const data = await parseApiJson<{
    nutrition: {
      effectiveDiet?: DietPreference;
      verifiedDishesInCatalog: number;
      estimatedDishesInCatalog?: number;
      disclaimer: string;
      dishes: Array<UiNutritionDish & { mealTypes?: string[] }>;
    };
  }>(res);
  return data.nutrition;
}

export async function fetchTodayNutritionTrackerApi(
  date?: string,
  tz?: string
): Promise<UiDailyTracker> {
  const qs = new URLSearchParams();
  if (date) qs.set("date", date);
  if (tz) qs.set("tz", tz);
  const res = await fetch(`/api/nutrition/today?${qs.toString()}`, {
    credentials: "include",
  });
  const data = await parseApiJson<{ tracker: UiDailyTracker }>(res);
  return data.tracker;
}

export async function updateDailyNutritionGoalsApi(
  goals: Partial<UiDailyNutritionGoals>
): Promise<UiDailyNutritionGoals> {
  const res = await fetch("/api/nutrition/goals", {
    method: "PUT",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(goals),
  });
  const data = await parseApiJson<{ goals: UiDailyNutritionGoals }>(res);
  return data.goals;
}

export async function addManualMealLogApi(payload: {
  mealName: string;
  mealType?: "breakfast" | "lunch" | "dinner" | "snacks";
  servingSize?: string;
  caloriesKcal?: number | null;
  proteinGrams?: number | null;
  carbohydrateGrams?: number | null;
  fatGrams?: number | null;
  fiberGrams?: number | null;
  sugarGrams?: number | null;
  sodiumMg?: number | null;
  notes?: string;
}): Promise<{ id: string }> {
  const res = await fetch("/api/nutrition/logs", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ log: { id: string } }>(res);
  return data.log;
}

export async function deleteManualMealLogApi(id: string): Promise<void> {
  const res = await fetch(`/api/nutrition/logs/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  });
  await parseApiJson<{ deleted: boolean }>(res);
}

export async function previewCartModificationApi(payload: {
  sourceDishId?: string;
  targetDishId: string;
  targetQuantity?: number;
  requestedOrderDiet?: DietPreference | null;
  confirmJainOverride?: boolean;
}): Promise<UiCartModificationPreview> {
  const res = await fetch("/api/cart/modify", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, action: "preview" }),
  });
  const data = await parseApiJson<{ preview: UiCartModificationPreview }>(res);
  return data.preview;
}

export async function confirmCartModificationApi(payload: {
  sourceDishId?: string;
  targetDishId: string;
  targetQuantity?: number;
  requestedOrderDiet?: DietPreference | null;
  confirmJainOverride?: boolean;
  confirmRestaurantSwitch?: boolean;
}): Promise<{ cart: UiCart; modification: UiCartModificationPreview }> {
  const res = await fetch("/api/cart/modify", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, action: "confirm" }),
  });
  return parseApiJson<{ cart: UiCart; modification: UiCartModificationPreview }>(
    res
  );
}

export async function fetchTasteProfile(): Promise<UiTasteProfile> {
  const res = await fetch("/api/taste-profile", { credentials: "include" });
  const data = await parseApiJson<{ tasteProfile: UiTasteProfile }>(res);
  return data.tasteProfile;
}

export function extractDishSentimentMap(
  profile: UiTasteProfile
): Record<string, "LIKE" | "DISLIKE"> {
  const map: Record<string, "LIKE" | "DISLIKE"> = {};
  for (const d of profile.likedDishes) map[d.dishId] = "LIKE";
  for (const d of profile.dislikedDishes) map[d.dishId] = "DISLIKE";
  return map;
}

export async function sendDishFeedback(payload: {
  dishId: string;
  action: "LIKE" | "DISLIKE" | "CLEAR_SENTIMENT" | "FAVORITE" | "UNFAVORITE";
}): Promise<UiTasteProfile> {
  const res = await fetch("/api/taste-profile/feedback", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ tasteProfile: UiTasteProfile }>(res);
  return data.tasteProfile;
}

export async function resetTasteProfileApi(): Promise<UiTasteProfile> {
  const res = await fetch("/api/taste-profile", {
    method: "DELETE",
    credentials: "include",
  });
  const data = await parseApiJson<{ tasteProfile: UiTasteProfile }>(res);
  return data.tasteProfile;
}

export async function compareDishesApi(payload: {
  dishIds?: string[];
  queries?: string[];
  maxPrice?: number;
}): Promise<UiDishComparison> {
  const res = await fetch("/api/dishes/compare", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ comparison: UiDishComparison }>(res);
  return data.comparison;
}

export async function addDishToCartApi(
  dishId: string,
  quantity = 1,
  replaceCart = false,
  orderDiet?: DietPreference
): Promise<UiCart> {
  const res = await fetch("/api/cart/items", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      dishId,
      quantity,
      mode: "increment",
      replaceCart,
      ...(orderDiet ? { orderDiet } : {}),
    }),
  });
  const data = await parseApiJson<{ cart: UiCart }>(res);
  return data.cart;
}

export async function searchCatalogDishesForUi(
  city: string,
  query?: string,
  options?: {
    restaurantId?: string;
    diet?: "veg" | "jain" | "eggetarian" | "nonveg" | "all";
    allergens?: string[];
  }
): Promise<
  Array<{
    dishId: string;
    name: string;
    restaurantId?: string;
    restaurantName: string;
    price: number;
    vegType?: "veg" | "egg" | "nonveg";
    jainFriendly?: boolean;
    allergens?: string[];
    imageUrl?: string | null;
    nutrition?: UiNutritionInfo | null;
  }>
> {
  const blockedAllergens = new Set(
    (options?.allergens ?? []).map((a) =>
      a.trim().toLowerCase().replace(/s$/, "")
    )
  );
  const dishSafeForParticipant = (d: {
    vegType?: "veg" | "egg" | "nonveg";
    jainFriendly?: boolean;
    allergens?: string[];
    allergensVerified?: boolean;
  }) => {
    if (options?.diet === "veg" && d.vegType && d.vegType !== "veg") {
      return false;
    }
    if (
      options?.diet === "jain" &&
      ((d.vegType && d.vegType !== "veg") || d.jainFriendly === false)
    ) {
      return false;
    }
    if (options?.diet === "eggetarian" && d.vegType === "nonveg") {
      return false;
    }
    if (blockedAllergens.size > 0) {
      if (d.allergensVerified === false) return false;
      const dAllergens = (d.allergens ?? []).map((a) =>
        a.trim().toLowerCase().replace(/s$/, "")
      );
      if (dAllergens.some((a) => blockedAllergens.has(a))) return false;
    }
    return true;
  };

  if (options?.restaurantId) {
    const menuQs = new URLSearchParams();
    if (options.diet === "veg") menuQs.set("vegetarian", "true");
    if (options.diet === "jain") menuQs.set("jain_only", "true");
    const menuRes = await fetch(
      `/api/restaurants/${encodeURIComponent(options.restaurantId)}/menu${
        menuQs.toString() ? `?${menuQs.toString()}` : ""
      }`,
      { credentials: "include" }
    );
    const menuData = await parseApiJson<{
      restaurant: { id: string; name: string };
      dishes: Array<{
        id: string;
        name: string;
        price: number;
        vegType?: "veg" | "egg" | "nonveg";
        jainFriendly?: boolean;
        allergens?: string[];
        allergensVerified?: boolean;
        imageUrl?: string | null;
        nutrition?: UiNutritionInfo | null;
      }>;
    }>(menuRes);
    const qLower = query?.trim().toLowerCase();
    return (menuData.dishes ?? [])
      .filter((d) => {
        if (!dishSafeForParticipant(d)) return false;
        if (!qLower) return true;
        return d.name.toLowerCase().includes(qLower);
      })
      .slice(0, 25)
      .map((d) => ({
        dishId: d.id,
        name: d.name,
        restaurantId: menuData.restaurant.id,
        restaurantName: menuData.restaurant.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
        imageUrl: d.imageUrl,
        nutrition: d.nutrition,
      }));
  }

  const qs = new URLSearchParams({ city, open_only: "true", limit: "12" });
  if (query) qs.set("q", query);
  if (options?.diet === "veg" || options?.diet === "jain") {
    qs.set("vegetarian", "true");
  }
  const res = await fetch(`/api/restaurants?${qs.toString()}`, {
    credentials: "include",
  });
  const data = await parseApiJson<{
    restaurants: Array<{
      id: string;
      name: string;
      matchingDishes?: Array<{
        id: string;
        name: string;
        price: number;
        vegType?: "veg" | "egg" | "nonveg";
        jainFriendly?: boolean;
        allergens?: string[];
        allergensVerified?: boolean;
        imageUrl?: string | null;
        nutrition?: UiNutritionInfo | null;
      }>;
    }>;
  }>(res);
  const items: Array<{
    dishId: string;
    name: string;
    restaurantId?: string;
    restaurantName: string;
    price: number;
    vegType?: "veg" | "egg" | "nonveg";
    jainFriendly?: boolean;
    allergens?: string[];
    imageUrl?: string | null;
    nutrition?: UiNutritionInfo | null;
  }> = [];
  for (const r of data.restaurants) {
    for (const d of r.matchingDishes ?? []) {
      if (!dishSafeForParticipant(d)) continue;
      items.push({
        dishId: d.id,
        name: d.name,
        restaurantId: r.id,
        restaurantName: r.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
        imageUrl: d.imageUrl,
        nutrition: d.nutrition,
      });
    }
  }
  return items.slice(0, 24);
}

export interface UiNotificationItem {
  id: string;
  groupOrderId: string | null;
  orderId: string | null;
  orderStatus: string | null;
  title: string;
  message: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface UiNotificationsOverview {
  unreadCount: number;
  notifications: UiNotificationItem[];
}

export interface UiDishReviewItem {
  id: string;
  userId: string;
  orderId: string;
  dishId: string;
  dishName: string | null;
  restaurantId: string;
  reviewerName: string;
  rating: number;
  reviewText: string | null;
  verifiedPurchase: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UiRestaurantReviewItem {
  id: string;
  userId: string;
  orderId: string;
  restaurantId: string;
  restaurantName: string | null;
  reviewerName: string;
  overallRating: number;
  foodQuality: number;
  packaging: number;
  deliveryExperience: number;
  comment: string | null;
  verifiedPurchase: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UiRestaurantRatingsSummary {
  restaurantId: string;
  reviewCount: number;
  averageRating: number | null;
  subRatings: {
    foodQuality: number | null;
    packaging: number | null;
    deliveryExperience: number | null;
  };
  dishAverages: Array<{
    dishId: string;
    reviewCount: number;
    averageRating: number | null;
  }>;
  reviews: UiRestaurantReviewItem[];
  recentDishReviews: UiDishReviewItem[];
}

export interface UiOrderReviewsOverview {
  orderId: string;
  eligible: boolean;
  myDishReviews: UiDishReviewItem[];
  myRestaurantReview: UiRestaurantReviewItem | null;
  restaurantSummary: UiRestaurantRatingsSummary;
}

export async function fetchNotifications(): Promise<UiNotificationsOverview> {
  const res = await fetch("/api/notifications", { credentials: "include" });
  return parseApiJson<UiNotificationsOverview>(res);
}

export async function markNotificationsReadApi(payload: {
  notificationIds?: string[];
  markAll?: boolean;
}): Promise<UiNotificationsOverview> {
  const res = await fetch("/api/notifications/read", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parseApiJson<UiNotificationsOverview>(res);
}

export function subscribeOrderStream(
  orderId: string,
  onOrderUpdate: (order: UiOrder) => void
): () => void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return () => {};
  }
  const source = new EventSource(
    `/api/orders/${encodeURIComponent(orderId)}/stream`,
    { withCredentials: true }
  );
  const handleStatus = (event: MessageEvent) => {
    try {
      const parsed = JSON.parse(String(event.data)) as UiOrder;
      onOrderUpdate(parsed);
    } catch {
      // Ignore malformed SSE frames
    }
  };
  source.addEventListener("order_status", handleStatus);
  return () => {
    source.removeEventListener("order_status", handleStatus);
    source.close();
  };
}

export async function fetchOrderReviewsApi(
  orderId: string
): Promise<UiOrderReviewsOverview> {
  const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/reviews`, {
    credentials: "include",
  });
  return parseApiJson<UiOrderReviewsOverview>(res);
}

export async function submitDishReviewApi(payload: {
  orderId: string;
  dishId: string;
  rating: number;
  reviewText?: string;
}): Promise<UiDishReviewItem> {
  const res = await fetch("/api/reviews/dishes", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ review: UiDishReviewItem }>(res);
  return data.review;
}

export async function updateDishReviewApi(
  reviewId: string,
  payload: { rating?: number; reviewText?: string | null }
): Promise<UiDishReviewItem> {
  const res = await fetch(
    `/api/reviews/dishes/${encodeURIComponent(reviewId)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await parseApiJson<{ review: UiDishReviewItem }>(res);
  return data.review;
}

export async function deleteDishReviewApi(reviewId: string): Promise<void> {
  const res = await fetch(
    `/api/reviews/dishes/${encodeURIComponent(reviewId)}`,
    {
      method: "DELETE",
      credentials: "include",
    }
  );
  await parseApiJson(res);
}

export async function submitRestaurantReviewApi(payload: {
  orderId: string;
  overallRating: number;
  foodQuality: number;
  packaging: number;
  deliveryExperience: number;
  comment?: string;
}): Promise<UiRestaurantReviewItem> {
  const res = await fetch("/api/reviews/restaurants", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ review: UiRestaurantReviewItem }>(res);
  return data.review;
}

export async function updateRestaurantReviewApi(
  reviewId: string,
  payload: {
    overallRating?: number;
    foodQuality?: number;
    packaging?: number;
    deliveryExperience?: number;
    comment?: string | null;
  }
): Promise<UiRestaurantReviewItem> {
  const res = await fetch(
    `/api/reviews/restaurants/${encodeURIComponent(reviewId)}`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await parseApiJson<{ review: UiRestaurantReviewItem }>(res);
  return data.review;
}

export async function deleteRestaurantReviewApi(reviewId: string): Promise<void> {
  const res = await fetch(
    `/api/reviews/restaurants/${encodeURIComponent(reviewId)}`,
    {
      method: "DELETE",
      credentials: "include",
    }
  );
  await parseApiJson(res);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") {
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadOrderReceiptPdf(
  orderId: string,
  orderNumber?: string
): Promise<void> {
  const res = await fetch(
    `/api/orders/${encodeURIComponent(orderId)}/receipt`,
    { credentials: "include" }
  );
  if (!res.ok) {
    await parseApiJson(res);
    return;
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, `twiggy-receipt-${orderNumber ?? orderId}.pdf`);
}

export async function downloadGroupReceiptPdf(groupId: string): Promise<void> {
  const res = await fetch(
    `/api/groups/${encodeURIComponent(groupId)}/receipt`,
    { credentials: "include" }
  );
  if (!res.ok) {
    await parseApiJson(res);
    return;
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, `twiggy-group-receipt-${groupId}.pdf`);
}

export interface UiContextualSuggestions {
  mealSlot: "breakfast" | "lunch" | "evening_snacks" | "dinner";
  mealSlotLabel: string;
  localHour: number;
  timeZone: string;
  weather: {
    available: boolean;
    provider: string;
    city: string;
    conditionLabel: string | null;
    weatherBucket: "RAINY_OR_COOL" | "HOT_OR_SUNNY" | "MODERATE" | null;
    temperatureC: number | null;
    precipitationMm: number | null;
    weatherCode: number | null;
    reason: string | null;
  };
  recommendedCategories: string[];
  disclaimer: string;
  suggestions: Array<{
    dishId: string;
    name: string;
    price: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    spiceLevel: number;
    imageUrl: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    city: string;
    reasonTag: string;
  }>;
}

export async function fetchContextualSuggestionsApi(params?: {
  city?: string;
  timeZone?: string;
  mealSlot?: "breakfast" | "lunch" | "evening_snacks" | "dinner";
}): Promise<UiContextualSuggestions> {
  const qs = new URLSearchParams();
  if (params?.city) qs.set("city", params.city);
  if (params?.timeZone) qs.set("tz", params.timeZone);
  if (params?.mealSlot) qs.set("meal_slot", params.mealSlot);
  const queryStr = qs.toString();
  const res = await fetch(`/api/suggestions${queryStr ? `?${queryStr}` : ""}`, {
    credentials: "include",
  });
  const data = await parseApiJson<{
    contextualSuggestions: UiContextualSuggestions;
  }>(res);
  return data.contextualSuggestions;
}
