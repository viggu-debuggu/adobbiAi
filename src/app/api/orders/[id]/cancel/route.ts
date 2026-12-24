import { NextRequest } from "next/server";
import { CancelOrderRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { cancelUserOrder } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const rawBody = await request.text();
    const parsed =
      rawBody.trim().length > 0
        ? CancelOrderRequestSchema.parse(JSON.parse(rawBody))
        : {};
    const order = await cancelUserOrder(user.id, id, parsed.reason);
    return apiSuccess({ order });
  } catch (error) {
    return handleRouteError(error);
  }
}
