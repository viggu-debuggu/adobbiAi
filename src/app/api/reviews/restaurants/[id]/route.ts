import { NextRequest } from "next/server";
import { UpdateRestaurantReviewSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import {
  deleteRestaurantReview,
  updateRestaurantReview,
} from "@/lib/reviews";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdateRestaurantReviewSchema.parse(body);
    const review = await updateRestaurantReview(user.id, id, parsed);
    return apiSuccess({ review });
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
    const res = await deleteRestaurantReview(user.id, id);
    return apiSuccess(res);
  } catch (error) {
    return handleRouteError(error);
  }
}
