import type { McpToolName } from "@twiggy/shared";

export interface PreviewState {
  confirmationId: string;
  totalAmount: number;
  requiresDoubleCheck: boolean;
  highValuePrompted: boolean;
  highValueConfirmed: boolean;
  confirmationTurnCount: number;
  createdAtTurnIndex: number;
  expiresAt: string;
}

export interface PendingCartModificationState {
  actionType: "replace_item" | "remove_item" | "switch_diet_order";
  sourceDishId: string;
  sourceDishName: string;
  targetDishId: string | null;
  targetDishName: string | null;
  targetQuantity: number;
  targetRestaurantId: string | null;
  targetRestaurantName: string | null;
  restaurantChanged: boolean;
  priceDelta: number;
  newTotal: number;
  caloriesDelta: number | null;
  proteinDelta: number | null;
  requestedOrderDiet?: "veg" | "jain" | "eggetarian" | "nonveg" | null;
  summaryMessage: string;
  createdAtTurnIndex: number;
}

export interface ConversationAgentState {
  pendingPreview: PreviewState | null;
  observedDishIds: string[];
  lastRestaurantId: string | null;
  activeSpendCap?: number | null;
  preferredLanguage?: "hi-IN" | "en-IN" | "hinglish";
  sessionDietOverride?: "veg" | "jain" | "eggetarian" | "nonveg" | null;
  confirmJainOverride?: boolean;
  pendingJainOverrideRequested?: boolean;
  pendingCartModification?: PendingCartModificationState | null;
}

export interface ToolTraceEntry {
  tool: McpToolName;
  statusLabel: string;
  inputSummary: Record<string, unknown>;
  ok: boolean;
  errorCode?: string;
  resultSummary: unknown;
  durationMs: number;
}

export interface ModelUsageSummary {
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export type AgentStreamEvent =
  | { type: "status"; message: string }
  | { type: "tool_call"; tool: McpToolName; input: Record<string, unknown> }
  | {
      type: "tool_result";
      tool: McpToolName;
      ok: boolean;
      result: unknown;
      errorCode?: string;
    }
  | { type: "delta"; text: string }
  | {
      type: "done";
      conversationId: string;
      reply: string;
      toolTrace: ToolTraceEntry[];
      confirmationState: PreviewState | null;
      usage: ModelUsageSummary;
      latencyMs: number;
    }
  | { type: "error"; code: string; message: string };

export interface ModelToolCallRequest {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ModelTurnInput {
  systemInstruction: string;
  contents: Array<{
    role: "user" | "model";
    parts: Array<Record<string, unknown>>;
  }>;
  functionDeclarations: Array<Record<string, unknown>>;
}

export interface ModelTurnOutput {
  rawModelParts: Array<Record<string, unknown>>;
  text: string;
  functionCalls: ModelToolCallRequest[];
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  modelName: string;
  onTextChunk?: (chunk: string) => void;
}

export interface GenieModelClient {
  generateTurn(
    input: ModelTurnInput,
    onDelta?: (chunk: string) => void
  ): Promise<ModelTurnOutput>;
}
