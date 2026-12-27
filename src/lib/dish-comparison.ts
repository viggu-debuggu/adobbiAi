import { DietPreference } from "@twiggy/shared";
import type { AuthenticatedUser } from "./auth";
import { ensureCatalogNutritionPopulatedIfSparse } from "./city-dish-coverage";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { DomainError } from "./errors";
import {
  formatDishNutrition,
  type FormattedDishNutrition,
} from "./nutrition-service";
import { calculateCartTotal } from "./pricing";
import {
  validateAllergens,
  validateDiet,
  validateJainEligibility,
  validateRestaurantAvailability,
} from "./safety";

export interface DishComparisonEntry {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  restaurantIsOpen: boolean;
  cuisine: string;
  price: number;
  estimatedOrderTotal: number;
  prepMinutes: number;
  spiceLevel: number;
  rating: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
  imageUrl: string;
  allergensVerified: boolean;
  dietCompatible: boolean;
  allergenSafe: boolean;
  withinBudget: boolean;
  eligibleForCart: boolean;
  safetyReasons: string[];
  nutrition: FormattedDishNutrition;
}

export interface DishComparisonResult {
  comparedCount: number;
  budgetCapApplied: number | null;
  servingSizeNote: string | null;
  dishes: DishComparisonEntry[];
  missingQueries: string[];
  recommendedDishId: string | null;
  summary: string;
}

/**
 * Compares 2 to 3 real dishes from PostgreSQL using authenticated dietary,
 * allergen, opening, budget, and optional verified nutrition attributes.
 * Never invents missing values or dishes.
 */
