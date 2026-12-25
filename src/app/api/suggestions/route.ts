import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import {
  getContextualDishSuggestions,
  type MealSlot,
} from "@/lib/contextual-suggestions";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

const VALID_SLOTS = new Set<MealSlot>([
  "breakfast",
  "lunch",
  "evening_snacks",
  "dinner",
]);

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const qs = request.nextUrl.searchParams;
    const city = qs.get("city") ?? undefined;
    const timeZone = qs.get("tz") ?? undefined;
    const slotParam = qs.get("meal_slot");
    const mealSlotOverride =
      slotParam && VALID_SLOTS.has(slotParam as MealSlot)
        ? (slotParam as MealSlot)
        : undefined;
    const limitParam = qs.get("limit");
    const limit = limitParam ? Number(limitParam) : undefined;

    const result = await getContextualDishSuggestions(user, {
      city,
      timeZone,
      mealSlotOverride,
      limit: limit && Number.isFinite(limit) ? limit : undefined,
    });

    return apiSuccess({ contextualSuggestions: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
