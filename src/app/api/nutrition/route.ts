import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { DomainError, handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import {
  searchNutritionAwareDishes,
  upsertVerifiedDishNutrition,
} from "@/lib/nutrition-service";

function isValidAdminKey(provided: string | null): boolean {
  const configured = process.env.ADMIN_API_KEY?.trim();
  if (!configured || !provided) return false;
  const a = Buffer.from(configured);
  const b = Buffer.from(provided.trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseOptNum(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const sp = request.nextUrl.searchParams;
    const verifiedOnly = sp.get("verified_only") === "true";
    const limitRaw = sp.get("limit");
    const rawDiet = sp.get("diet")?.trim();
    const rawMealType = sp.get("meal_type")?.trim();

    const dietFilter =
      rawDiet === "veg" ||
      rawDiet === "jain" ||
      rawDiet === "eggetarian" ||
      rawDiet === "nonveg" ||
      rawDiet === "all"
        ? rawDiet
        : undefined;

    const mealType =
      rawMealType === "breakfast" ||
      rawMealType === "lunch" ||
      rawMealType === "dinner" ||
      rawMealType === "snacks"
        ? rawMealType
        : undefined;

    const data = await searchNutritionAwareDishes(user, {
      verifiedOnly,
      minCalories: parseOptNum(sp.get("min_calories")),
      maxCalories: parseOptNum(sp.get("max_calories")),
      minProteinG: parseOptNum(sp.get("min_protein")),
      maxCarbsG: parseOptNum(sp.get("max_carbs")),
      maxFatG: parseOptNum(sp.get("max_fat")),
      minFiberG: parseOptNum(sp.get("min_fiber")),
      maxSodiumMg: parseOptNum(sp.get("max_sodium")),
      maxPrice: parseOptNum(sp.get("max_price")),
      dietFilter,
      allowOrderDietSwitch: sp.get("allow_diet_switch") === "true",
      mealType,
      restaurantId: sp.get("restaurant_id")?.trim() || undefined,
      restaurantQuery: sp.get("restaurant")?.trim() || undefined,
      city: sp.get("city")?.trim() || undefined,
      query: sp.get("q")?.trim() || undefined,
      limit:
        limitRaw !== null && Number.isFinite(Number(limitRaw))
          ? Math.min(40, Math.max(1, Number(limitRaw)))
          : 18,
    });

    return apiSuccess({ nutrition: data });
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * Administrator-only ingestion endpoint for verified or documented estimated nutrition rows.
 * Prevents unprivileged customers or LLM clients from modifying catalog nutritional truth.
 */
export async function POST(request: NextRequest) {
  try {
    if (!process.env.ADMIN_API_KEY?.trim()) {
      throw new DomainError(
        "ADMIN_NOT_CONFIGURED",
        "Nutrition administration endpoint requires ADMIN_API_KEY on the server",
        503
      );
    }

    const headerKey = request.headers.get("x-admin-key");
    if (!isValidAdminKey(headerKey)) {
      throw new DomainError(
        "FORBIDDEN",
        "Valid administrator credentials are required to manage nutrition records",
        403
      );
    }

    const body = await request.json();
    const saved = await upsertVerifiedDishNutrition(body);
    return apiSuccess({ dishNutrition: saved }, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
