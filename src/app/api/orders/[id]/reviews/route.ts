import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { getOrderReviewsForUser } from "@/lib/reviews";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const summary = await getOrderReviewsForUser(user.id, id);
    return apiSuccess(summary);
  } catch (error) {
    return handleRouteError(error);
  }
}
