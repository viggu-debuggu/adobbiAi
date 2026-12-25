import { DietPreference } from "@twiggy/shared";
import type { AuthenticatedUser } from "./auth";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { DomainError } from "./errors";
import { validateDishSafetyForUser } from "./safety";

export interface TasteCuisinePreference {
  cuisine: string;
  orderCount: number;
  score: number;
}

export interface TasteDishSummary {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  price: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  imageUrl: string;
  sentiment: "LIKE" | "DISLIKE" | null;
  isFavorite: boolean;
  available: boolean;
}

export interface TasteRecommendation {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  price: number;
  spiceLevel: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  imageUrl: string;
  matchReason: string;
}

export interface TasteProfileOverview {
  userId: string;
  hasLearnedData: boolean;
  analyzedOrdersSinceReset: number;
  tasteResetAt: string | null;
  preferredCuisines: TasteCuisinePreference[];
  preferredSpiceLevel: number | null;
  favoriteCategories: string[];
  frequentRestaurants: Array<{
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    visitCount: number;
  }>;
  likedDishes: TasteDishSummary[];
  dislikedDishes: TasteDishSummary[];
  favoriteDishes: TasteDishSummary[];
  personalizedSummary: string;
  recommendations: TasteRecommendation[];
}

function deriveCategoryTag(dishName: string): string {
  const base = dishName.replace(/\s*\([^)]+\)\s*$/g, "").trim();
  const lower = base.toLowerCase();
  if (/dosa|idli|vada|upma/.test(lower)) return "South Indian Tiffin";
  if (/biryani|pulao/.test(lower)) return "Rice & Biryani";
  if (/paneer|dal|chole/.test(lower)) return "Curries & Gravies";
  if (/noodle|manchurian|momos/.test(lower)) return "Indo-Chinese";
  if (/bhel|pav|puri|samosa/.test(lower)) return "Street Snacks";
  if (/salad|bowl|quinoa|soup/.test(lower)) return "Healthy Bowls";
  if (/brownie|jamun|rasmalai|custard|chikki/.test(lower)) return "Desserts";
  if (/prawn|crab|fish/.test(lower)) return "Coastal & Seafood";
  return base;
}

