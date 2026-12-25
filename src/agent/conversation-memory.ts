import { prisma } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import {
  extractIntentSignals,
  isExplicitOrderConfirmation,
} from "./intent-parser";
import type {
  ConversationAgentState,
  ModelUsageSummary,
  ToolTraceEntry,
} from "./types";

export async function listUserConversations(userId: string) {
  const conversations = await prisma.conversation.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    include: {
      _count: { select: { messages: true } },
    },
  });

  return conversations.map((c) => ({
    id: c.id,
    title: c.title,
    messageCount: c._count.messages,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }));
}

export async function createUserConversation(userId: string, title?: string) {
  const conv = await prisma.conversation.create({
    data: {
      userId,
      title: title?.trim() || "New Order Chat",
    },
  });

  return {
    id: conv.id,
    title: conv.title,
    messages: [],
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  };
}

export async function getUserConversation(
  userId: string,
  conversationId: string
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      messages: {
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!conv) {
    throw new DomainError(
      "CONVERSATION_NOT_FOUND",
      "Conversation not found",
      404
    );
  }
  if (conv.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "You do not have access to this conversation",
      403
    );
  }

  return conv;
}

export async function deleteUserConversation(
  userId: string,
  conversationId: string
) {
  const existing = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, userId: true },
  });

  if (!existing) {
    throw new DomainError(
      "CONVERSATION_NOT_FOUND",
      "Conversation not found",
      404
    );
  }
  if (existing.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "Cannot delete another user's conversation",
      403
    );
  }

  await prisma.conversation.delete({ where: { id: existing.id } });
  return { deleted: true, id: existing.id };
}

export function restoreAgentStateFromMessages(
  messages: Array<{
    role: string;
    content: string;
    toolCallsJson: unknown;
  }>,
  latestUserMessage: string
): { state: ConversationAgentState; currentTurnIndex: number } {
  let state: ConversationAgentState = {
    pendingPreview: null,
    observedDishIds: [],
    lastRestaurantId: null,
    activeSpendCap: null,
    preferredLanguage: "hi-IN",
    sessionDietOverride: null,
    confirmJainOverride: false,
    pendingJainOverrideRequested: false,
    pendingCartModification: null,
  };

  let turnCount = 0;
  for (const msg of messages) {
    if (msg.role === "user") turnCount++;
    if (
      msg.role === "assistant" &&
      msg.toolCallsJson &&
      typeof msg.toolCallsJson === "object"
    ) {
      const payload = msg.toolCallsJson as Record<string, unknown>;
      if (payload.agentState && typeof payload.agentState === "object") {
        const saved = payload.agentState as ConversationAgentState;
        state = {
          pendingPreview: saved.pendingPreview ?? null,
          observedDishIds: Array.isArray(saved.observedDishIds)
            ? [...saved.observedDishIds]
            : [],
          lastRestaurantId: saved.lastRestaurantId ?? null,
          activeSpendCap:
            typeof saved.activeSpendCap === "number" ? saved.activeSpendCap : null,
          preferredLanguage:
            saved.preferredLanguage === "en-IN" ||
            saved.preferredLanguage === "hinglish" ||
            saved.preferredLanguage === "hi-IN"
              ? saved.preferredLanguage
              : state.preferredLanguage ?? "hi-IN",
          sessionDietOverride: saved.sessionDietOverride ?? null,
          confirmJainOverride: Boolean(saved.confirmJainOverride),
          pendingJainOverrideRequested: Boolean(saved.pendingJainOverrideRequested),
          pendingCartModification: saved.pendingCartModification ?? null,
        };
      }
    }
  }

  const latestSignals = extractIntentSignals(latestUserMessage);
  if (latestSignals.maxBudget != null) {
    state.activeSpendCap = latestSignals.maxBudget;
  } else if (!isExplicitOrderConfirmation(latestUserMessage)) {
    state.activeSpendCap = null;
  }

  if (latestSignals.modification.confirmJainOverride) {
    state.confirmJainOverride = true;
    state.pendingJainOverrideRequested = false;
  }

  if (
    latestSignals.modification.isDietSwitchOrderIntent &&
    latestSignals.requestedDiet
  ) {
    state.sessionDietOverride = latestSignals.requestedDiet;
  } else if (
    latestSignals.modification.isModificationRequest &&
    latestSignals.requestedDiet &&
    !state.sessionDietOverride
  ) {
    state.sessionDietOverride = latestSignals.requestedDiet;
  }

  const currentTurnIndex = turnCount + 1;

  // Increment explicit confirmation count on subsequent user turns after preview_order
  if (
    state.pendingPreview &&
    currentTurnIndex > state.pendingPreview.createdAtTurnIndex &&
    isExplicitOrderConfirmation(latestUserMessage)
  ) {
    const nextCount = (state.pendingPreview.confirmationTurnCount ?? 0) + 1;
    const highValueConfirmed = state.pendingPreview.requiresDoubleCheck
      ? nextCount >= 2
      : true;
    state.pendingPreview = {
      ...state.pendingPreview,
      confirmationTurnCount: nextCount,
      highValuePrompted: state.pendingPreview.requiresDoubleCheck,
      highValueConfirmed,
    };
  }

  return { state, currentTurnIndex };
}

export async function persistConversationTurn(params: {
  conversationId: string;
  userMessage: string;
  assistantMessage: string;
  toolTrace: ToolTraceEntry[];
  agentState: ConversationAgentState;
  usage: ModelUsageSummary;
  latencyMs: number;
  titleIfEmpty?: string;
}) {
  const {
    conversationId,
    userMessage,
    assistantMessage,
    toolTrace,
    agentState,
    usage,
    latencyMs,
    titleIfEmpty,
  } = params;

  await prisma.$transaction(async (tx) => {
    await tx.message.create({
      data: {
        conversationId,
        role: "user",
        content: userMessage,
      },
    });

    await tx.message.create({
      data: {
        conversationId,
        role: "assistant",
        content: assistantMessage,
        toolCallsJson: JSON.parse(
          JSON.stringify({
            toolTrace,
            agentState,
            usage,
            latencyMs,
          })
        ),
      },
    });

    await tx.conversation.update({
      where: { id: conversationId },
      data: {
        ...(titleIfEmpty ? { title: titleIfEmpty.slice(0, 80) } : {}),
      },
    });
  });
}
