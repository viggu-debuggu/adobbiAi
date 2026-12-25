import { NextRequest } from "next/server";
import { ChatRequestSchema } from "@twiggy/shared";
import { getUserConversation } from "@/agent/conversation-memory";
import { createGeminiModelClient, runGenieAgentTurn } from "@/agent/genie-agent";
import type { AgentStreamEvent } from "@/agent/types";
import { requireAuthenticatedUser } from "@/lib/auth";
import { DomainError, handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = ChatRequestSchema.parse(body);

    if (parsed.conversationId) {
      await getUserConversation(user.id, parsed.conversationId);
    }

    // Fail fast cleanly if GEMINI_API_KEY is missing (never fabricate responses)
    const modelClient = createGeminiModelClient();

    const acceptHeader = request.headers.get("accept") ?? "";
    const wantsStream =
      parsed.stream === true ||
      (parsed.stream !== false && acceptHeader.includes("text/event-stream"));

    if (!wantsStream) {
      const result = await runGenieAgentTurn({
        userId: user.id,
        conversationId: parsed.conversationId,
        message: parsed.message,
        language: parsed.language,
        modelClient,
      });
      return apiSuccess(result);
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (ev: AgentStreamEvent) => {
          controller.enqueue(encoder.encode(formatSseEvent(ev.type, ev)));
        };

        try {
          await runGenieAgentTurn({
            userId: user.id,
            conversationId: parsed.conversationId,
            message: parsed.message,
            language: parsed.language,
            modelClient,
            onEvent: send,
          });
        } catch (err) {
          const code =
            err instanceof DomainError ? err.code : "CHAT_EXECUTION_FAILED";
          const message =
            err instanceof Error ? err.message : "Agent execution error";
          send({ type: "error", code, message });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
