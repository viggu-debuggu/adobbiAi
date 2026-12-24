import { NextRequest } from "next/server";
import {
  deleteUserConversation,
  getUserConversation,
} from "@/agent/conversation-memory";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const conversation = await getUserConversation(user.id, id);
    return apiSuccess({ conversation });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const result = await deleteUserConversation(user.id, id);
    return apiSuccess(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
