import { NextRequest } from "next/server";
import { CreateGroupOrderRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { createGroupOrder, listUserGroupOrders } from "@/lib/bill-splitter";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const groups = await listUserGroupOrders(user.id);
    return apiSuccess({ groups });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = CreateGroupOrderRequestSchema.parse(body);
    const group = await createGroupOrder(user, parsed);
    return apiSuccess({ group }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
