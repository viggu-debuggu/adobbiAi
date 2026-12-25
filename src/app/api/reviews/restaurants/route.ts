import { NextRequest } from "next/server";
import { CreateRestaurantReviewSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { DomainError, handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import {
  getRestaurantRatingsSummary,
  submitRestaurantReview,
} from "@/lib/reviews";

export async function GET(request: NextRequest) {
  try {
    const restaurantId = request.nextUrl.searchParams
      .get("restaurantId")
      ?.trim();
    if (!restaurantId) {
      throw new DomainError(
        "VALIDATION_ERROR",
        "restaurantId query parameter is required",
        400
      );
    }
    const summary = await getRestaurantRatingsSummary(restaurantId);
    return apiSuccess(summary);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = CreateRestaurantReviewSchema.parse(body);
    const review = await submitRestaurantReview(user.id, parsed);
    return apiSuccess({ review }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
