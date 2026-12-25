import { NextRequest } from "next/server";
import { CreateDishReviewSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { DomainError, handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { getDishRatingsSummary, submitDishReview } from "@/lib/reviews";

export async function GET(request: NextRequest) {
  try {
    const dishId = request.nextUrl.searchParams.get("dishId")?.trim();
    if (!dishId) {
      throw new DomainError(
        "VALIDATION_ERROR",
        "dishId query parameter is required",
        400
      );
    }
    const summary = await getDishRatingsSummary(dishId);
    return apiSuccess(summary);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = CreateDishReviewSchema.parse(body);
    const review = await submitDishReview(user.id, parsed);
    return apiSuccess({ review }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
