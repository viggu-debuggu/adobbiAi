import { NextRequest } from "next/server";
import { AddGroupParticipantRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { addGroupParticipant } from "@/lib/bill-splitter";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = AddGroupParticipantRequestSchema.parse(body);
    const group = await addGroupParticipant(id, user.id, parsed);
    return apiSuccess({ group }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
