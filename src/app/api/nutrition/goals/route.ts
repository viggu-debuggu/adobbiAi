import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { updateDailyNutritionGoals } from "@/lib/daily-nutrition";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const goals = await updateDailyNutritionGoals(user.id, body);
    return apiSuccess({ goals });
  } catch (error) {
    return handleRouteError(error);
  }
}
