import { NextRequest } from "next/server";
import { UpdateGroupItemRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import {
  removeGroupOrderItem,
  updateGroupOrderItem,
} from "@/lib/bill-splitter";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id, itemId } = await context.params;
    const body = await request.json();
    const parsed = UpdateGroupItemRequestSchema.parse(body);
    const group = await updateGroupOrderItem(id, user, itemId, parsed);
    return apiSuccess({ group });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  return PATCH(request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id, itemId } = await context.params;
    const group = await removeGroupOrderItem(id, user, itemId);
    return apiSuccess({ group });
  } catch (error) {
    return handleRouteError(error);
  }
}
