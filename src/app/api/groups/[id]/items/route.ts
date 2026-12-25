import { NextRequest } from "next/server";
import { AddGroupItemRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { addGroupOrderItem } from "@/lib/bill-splitter";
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
    const parsed = AddGroupItemRequestSchema.parse(body);
    const group = await addGroupOrderItem(id, user, parsed);
    return apiSuccess({ group }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
