import { NextRequest } from "next/server";
import { DishFeedbackRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { recordDishFeedback } from "@/lib/taste-profile";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = DishFeedbackRequestSchema.parse(body);
    const tasteProfile = await recordDishFeedback(user, parsed);
    return apiSuccess({ tasteProfile });
  } catch (error) {
    return handleRouteError(error);
  }
}
