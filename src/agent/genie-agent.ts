import { GoogleGenAI } from "@google/genai";
import { loadAuthenticatedUserById } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import {
  createUserConversation,
  getUserConversation,
  persistConversationTurn,
  restoreAgentStateFromMessages,
} from "./conversation-memory";
import { redactSecrets } from "./guardrails";
import { extractIntentSignals } from "./intent-parser";
import { buildVerifiedIntelligenceContext } from "./intelligence-context";
import { buildGenieSystemPrompt } from "./system-prompt";
import {
  createMcpToolExecutor,
  GENIE_FUNCTION_DECLARATIONS,
} from "./tool-executor";
import type {
  AgentStreamEvent,
  GenieModelClient,
  ModelTurnInput,
  ModelTurnOutput,
  ModelUsageSummary,
  ToolTraceEntry,
} from "./types";

const MAX_TOOL_LOOP_ITERATIONS = 12;
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

// Reference Flash pricing estimate ($0.15 / 1M input, $0.60 / 1M output)
function estimateCostUsd(
  promptTokens: number,
  completionTokens: number
): number {
  const inputCost = (promptTokens / 1_000_000) * 0.15;
  const outputCost = (completionTokens / 1_000_000) * 0.6;
  return Number((inputCost + outputCost).toFixed(6));
}

function extractRetryDelayMs(error: unknown): number | null {
  const msg = error instanceof Error ? error.message : String(error);
  if (!/429|RESOURCE_EXHAUSTED|rate[- ]?limit/i.test(msg)) {
    return null;
  }
  const secMatch = msg.match(/retry\s+(?:in|delay["']?\s*[:=]\s*["']?)\s*(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    return Math.min(65000, Math.max(5000, Math.ceil(Number(secMatch[1]) * 1000) + 1500));
  }
  return 15000;
}

async function runWithRateLimitRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delayMs = Number(process.env.GEMINI_RPM_DELAY_MS ?? "0");
  if (Number.isFinite(delayMs) && delayMs > 0) {
    await new Promise((r) => setTimeout(r, delayMs));
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const waitMs = extractRetryDelayMs(err);
      if (waitMs == null || attempt === 3) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw new Error("Unreachable retry termination");
}

export function createGeminiModelClient(): GenieModelClient {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new DomainError(
      "MODEL_UNAVAILABLE",
      "GEMINI_API_KEY is not configured. Live Gemini model calls cannot execute without an API key.",
      503
    );
  }

  const modelName = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = new GoogleGenAI({ apiKey });

  return {
    async generateTurn(
      input: ModelTurnInput,
      onDelta?: (chunk: string) => void
    ): Promise<ModelTurnOutput> {
      return runWithRateLimitRetry(async () => {
        const stream = await ai.models.generateContentStream({
          model: modelName,
          contents: input.contents as never,
          config: {
            systemInstruction: input.systemInstruction,
            tools: [{ functionDeclarations: input.functionDeclarations as never }],
            temperature: 0.2,
          },
        });

        const rawModelParts: Array<Record<string, unknown>> = [];
        const functionCalls: ModelTurnOutput["functionCalls"] = [];
        let text = "";
        let promptTokens = 0;
        let completionTokens = 0;
        let totalTokens = 0;

        for await (const chunk of stream) {
          if (chunk.usageMetadata) {
            promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
            completionTokens =
              chunk.usageMetadata.candidatesTokenCount ?? completionTokens;
            totalTokens = chunk.usageMetadata.totalTokenCount ?? totalTokens;
          }

          const candidateParts = chunk.candidates?.[0]?.content?.parts;
          if (Array.isArray(candidateParts)) {
            for (const part of candidateParts) {
              rawModelParts.push(part as Record<string, unknown>);
              if (
                part &&
                typeof part === "object" &&
                "text" in part &&
                typeof part.text === "string" &&
                part.text.length > 0 &&
                !("thought" in part && part.thought)
              ) {
                text += part.text;
                onDelta?.(part.text);
              }
            }
          }

          if (chunk.functionCalls && chunk.functionCalls.length > 0) {
            for (const fc of chunk.functionCalls) {
              if (fc.name) {
                functionCalls.push({
                  id: fc.id,
                  name: fc.name,
                  args: (fc.args as Record<string, unknown>) ?? {},
                });
              }
            }
          }
        }

        return {
          rawModelParts:
            rawModelParts.length > 0
              ? rawModelParts
              : text
                ? [{ text }]
                : [],
          text,
          functionCalls,
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: totalTokens || promptTokens + completionTokens,
          },
          modelName,
        };
      });
    },
  };
}

export interface RunGenieAgentParams {
  userId: string;
  conversationId?: string;
  message: string;
  language?: "hi-IN" | "en-IN" | "hinglish";
  modelClient?: GenieModelClient;
  onEvent?: (event: AgentStreamEvent) => void;
}

