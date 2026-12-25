import { NextRequest } from "next/server";
import { UpdateGroupSplitRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import {
  getGroupOrderForMember,
  updateGroupSplitSettings,
} from "@/lib/bill-splitter";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const group = await getGroupOrderForMember(id, user.id);
    return apiSuccess({ group });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdateGroupSplitRequestSchema.parse(body);
    const group = await updateGroupSplitSettings(id, user.id, parsed);
    return apiSuccess({ group });
  } catch (error) {
    return handleRouteError(error);
  }
}
