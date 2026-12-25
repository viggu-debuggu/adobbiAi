import { NextRequest } from "next/server";
import { UpdateGroupParticipantRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import {
  removeGroupParticipant,
  updateGroupParticipant,
} from "@/lib/bill-splitter";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; participantId: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id, participantId } = await context.params;
    const body = await request.json();
    const parsed = UpdateGroupParticipantRequestSchema.parse(body);
    const group = await updateGroupParticipant(id, user.id, participantId, parsed);
    return apiSuccess({ group });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; participantId: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id, participantId } = await context.params;
    const group = await removeGroupParticipant(id, user.id, participantId);
    return apiSuccess({ group });
  } catch (error) {
    return handleRouteError(error);
  }
}