export async function getUserTasteProfile(
  user: AuthenticatedUser
): Promise<TasteProfileOverview> {
  const resetAt = user.preferences?.tasteResetAt ?? null;
  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  const city = user.profile?.defaultCity ?? "Bengaluru";

  const [orders, feedbacks, dishReviews, restaurantReviews] = await Promise.all([
    prisma.order.findMany({
      where: {
        userId: user.id,
        status: { not: "CANCELLED" },
        ...(resetAt ? { createdAt: { gte: resetAt } } : {}),
      },
      include: {
        restaurant: true,
        items: {
          include: {
            dish: { include: { restaurant: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.dishFeedback.findMany({
      where: { userId: user.id },
      include: {
        dish: { include: { restaurant: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.dishReview.findMany({
      where: {
        userId: user.id,
        ...(resetAt ? { updatedAt: { gte: resetAt } } : {}),
      },
      include: {
        dish: { include: { restaurant: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.restaurantReview.findMany({
      where: {
        userId: user.id,
        ...(resetAt ? { updatedAt: { gte: resetAt } } : {}),
      },
      include: { restaurant: true },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const cuisineScoreMap = new Map<string, { orders: Set<string>; score: number }>();
  const restMap = new Map<
    string,
    { restaurantId: string; restaurantName: string; cuisine: string; count: number }
  >();
  const categoryCountMap = new Map<string, number>();
  const spiceSamples: number[] = [];

  for (const ord of orders) {
    const restEntry = restMap.get(ord.restaurantId);
    if (!restEntry) {
      restMap.set(ord.restaurantId, {
        restaurantId: ord.restaurant.id,
        restaurantName: ord.restaurant.name,
        cuisine: ord.restaurant.cuisine,
        count: 1,
      });
    } else {
      restEntry.count += 1;
    }

    const cuisineEntry = cuisineScoreMap.get(ord.restaurant.cuisine) ?? {
      orders: new Set<string>(),
      score: 0,
    };
    cuisineEntry.orders.add(ord.id);
    cuisineEntry.score += 2;
    cuisineScoreMap.set(ord.restaurant.cuisine, cuisineEntry);

    for (const item of ord.items) {
      spiceSamples.push(item.dish.spiceLevel);
      const cat = deriveCategoryTag(item.dish.name);
      categoryCountMap.set(cat, (categoryCountMap.get(cat) ?? 0) + item.quantity);
    }
  }

  const dislikedIds = new Set<string>();
  const likedDishes: TasteDishSummary[] = [];
  const dislikedDishes: TasteDishSummary[] = [];
  const favoriteDishes: TasteDishSummary[] = [];

  for (const fb of feedbacks) {
    const available = validateDishSafetyForUser(fb.dish, fb.dish.restaurant, {
      diet: userDiet,
      allergens: userAllergens,
    }).valid;

    const summary: TasteDishSummary = {
      dishId: fb.dish.id,
      dishName: fb.dish.name,
      restaurantId: fb.dish.restaurantId,
      restaurantName: fb.dish.restaurant.name,
      cuisine: fb.dish.restaurant.cuisine,
      price: fb.dish.price,
      vegType: fb.dish.vegType,
      jainFriendly: fb.dish.jainFriendly,
      spiceLevel: fb.dish.spiceLevel,
      imageUrl: resolveDishImageUrl(fb.dish.name, fb.dish.imageUrl),
      sentiment: fb.sentiment,
      isFavorite: fb.isFavorite,
      available,
    };

    if (fb.sentiment === "DISLIKE") {
      dislikedIds.add(fb.dishId);
      dislikedDishes.push(summary);
    } else {
      if (fb.sentiment === "LIKE") {
        likedDishes.push(summary);
        spiceSamples.push(fb.dish.spiceLevel);
        const ce = cuisineScoreMap.get(fb.dish.restaurant.cuisine) ?? {
          orders: new Set<string>(),
          score: 0,
        };
        ce.score += 3;
        cuisineScoreMap.set(fb.dish.restaurant.cuisine, ce);
      }
      if (fb.isFavorite) {
        favoriteDishes.push(summary);
        const ce = cuisineScoreMap.get(fb.dish.restaurant.cuisine) ?? {
          orders: new Set<string>(),
          score: 0,
        };
        ce.score += 2;
        cuisineScoreMap.set(fb.dish.restaurant.cuisine, ce);
      }
    }
  }

  const explicitFeedbackIds = new Set(feedbacks.map((f) => f.dishId));
  const seenRatedDishes = new Set<string>();
  for (const dr of dishReviews) {
    // Explicit DishFeedback or UserPreference always overrides inferred review sentiment
    if (explicitFeedbackIds.has(dr.dishId) || seenRatedDishes.has(dr.dishId)) {
      continue;
    }
    seenRatedDishes.add(dr.dishId);

    const available = validateDishSafetyForUser(dr.dish, dr.dish.restaurant, {
      diet: userDiet,
      allergens: userAllergens,
    }).valid;

    const summary: TasteDishSummary = {
      dishId: dr.dish.id,
      dishName: dr.dish.name,
      restaurantId: dr.dish.restaurantId,
      restaurantName: dr.dish.restaurant.name,
      cuisine: dr.dish.restaurant.cuisine,
      price: dr.dish.price,
      vegType: dr.dish.vegType,
      jainFriendly: dr.dish.jainFriendly,
      spiceLevel: dr.dish.spiceLevel,
      imageUrl: resolveDishImageUrl(dr.dish.name, dr.dish.imageUrl),
      sentiment: dr.rating >= 4 ? "LIKE" : dr.rating <= 2 ? "DISLIKE" : null,
      isFavorite: false,
      available,
    };

    if (dr.rating <= 2) {
      dislikedIds.add(dr.dishId);
      dislikedDishes.push(summary);
    } else if (dr.rating >= 4) {
      likedDishes.push(summary);
      spiceSamples.push(dr.dish.spiceLevel);
      const ce = cuisineScoreMap.get(dr.dish.restaurant.cuisine) ?? {
        orders: new Set<string>(),
        score: 0,
      };
      ce.score += dr.rating - 1;
      cuisineScoreMap.set(dr.dish.restaurant.cuisine, ce);
      const cat = deriveCategoryTag(dr.dish.name);
      categoryCountMap.set(cat, (categoryCountMap.get(cat) ?? 0) + 1);
    }
  }

  for (const rr of restaurantReviews) {
    if (rr.overallRating >= 4) {
      const ce = cuisineScoreMap.get(rr.restaurant.cuisine) ?? {
        orders: new Set<string>(),
        score: 0,
      };
      ce.score += 2;
      cuisineScoreMap.set(rr.restaurant.cuisine, ce);
    }
  }

  const preferredCuisines: TasteCuisinePreference[] = [
    ...cuisineScoreMap.entries(),
  ]
    .map(([cuisine, val]) => ({
      cuisine,
      orderCount: val.orders.size,
      score: val.score,
    }))
    .sort((a, b) => b.score - a.score);

  const avgSpice =
    spiceSamples.length > 0
      ? Number(
          (
            spiceSamples.reduce((a, b) => a + b, 0) / spiceSamples.length
          ).toFixed(1)
        )
      : null;

  // Explicit user maxSpiceLevel ALWAYS takes precedence over learned spice level
  const effectiveSpiceTarget =
    user.preferences?.maxSpiceLevel != null && avgSpice != null
      ? Math.min(avgSpice, user.preferences.maxSpiceLevel)
      : (avgSpice ?? user.preferences?.maxSpiceLevel ?? null);

  const favoriteCategories = [...categoryCountMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([cat]) => cat);

  const frequentRestaurants = [...restMap.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map((r) => ({
      restaurantId: r.restaurantId,
      restaurantName: r.restaurantName,
      cuisine: r.cuisine,
      visitCount: r.count,
    }));

  const hasLearnedData =
    orders.length > 0 ||
    feedbacks.length > 0 ||
    dishReviews.length > 0 ||
    restaurantReviews.length > 0;

  // Generate grounded personalized recommendations from open restaurants in user's city
  const topCuisineNames = preferredCuisines.slice(0, 2).map((c) => c.cuisine);
  const candidates = await prisma.dish.findMany({
    where: {
      id: { notIn: [...dislikedIds] },
      restaurant: { isOpen: true, city },
      ...(userDiet === "veg" ? { vegType: "veg" } : {}),
      ...(userDiet === "jain" ? { vegType: "veg", jainFriendly: true } : {}),
      ...(userDiet === "eggetarian"
        ? { vegType: { in: ["veg", "egg"] } }
        : {}),
      ...(user.preferences?.maxSpiceLevel != null
        ? { spiceLevel: { lte: user.preferences.maxSpiceLevel } }
        : {}),
    },
    include: { restaurant: true },
    orderBy: [{ rating: "desc" }],
    take: 80,
  });

  const scoredRecs = candidates
    .filter(
      (d) =>
        validateDishSafetyForUser(d, d.restaurant, {
          diet: userDiet,
          allergens: userAllergens,
        }).valid
    )
    .map((d) => {
      const cuisineIdx = topCuisineNames.indexOf(d.restaurant.cuisine);
      const cuisineBonus =
        cuisineIdx === 0 ? 30 : cuisineIdx === 1 ? 18 : 0;
      const spiceBonus =
        effectiveSpiceTarget != null
          ? Math.max(0, 10 - Math.abs(d.spiceLevel - effectiveSpiceTarget) * 3)
          : 0;
      return {
        score: cuisineBonus + spiceBonus + d.rating * 3,
        dish: d,
        matchedCuisine: cuisineIdx >= 0,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const recommendations: TasteRecommendation[] = scoredRecs.map(
    ({ dish, matchedCuisine }) => ({
      dishId: dish.id,
      dishName: dish.name,
      restaurantId: dish.restaurantId,
      restaurantName: dish.restaurant.name,
      cuisine: dish.restaurant.cuisine,
      price: dish.price,
      spiceLevel: dish.spiceLevel,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      imageUrl: resolveDishImageUrl(dish.name, dish.imageUrl),
      matchReason: matchedCuisine
        ? `Matches your frequent ${dish.restaurant.cuisine} preference & ${userDiet} safety rules`
        : `Top-rated safe ${dish.restaurant.cuisine} match in ${city}`,
    })
  );

  const personalizedSummary = hasLearnedData
    ? preferredCuisines.length > 0
      ? `Based on ${orders.length} order(s) and your feedback, you tend to choose ${preferredCuisines[0].cuisine}${effectiveSpiceTarget != null ? ` (avg spice ${effectiveSpiceTarget}/5)` : ""}.`
      : `Based on your saved feedback (${likedDishes.length} likes, ${favoriteDishes.length} favorites).`
    : "No order or feedback history yet. Order a meal or like dishes to build your personal taste profile.";

  return {
    userId: user.id,
    hasLearnedData,
    analyzedOrdersSinceReset: orders.length,
    tasteResetAt: resetAt ? resetAt.toISOString() : null,
    preferredCuisines,
    preferredSpiceLevel: avgSpice,
    favoriteCategories,
    frequentRestaurants,
    likedDishes,
    dislikedDishes,
    favoriteDishes,
    personalizedSummary,
    recommendations,
  };
}

export async function recordDishFeedback(
  user: AuthenticatedUser,
  input: {
    dishId: string;
    action:
      | "LIKE"
      | "DISLIKE"
      | "CLEAR_SENTIMENT"
      | "FAVORITE"
      | "UNFAVORITE";
  }
) {
  const dish = await prisma.dish.findUnique({ where: { id: input.dishId } });
  if (!dish) {
    throw new DomainError(
      "DISH_NOT_FOUND",
      `Dish '${input.dishId}' not found`,
      404
    );
  }

  const existing = await prisma.dishFeedback.findUnique({
    where: {
      userId_dishId: {
        userId: user.id,
        dishId: dish.id,
      },
    },
  });

  let nextSentiment = existing?.sentiment ?? null;
  let nextFavorite = existing?.isFavorite ?? false;

  if (input.action === "LIKE") {
    nextSentiment = "LIKE";
  } else if (input.action === "DISLIKE") {
    nextSentiment = "DISLIKE";
    nextFavorite = false;
  } else if (input.action === "CLEAR_SENTIMENT") {
    nextSentiment = null;
  } else if (input.action === "FAVORITE") {
    nextFavorite = true;
    if (nextSentiment === "DISLIKE") nextSentiment = "LIKE";
  } else if (input.action === "UNFAVORITE") {
    nextFavorite = false;
  }

  if (nextSentiment === null && !nextFavorite) {
    if (existing) {
      await prisma.dishFeedback.delete({ where: { id: existing.id } });
    }
  } else {
    await prisma.dishFeedback.upsert({
      where: {
        userId_dishId: {
          userId: user.id,
          dishId: dish.id,
        },
      },
      update: {
        sentiment: nextSentiment,
        isFavorite: nextFavorite,
      },
      create: {
        userId: user.id,
        dishId: dish.id,
        sentiment: nextSentiment,
        isFavorite: nextFavorite,
      },
    });
  }

  return getUserTasteProfile(user);
}

export async function resetUserTasteProfile(user: AuthenticatedUser) {
  const now = new Date();
  await prisma.$transaction([
    prisma.dishFeedback.deleteMany({ where: { userId: user.id } }),
    prisma.userPreference.updateMany({
      where: { userId: user.id },
      data: { tasteResetAt: now },
    }),
  ]);

  const refreshedUser: AuthenticatedUser = {
    ...user,
    preferences: user.preferences
      ? { ...user.preferences, tasteResetAt: now }
      : null,
  };
  return getUserTasteProfile(refreshedUser);
}
