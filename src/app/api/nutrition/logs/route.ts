import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { addManualMealLog } from "@/lib/daily-nutrition";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const log = await addManualMealLog(user, body);
    return apiSuccess({ log }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