export async function compareDishesForUser(
  user: AuthenticatedUser,
  input: {
    dishIds?: string[];
    queries?: string[];
    maxPrice?: number;
  }
): Promise<DishComparisonResult> {
  await ensureCatalogNutritionPopulatedIfSparse();

  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  const city = user.profile?.defaultCity ?? "Bengaluru";
  const effectiveMaxPrice =
    input.maxPrice ?? user.preferences?.budgetLimit ?? null;

  const foundDishes = [];
  const seenIds = new Set<string>();
  const missingQueries: string[] = [];

  if (input.dishIds && input.dishIds.length > 0) {
    if (input.dishIds.length > 3) {
      throw new DomainError(
        "TOO_MANY_DISHES",
        "You can compare at most 3 dishes at once",
        400
      );
    }
    const rows = await prisma.dish.findMany({
      where: { id: { in: input.dishIds } },
      include: { restaurant: true, nutrition: true },
    });
    const rowById = new Map(rows.map((r) => [r.id, r]));
    for (const id of input.dishIds) {
      const match = rowById.get(id);
      if (match && !seenIds.has(match.id)) {
        foundDishes.push(match);
        seenIds.add(match.id);
      } else if (!match) {
        missingQueries.push(id);
      }
    }
  }

  if (input.queries && input.queries.length > 0 && foundDishes.length < 3) {
    for (const rawQuery of input.queries.slice(0, 3)) {
      if (foundDishes.length >= 3) break;
      const q = rawQuery.trim();
      if (!q) continue;

      const candidates = await prisma.dish.findMany({
        where: {
          name: { contains: q, mode: "insensitive" },
          ...(effectiveMaxPrice != null
            ? { price: { lte: effectiveMaxPrice } }
            : {}),
        },
        include: { restaurant: true, nutrition: true },
        orderBy: [{ rating: "desc" }, { price: "asc" }],
        take: 25,
      });

      // Prefer user's city & open restaurant & dietary compatibility
      const ranked = candidates
        .filter((c) => !seenIds.has(c.id))
        .sort((a, b) => {
          const aCity = a.restaurant.city === city ? 1 : 0;
          const bCity = b.restaurant.city === city ? 1 : 0;
          if (aCity !== bCity) return bCity - aCity;

          const aOpen = a.restaurant.isOpen ? 1 : 0;
          const bOpen = b.restaurant.isOpen ? 1 : 0;
          if (aOpen !== bOpen) return bOpen - aOpen;

          const aSafe =
            validateDiet(a, userDiet).valid &&
            validateJainEligibility(a, userDiet).valid &&
            validateAllergens(a, userAllergens).valid
              ? 1
              : 0;
          const bSafe =
            validateDiet(b, userDiet).valid &&
            validateJainEligibility(b, userDiet).valid &&
            validateAllergens(b, userAllergens).valid
              ? 1
              : 0;
          return bSafe - aSafe;
        });

      if (ranked.length > 0) {
        foundDishes.push(ranked[0]);
        seenIds.add(ranked[0].id);
      } else {
        missingQueries.push(q);
      }
    }
  }

  const comparisons: DishComparisonEntry[] = foundDishes
    .slice(0, 3)
    .map((dish) => {
      const openRes = validateRestaurantAvailability(dish.restaurant);
      const dietRes = validateDiet(dish, userDiet);
      const jainRes = validateJainEligibility(dish, userDiet);
      const allergenRes = validateAllergens(dish, userAllergens);

      const dietCompatible = dietRes.valid && jainRes.valid;
      const allergenSafe = allergenRes.valid;
      const withinBudget =
        effectiveMaxPrice == null || dish.price <= effectiveMaxPrice;

      const reasons: string[] = [];
      if (!openRes.valid && openRes.reason) reasons.push(openRes.reason);
      if (!dietRes.valid && dietRes.reason) reasons.push(dietRes.reason);
      if (!jainRes.valid && jainRes.reason) reasons.push(jainRes.reason);
      if (!allergenRes.valid && allergenRes.reason) reasons.push(allergenRes.reason);
      if (!withinBudget) {
        reasons.push(`Dish price ₹${dish.price} exceeds ₹${effectiveMaxPrice}`);
      }

      const estimatedOrderTotal = calculateCartTotal([
        { unitPrice: dish.price, quantity: 1 },
      ]).total;

      return {
        dishId: dish.id,
        name: dish.name,
        restaurantId: dish.restaurantId,
        restaurantName: dish.restaurant.name,
        restaurantCity: dish.restaurant.city,
        restaurantIsOpen: dish.restaurant.isOpen,
        cuisine: dish.restaurant.cuisine,
        price: dish.price,
        estimatedOrderTotal,
        prepMinutes: dish.prepMinutes,
        spiceLevel: dish.spiceLevel,
        rating: dish.rating,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
        imageUrl: resolveDishImageUrl(dish.name, dish.imageUrl),
        allergensVerified: dish.allergensVerified,
        dietCompatible,
        allergenSafe,
        withinBudget,
        eligibleForCart:
          openRes.valid && dietCompatible && allergenSafe && withinBudget,
        safetyReasons: reasons,
        nutrition: formatDishNutrition(dish.nutrition),
      };
    });

  const eligible = comparisons
    .filter((c) => c.eligibleForCart)
    .sort((a, b) => a.price - b.price || b.rating - a.rating);

  const recommended = eligible[0] ?? null;

  const distinctServingSizes = [
    ...new Set(
      comparisons
        .filter((c) => c.nutrition.available && c.nutrition.servingSize)
        .map((c) => c.nutrition.servingSize!.trim().toLowerCase())
    ),
  ];
  const anyMissingNutrition = comparisons.some((c) => !c.nutrition.available);
  const noteParts: string[] = [];
  if (distinctServingSizes.length > 1) {
    noteParts.push(
      "Serving sizes differ across compared dishes — check each dish's serving size before comparing per-serving nutrients."
    );
  }
  if (anyMissingNutrition && comparisons.some((c) => c.nutrition.available)) {
    noteParts.push(
      "One or more compared dishes lack verified nutrition/serving size data ('Nutrition information unavailable.')."
    );
  }
  const servingSizeNote = noteParts.length > 0 ? noteParts.join(" ") : null;

  const summary =
    comparisons.length === 0
      ? "No matching dishes found in the catalog for that comparison."
      : recommended
        ? `Recommended: ${recommended.name} from ${recommended.restaurantName} (₹${recommended.price}, ${recommended.prepMinutes} min prep, rating ${recommended.rating}) satisfies your ${userDiet} & allergen rules.`
        : "Compared dishes are currently unavailable or conflict with your dietary, allergen, opening, or budget constraints.";

  return {
    comparedCount: comparisons.length,
    budgetCapApplied: effectiveMaxPrice,
    servingSizeNote,
    dishes: comparisons,
    missingQueries,
    recommendedDishId: recommended?.dishId ?? null,
    summary,
  };
}
