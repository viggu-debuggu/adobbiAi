import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createUserConversation,
  listUserConversations,
} from "@/agent/conversation-memory";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

const CreateConversationSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const conversations = await listUserConversations(user.id);
    return apiSuccess({ conversations });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const rawBody = await request.text();
    const parsed =
      rawBody.trim().length > 0
        ? CreateConversationSchema.parse(JSON.parse(rawBody))
        : {};
    const conversation = await createUserConversation(user.id, parsed.title);
    return apiSuccess({ conversation }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
