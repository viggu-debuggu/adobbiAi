import { DietPreference } from "@twiggy/shared";
import type { AuthenticatedUser } from "./auth";
import { addCartItem } from "./commerce-service";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { DomainError } from "./errors";
import { calculateCartTotal } from "./pricing";
import { validateBudget, validateDishSafetyForUser } from "./safety";

export interface ReorderAlternative {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  cuisine: string;
  price: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  rating: number;
  reason: string;
}

export interface ReorderDishSuggestion {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  cuisine: string;
  restaurantIsOpen: boolean;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  imageUrl: string;
  lastOrderedAt: string;
  lastOrderId: string;
  lastOrderNumber: string;
  lastPricePaid: number;
  currentPrice: number;
  priceChanged: boolean;
  orderCount: number;
  totalQuantityOrdered: number;
  patternLabel: string | null;
  availableToOrder: boolean;
  unavailableReason: string | null;
  budgetWarning: string | null;
  alternatives: ReorderAlternative[];
}

export interface FrequentRestaurantSummary {
  restaurantId: string;
  restaurantName: string;
  city: string;
  cuisine: string;
  isOpen: boolean;
  orderCount: number;
  lastOrderedAt: string;
}

export interface SmartReorderOverview {
  hasOrderHistory: boolean;
  analyzedOrderCount: number;
  recurringPatternSummary: string | null;
  suggestedPrompt: string | null;
  frequentDishes: ReorderDishSuggestion[];
  frequentRestaurants: FrequentRestaurantSummary[];
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function stripVariantSuffix(name: string): string {
  return name.replace(/\s*\([^)]+\)\s*$/g, "").trim();
}

function detectOrderingPattern(dates: Date[]): {
  label: string | null;
  promptPhrase: string | null;
} {
  if (dates.length === 0) return { label: null, promptPhrase: null };
  const sortedDesc = [...dates].sort((a, b) => b.getTime() - a.getTime());
  const latest = sortedDesc[0];
  const weekday = WEEKDAY_NAMES[latest.getDay()];

  if (sortedDesc.length >= 2) {
    const weekdayHits = new Map<number, number>();
    for (const dt of sortedDesc) {
      weekdayHits.set(dt.getDay(), (weekdayHits.get(dt.getDay()) ?? 0) + 1);
    }
    const repeatedDay = [...weekdayHits.entries()].find(([, c]) => c >= 2);
    if (repeatedDay) {
      return {
        label: `Weekly (${WEEKDAY_NAMES[repeatedDay[0]]}s)`,
        promptPhrase: `ordered multiple ${WEEKDAY_NAMES[repeatedDay[0]]}s`,
      };
    }

    const spanDays =
      (sortedDesc[0].getTime() - sortedDesc[sortedDesc.length - 1].getTime()) /
      (1000 * 60 * 60 * 24);
    if (spanDays <= 14) {
      return {
        label: `Recurring (${sortedDesc.length}× recently)`,
        promptPhrase: `${sortedDesc.length} times recently`,
      };
    }
    return {
      label: `Ordered ${sortedDesc.length}×`,
      promptPhrase: `${sortedDesc.length} times previously`,
    };
  }

  return {
    label: `Last ordered ${weekday}`,
    promptPhrase: `ordered last ${weekday}`,
  };
}