export async function runGenieAgentTurn(params: RunGenieAgentParams) {
  const startedAt = Date.now();
  const { userId, message, onEvent } = params;

  const user = await loadAuthenticatedUserById(userId);
  const conversation = params.conversationId
    ? await getUserConversation(user.id, params.conversationId)
    : await createUserConversation(user.id, message.slice(0, 60));

  const priorMessages =
    "messages" in conversation && Array.isArray(conversation.messages)
      ? conversation.messages
      : [];

  const { state, currentTurnIndex } = restoreAgentStateFromMessages(
    priorMessages,
    message
  );

  if (params.language) {
    state.preferredLanguage = params.language;
  } else if (!state.preferredLanguage) {
    state.preferredLanguage = "hi-IN";
  }

  onEvent?.({
    type: "status",
    message:
      state.preferredLanguage === "hi-IN"
        ? "अनुरोध समझा जा रहा है..."
        : "Understanding request...",
  });

  const signals = extractIntentSignals(message, {
    hasPriorMessages: priorMessages.length > 0,
    hasCartItems: state.observedDishIds.length > 0,
  });

  const modelClient = params.modelClient ?? createGeminiModelClient();

  const intelligenceContext = await buildVerifiedIntelligenceContext(
    user,
    message,
    signals,
    state,
    currentTurnIndex
  );

  const systemInstruction = buildGenieSystemPrompt({
    user,
    signals,
    state,
    intelligenceContext,
    language: state.preferredLanguage ?? "hi-IN",
  });

  const mcpExecutor = await createMcpToolExecutor({
    userId: user.id,
    latestUserMessage: message,
    state,
    currentTurnIndex,
  });

  const toolTrace: ToolTraceEntry[] = [];
  let promptTokensTotal = 0;
  let completionTokensTotal = 0;
  let totalTokensSum = 0;
  let modelUsed = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  try {
    const contents: ModelTurnInput["contents"] = priorMessages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-16)
      .map((m) => ({
        role: m.role === "user" ? "user" : "model",
        parts: [{ text: m.content }],
      }));

    contents.push({
      role: "user",
      parts: [{ text: message }],
    });

    let finalReply = "";

    for (let step = 0; step < MAX_TOOL_LOOP_ITERATIONS; step++) {
      let streamedDelta = false;
      const turnOutput = await modelClient.generateTurn(
        {
          systemInstruction,
          contents,
          functionDeclarations: GENIE_FUNCTION_DECLARATIONS,
        },
        (chunk) => {
          streamedDelta = true;
          onEvent?.({ type: "delta", text: redactSecrets(chunk) });
        }
      );

      modelUsed = turnOutput.modelName;
      promptTokensTotal += turnOutput.usage.promptTokens;
      completionTokensTotal += turnOutput.usage.completionTokens;
      totalTokensSum += turnOutput.usage.totalTokens;

      if (turnOutput.functionCalls.length === 0) {
        finalReply = redactSecrets(turnOutput.text.trim());
        if (finalReply && !streamedDelta) {
          onEvent?.({ type: "delta", text: finalReply });
        }
        break;
      }

      // Append model turn including functionCall parts (and thoughtSignature if any)
      contents.push({
        role: "model",
        parts: turnOutput.rawModelParts,
      });

      const functionResponseParts: Array<Record<string, unknown>> = [];
      for (const fc of turnOutput.functionCalls) {
        const { sanitizedForModel, traceEntry } = await mcpExecutor.executeTool(
          fc.name,
          fc.args,
          onEvent
        );
        toolTrace.push(traceEntry);
        functionResponseParts.push({
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: sanitizedForModel,
          },
        });
      }

      contents.push({
        role: "user",
        parts: functionResponseParts,
      });
    }

    if (!finalReply) {
      const summaryTurn = await modelClient.generateTurn({
        systemInstruction,
        contents,
        functionDeclarations: [],
      });
      finalReply = redactSecrets(summaryTurn.text.trim());
      if (finalReply) {
        onEvent?.({ type: "delta", text: finalReply });
      }
    }

    if (!finalReply) {
      finalReply =
        "I have updated your request. Please check your cart or clarify how you would like to proceed.";
      onEvent?.({ type: "delta", text: finalReply });
    }

    const latencyMs = Date.now() - startedAt;
    const usage: ModelUsageSummary = {
      model: modelUsed,
      promptTokens: promptTokensTotal,
      completionTokens: completionTokensTotal,
      totalTokens: totalTokensSum || promptTokensTotal + completionTokensTotal,
      estimatedCostUsd: estimateCostUsd(
        promptTokensTotal,
        completionTokensTotal
      ),
    };

    await persistConversationTurn({
      conversationId: conversation.id,
      userMessage: message,
      assistantMessage: finalReply,
      toolTrace,
      agentState: state,
      usage,
      latencyMs,
      titleIfEmpty: priorMessages.length === 0 ? message : undefined,
    });

    const resultPayload = {
      conversationId: conversation.id,
      reply: finalReply,
      toolTrace,
      confirmationState: state.pendingPreview,
      usage,
      latencyMs,
    };

    onEvent?.({ type: "done", ...resultPayload });
    return resultPayload;
  } finally {
    await mcpExecutor.close();
  }
}
