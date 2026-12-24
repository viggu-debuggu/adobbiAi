import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { getUserOrder } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const order = await getUserOrder(user.id, id);
    return apiSuccess({ order });
  } catch (error) {
    return handleRouteError(error);
  }
}