export async function findSafeDishAlternatives(
  user: AuthenticatedUser,
  target: {
    dishId: string;
    name: string;
    cuisine: string;
    price: number;
    city?: string;
  },
  limit = 3
): Promise<ReorderAlternative[]> {
  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  const baseWords = stripVariantSuffix(target.name)
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const candidates = await prisma.dish.findMany({
    where: {
      id: { not: target.dishId },
      restaurant: {
        isOpen: true,
        ...(target.city ? { city: target.city } : {}),
      },
      ...(userDiet === "veg" ? { vegType: "veg" } : {}),
      ...(userDiet === "jain" ? { vegType: "veg", jainFriendly: true } : {}),
      ...(userDiet === "eggetarian" ? { vegType: { in: ["veg", "egg"] } } : {}),
    },
    include: { restaurant: true },
    orderBy: [{ rating: "desc" }],
  });

  const scored: Array<{ score: number; alt: ReorderAlternative }> = [];

  for (const cand of candidates) {
    const safety = validateDishSafetyForUser(cand, cand.restaurant, {
      diet: userDiet,
      allergens: userAllergens,
    });
    if (!safety.valid) continue;

    if (
      user.preferences?.budgetLimit != null &&
      calculateCartTotal([{ unitPrice: cand.price, quantity: 1 }]).total >
        user.preferences.budgetLimit
    ) {
      continue;
    }

    const candLower = cand.name.toLowerCase();
    const keywordMatches = baseWords.filter((w) => candLower.includes(w)).length;
    const sameCuisine = cand.restaurant.cuisine === target.cuisine;
    if (keywordMatches === 0 && !sameCuisine) continue;

    const priceDiffRatio = Math.abs(cand.price - target.price) / Math.max(1, target.price);
    const score =
      keywordMatches * 30 +
      (sameCuisine ? 20 : 0) +
      cand.rating * 4 -
      priceDiffRatio * 10;

    scored.push({
      score,
      alt: {
        dishId: cand.id,
        name: cand.name,
        restaurantId: cand.restaurantId,
        restaurantName: cand.restaurant.name,
        restaurantCity: cand.restaurant.city,
        cuisine: cand.restaurant.cuisine,
        price: cand.price,
        vegType: cand.vegType,
        jainFriendly: cand.jainFriendly,
        spiceLevel: cand.spiceLevel,
        rating: cand.rating,
        reason:
          keywordMatches > 0
            ? `Similar ${cand.restaurant.cuisine} dish from an open restaurant matching your ${userDiet} & allergen rules`
            : `Safe ${cand.restaurant.cuisine} option within budget`,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.alt);
}

/**
 * Analyzes authenticated user's actual non-cancelled PostgreSQL order history
 * to surface frequent dishes, visited restaurants, timing patterns, and safe alternatives.
 */
export async function getSmartReorderOverview(
  user: AuthenticatedUser
): Promise<SmartReorderOverview> {
  const orders = await prisma.order.findMany({
    where: {
      userId: user.id,
      status: { not: "CANCELLED" },
    },
    include: {
      restaurant: true,
      items: {
        include: {
          dish: {
            include: { restaurant: true },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  if (orders.length === 0) {
    return {
      hasOrderHistory: false,
      analyzedOrderCount: 0,
      recurringPatternSummary: null,
      suggestedPrompt: null,
      frequentDishes: [],
      frequentRestaurants: [],
    };
  }

  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  const budgetLimit = user.preferences?.budgetLimit ?? null;

  const restMap = new Map<
    string,
    {
      restaurantId: string;
      restaurantName: string;
      city: string;
      cuisine: string;
      isOpen: boolean;
      orderCount: number;
      lastOrderedAt: Date;
    }
  >();

  const dishMap = new Map<
    string,
    {
      dishId: string;
      dish: NonNullable<(typeof orders)[number]["items"][number]["dish"]>;
      orderIds: Set<string>;
      dates: Date[];
      lastOrderId: string;
      lastOrderNumber: string;
      lastOrderedAt: Date;
      lastPricePaid: number;
      totalQty: number;
    }
  >();

  for (const ord of orders) {
    const existingRest = restMap.get(ord.restaurantId);
    if (!existingRest) {
      restMap.set(ord.restaurantId, {
        restaurantId: ord.restaurant.id,
        restaurantName: ord.restaurant.name,
        city: ord.restaurant.city,
        cuisine: ord.restaurant.cuisine,
        isOpen: ord.restaurant.isOpen,
        orderCount: 1,
        lastOrderedAt: ord.createdAt,
      });
    } else {
      existingRest.orderCount += 1;
      if (ord.createdAt > existingRest.lastOrderedAt) {
        existingRest.lastOrderedAt = ord.createdAt;
      }
    }

    for (const item of ord.items) {
      const entry = dishMap.get(item.dishId);
      if (!entry) {
        dishMap.set(item.dishId, {
          dishId: item.dishId,
          dish: item.dish,
          orderIds: new Set([ord.id]),
          dates: [ord.createdAt],
          lastOrderId: ord.id,
          lastOrderNumber: ord.orderNumber,
          lastOrderedAt: ord.createdAt,
          lastPricePaid: item.unitPrice,
          totalQty: item.quantity,
        });
      } else {
        entry.orderIds.add(ord.id);
        entry.dates.push(ord.createdAt);
        entry.totalQty += item.quantity;
        if (ord.createdAt > entry.lastOrderedAt) {
          entry.lastOrderedAt = ord.createdAt;
          entry.lastOrderId = ord.id;
          entry.lastOrderNumber = ord.orderNumber;
          entry.lastPricePaid = item.unitPrice;
        }
      }
    }
  }

  const rankedDishes = [...dishMap.values()].sort(
    (a, b) =>
      b.orderIds.size - a.orderIds.size ||
      b.lastOrderedAt.getTime() - a.lastOrderedAt.getTime()
  );

  const frequentDishes: ReorderDishSuggestion[] = [];
  for (const entry of rankedDishes.slice(0, 8)) {
    const safety = validateDishSafetyForUser(
      entry.dish,
      entry.dish.restaurant,
      { diet: userDiet, allergens: userAllergens }
    );
    const projectedTotal = calculateCartTotal([
      { unitPrice: entry.dish.price, quantity: 1 },
    ]).total;
    const budgetCheck = validateBudget(projectedTotal, budgetLimit);
    const pattern = detectOrderingPattern(entry.dates);

    const alternatives = !safety.valid
      ? await findSafeDishAlternatives(user, {
          dishId: entry.dish.id,
          name: entry.dish.name,
          cuisine: entry.dish.restaurant.cuisine,
          price: entry.dish.price,
          city: entry.dish.restaurant.city,
        })
      : [];

    frequentDishes.push({
      dishId: entry.dish.id,
      dishName: entry.dish.name,
      restaurantId: entry.dish.restaurantId,
      restaurantName: entry.dish.restaurant.name,
      restaurantCity: entry.dish.restaurant.city,
      cuisine: entry.dish.restaurant.cuisine,
      restaurantIsOpen: entry.dish.restaurant.isOpen,
      vegType: entry.dish.vegType,
      jainFriendly: entry.dish.jainFriendly,
      spiceLevel: entry.dish.spiceLevel,
      imageUrl: resolveDishImageUrl(entry.dish.name, entry.dish.imageUrl),
      lastOrderedAt: entry.lastOrderedAt.toISOString(),
      lastOrderId: entry.lastOrderId,
      lastOrderNumber: entry.lastOrderNumber,
      lastPricePaid: entry.lastPricePaid,
      currentPrice: entry.dish.price,
      priceChanged: entry.dish.price !== entry.lastPricePaid,
      orderCount: entry.orderIds.size,
      totalQuantityOrdered: entry.totalQty,
      patternLabel: pattern.label,
      availableToOrder: safety.valid,
      unavailableReason: safety.valid ? null : (safety.reason ?? "Unavailable"),
      budgetWarning: budgetCheck.valid ? null : (budgetCheck.reason ?? null),
      alternatives,
    });
  }

  const frequentRestaurants: FrequentRestaurantSummary[] = [
    ...restMap.values(),
  ]
    .sort(
      (a, b) =>
        b.orderCount - a.orderCount ||
        b.lastOrderedAt.getTime() - a.lastOrderedAt.getTime()
    )
    .slice(0, 5)
    .map((r) => ({
      ...r,
      lastOrderedAt: r.lastOrderedAt.toISOString(),
    }));

  const top = frequentDishes[0] ?? null;
  const topPattern = top ? detectOrderingPattern(rankedDishes[0].dates) : null;
  const suggestedPrompt = top
    ? `You ${topPattern?.promptPhrase ?? "recently ordered"} ${top.dishName} from ${top.restaurantName}. Would you like to reorder it?`
    : null;

  return {
    hasOrderHistory: true,
    analyzedOrderCount: orders.length,
    recurringPatternSummary: top?.patternLabel ?? null,
    suggestedPrompt,
    frequentDishes,
    frequentRestaurants,
  };
}

/**
 * Adds a validated historical dish (or explicit full past order) to cart.
 * Never places an order automatically and never silently substitutes an unavailable dish.
 */
export async function executeSmartReorder(
  user: AuthenticatedUser,
  params: {
    orderId?: string;
    dishId?: string;
    quantity?: number;
    replaceCart?: boolean;
  }
) {
  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];

  if (params.orderId) {
    const order = await prisma.order.findFirst({
      where: {
        OR: [{ id: params.orderId }, { orderNumber: params.orderId }],
      },
      include: {
        restaurant: true,
        items: {
          include: {
            dish: { include: { restaurant: true } },
          },
        },
      },
    });

    if (!order) {
      throw new DomainError("ORDER_NOT_FOUND", "Past order not found", 404);
    }
    if (order.userId !== user.id) {
      throw new DomainError(
        "FORBIDDEN",
        "You do not have access to reorder another user's order",
        403
      );
    }

    const rejectedItems: Array<{
      dishId: string;
      dishName: string;
      reason: string;
      alternatives: ReorderAlternative[];
    }> = [];

    for (const item of order.items) {
      const safety = validateDishSafetyForUser(item.dish, order.restaurant, {
        diet: userDiet,
        allergens: userAllergens,
      });
      if (!safety.valid) {
        const alternatives = await findSafeDishAlternatives(user, {
          dishId: item.dish.id,
          name: item.dish.name,
          cuisine: order.restaurant.cuisine,
          price: item.dish.price,
          city: order.restaurant.city,
        });
        rejectedItems.push({
          dishId: item.dish.id,
          dishName: item.dish.name,
          reason: safety.reason ?? "Dish unavailable",
          alternatives,
        });
      }
    }

    if (rejectedItems.length > 0) {
      return {
        status: "UNAVAILABLE_WITH_ALTERNATIVES" as const,
        cart: null,
        rejectedItems,
        priceChanges: [],
        message:
          "One or more items from that past order cannot be added under current availability or dietary safety rules. Select an alternative explicitly if you'd like.",
      };
    }

    const priceChanges = order.items
      .filter((i) => i.dish.price !== i.unitPrice)
      .map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        previousPrice: i.unitPrice,
        currentPrice: i.dish.price,
      }));

    let updatedCart = null;
    for (let idx = 0; idx < order.items.length; idx++) {
      const item = order.items[idx];
      updatedCart = await addCartItem(user, {
        dishId: item.dishId,
        quantity: item.quantity,
        mode: "increment",
        replaceCart: idx === 0 ? Boolean(params.replaceCart) : false,
      });
    }

    return {
      status: "ADDED_TO_CART" as const,
      cart: updatedCart,
      rejectedItems: [],
      priceChanges,
      message: "Added eligible items from your past order to cart. Preview & confirm in chat to place.",
    };
  }

  // Reorder single dish
  const dish = await prisma.dish.findUnique({
    where: { id: params.dishId },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new DomainError(
      "DISH_NOT_FOUND",
      `Dish '${params.dishId}' not found`,
      404
    );
  }

  const safety = validateDishSafetyForUser(dish, dish.restaurant, {
    diet: userDiet,
    allergens: userAllergens,
  });

  if (!safety.valid) {
    const alternatives = await findSafeDishAlternatives(user, {
      dishId: dish.id,
      name: dish.name,
      cuisine: dish.restaurant.cuisine,
      price: dish.price,
      city: dish.restaurant.city,
    });
    return {
      status: "UNAVAILABLE_WITH_ALTERNATIVES" as const,
      cart: null,
      rejectedItems: [
        {
          dishId: dish.id,
          dishName: dish.name,
          reason: safety.reason ?? "Dish unavailable",
          alternatives,
        },
      ],
      priceChanges: [],
      message: `${dish.name} is currently unavailable or conflicts with your profile (${safety.reason}). Select an alternative explicitly below.`,
    };
  }

  const updatedCart = await addCartItem(user, {
    dishId: dish.id,
    quantity: params.quantity ?? 1,
    mode: "increment",
    replaceCart: Boolean(params.replaceCart),
  });

  return {
    status: "ADDED_TO_CART" as const,
    cart: updatedCart,
    rejectedItems: [],
    priceChanges: [],
    message: `Added ${dish.name} to cart at ₹${dish.price}. Preview & confirm in chat before ordering.`,
  };
}
