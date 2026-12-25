import { NextRequest } from "next/server";
import { UpdateDishReviewSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { deleteDishReview, updateDishReview } from "@/lib/reviews";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdateDishReviewSchema.parse(body);
    const review = await updateDishReview(user.id, id, parsed);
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
    const res = await deleteDishReview(user.id, id);
    return apiSuccess(res);
  } catch (error) {
    return handleRouteError(error);
  }
}
