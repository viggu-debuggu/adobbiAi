import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { getTodayNutritionSummary } from "@/lib/daily-nutrition";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const sp = request.nextUrl.searchParams;
    const date = sp.get("date") ?? undefined;
    const timeZone = sp.get("tz") ?? undefined;

    const tracker = await getTodayNutritionSummary(user, { date, timeZone });
    return apiSuccess({ tracker });
  } catch (error) {
    return handleRouteError(error);
  }
}
