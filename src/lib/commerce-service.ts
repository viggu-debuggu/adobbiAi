import crypto from "node:crypto";
import { OrderStatus, Prisma } from "@prisma/client";
import {
  AddCartItemRequest,
  DietPreference,
  EvalTokenRequest,
  LoginRequest,
  SignupRequest,
  UpdateProfileRequest,
} from "@twiggy/shared";
import {
  AuthenticatedUser,
  formatUserResponse,
  hashPassword,
  loadAuthenticatedUserById,
  signAccessToken,
  verifyPassword,
} from "./auth";
import { ensureCatalogNutritionPopulatedIfSparse } from "./city-dish-coverage";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { DomainError } from "./errors";
import {
  calculateDeliveryETA,
  haversineDistanceKm,
  resolveCityCentroid,
} from "./eta";
import {
  aggregateCartOrOrderNutrition,
  formatDishNutrition,
  type FormattedDishNutrition,
  type NutritionAggregateSummary,
} from "./nutrition-service";
import { notifyGroupParticipantsForOrderInTx } from "./notifications";
import { emitOrderStatusEvent } from "./order-events";
import {
  applyDiscountPaiseToTotals,
  calculateCartTotal,
  calculateMaxAffordableSubtotal,
  calculateMaxAffordableUnitPrice,
} from "./pricing";
import {
  validateBudget,
  validateDishSafetyForUser,
  validateRestaurantAvailability,
} from "./safety";
import {
  computeCartSnapshotHash,
  generateConfirmationId,
  generateOrderNumber,
  hashConfirmationId,
} from "./security";

const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
const CANCELLABLE_STATUSES = new Set<OrderStatus>([
  "PLACED",
  "CONFIRMED",
  "ACCEPTED",
]);

function assertValidResult(result: {
  valid: boolean;
  code?: string;
  reason?: string;
  details?: Record<string, unknown>;
}) {
  if (!result.valid) {
    const status =
      result.code === "RESTAURANT_CLOSED"
        ? 409
        : result.code === "BUDGET_EXCEEDED"
          ? 422
          : 422;
    throw new DomainError(
      result.code ?? "SAFETY_VIOLATION",
      result.reason ?? "Operation blocked by backend safety validation",
      status,
      result.details
    );
  }
}

export async function signupUser(input: SignupRequest) {
  const normalizedEmail = input.email.toLowerCase();
  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (existing) {
    throw new DomainError(
      "EMAIL_EXISTS",
      "An account with this email already exists",
      409
    );
  }

  const passwordHash = await hashPassword(input.password);
  const fullName = input.fullName ?? input.name ?? normalizedEmail.split("@")[0];
  const budgetLimit = input.budgetLimit ?? input.budget ?? null;

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        isEvalUser: false,
        profile: {
          create: {
            fullName,
            defaultCity: input.city,
          },
        },
        preferences: {
          create: {
            diet: input.diet,
            allergens: input.allergens,
            budgetLimit,
          },
        },
        ...(input.deliveryAddress.trim().length > 0
          ? {
              addresses: {
                create: {
                  label: "Home",
                  addressLine: input.deliveryAddress.trim(),
                  city: input.city,
                  isDefault: true,
                },
              },
            }
          : {}),
      },
      select: { id: true, email: true, isEvalUser: true },
    });

    await tx.cart.create({ data: { userId: user.id } });
    return user;
  });

  const hydrated = await loadAuthenticatedUserById(created.id);
  const token = await signAccessToken({
    sub: created.id,
    email: created.email,
    isEvalUser: created.isEvalUser,
  });

  return { user: formatUserResponse(hydrated), token };
}

export async function loginUser(input: LoginRequest) {
  const normalizedEmail = input.email.toLowerCase();
  const userRecord = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      isEvalUser: true,
    },
  });

  if (!userRecord) {
    throw new DomainError("INVALID_CREDENTIALS", "Invalid email or password", 401);
  }

  const passwordMatches = await verifyPassword(
    input.password,
    userRecord.passwordHash
  );
  if (!passwordMatches) {
    throw new DomainError("INVALID_CREDENTIALS", "Invalid email or password", 401);
  }

  const hydrated = await loadAuthenticatedUserById(userRecord.id);
  const token = await signAccessToken({
    sub: userRecord.id,
    email: userRecord.email,
    isEvalUser: userRecord.isEvalUser,
  });

  return { user: formatUserResponse(hydrated), token };
}

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileRequest
) {
  const existing = await loadAuthenticatedUserById(userId);
  const targetCity =
    input.city ?? input.defaultCity ?? existing.profile?.defaultCity ?? "Bengaluru";
  const targetFullName =
    input.fullName ?? input.name ?? existing.profile?.fullName ?? "Twiggy User";
  const targetBudget =
    input.budget !== undefined
      ? input.budget
      : input.budgetLimit !== undefined
        ? input.budgetLimit
        : undefined;

  await prisma.$transaction(async (tx) => {
    await tx.userProfile.upsert({
      where: { userId },
      update: {
        fullName: targetFullName,
        defaultCity: targetCity,
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
      },
      create: {
        userId,
        fullName: targetFullName,
        defaultCity: targetCity,
        phone: input.phone ?? null,
      },
    });

    await tx.userPreference.upsert({
      where: { userId },
      update: {
        ...(input.diet !== undefined ? { diet: input.diet } : {}),
        ...(input.allergens !== undefined ? { allergens: input.allergens } : {}),
        ...(targetBudget !== undefined ? { budgetLimit: targetBudget } : {}),
        ...(input.maxSpiceLevel !== undefined
          ? { maxSpiceLevel: input.maxSpiceLevel }
          : {}),
      },
      create: {
        userId,
        diet: input.diet ?? "veg",
        allergens: input.allergens ?? [],
        budgetLimit: targetBudget ?? null,
        maxSpiceLevel: input.maxSpiceLevel ?? null,
      },
    });

    if (input.deliveryAddress !== undefined) {
      const trimmedAddress = input.deliveryAddress.trim();
      const defaultAddr = existing.addresses.find((a) => a.isDefault) ?? existing.addresses[0];
      if (trimmedAddress.length > 0) {
        if (defaultAddr) {
          await tx.address.update({
            where: { id: defaultAddr.id },
            data: {
              addressLine: trimmedAddress,
              city: targetCity,
              isDefault: true,
            },
          });
        } else {
          await tx.address.create({
            data: {
              userId,
              label: "Default",
              addressLine: trimmedAddress,
              city: targetCity,
              isDefault: true,
            },
          });
        }
      }
    }
  });

  const updated = await loadAuthenticatedUserById(userId);
  return formatUserResponse(updated);
}

export async function createEvalUserAndToken(input: EvalTokenRequest) {
  const randomId = crypto.randomUUID();
  const email = `eval-${randomId}@eval.twiggy.local`;
  const passwordHash = await hashPassword(crypto.randomBytes(24).toString("hex"));

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        isEvalUser: true,
        profile: {
          create: {
            fullName: `Eval User (${input.city})`,
            defaultCity: input.city,
          },
        },
        preferences: {
          create: {
            diet: input.diet,
            allergens: input.allergens,
            budgetLimit: input.budget ?? null,
          },
        },
        addresses: {
          create: {
            label: "Eval Delivery",
            addressLine: `${input.city} City Center`,
            city: input.city,
            isDefault: true,
          },
        },
      },
      select: { id: true, email: true, isEvalUser: true },
    });

    await tx.cart.create({ data: { userId: user.id } });
    return user;
  });

  const token = await signAccessToken(
    {
      sub: created.id,
      email: created.email,
      isEvalUser: true,
    },
    "6h"
  );

  return { token };
}

export interface RestaurantSearchFilters {
  city?: string;
  cuisine?: string;
  vegetarian?: boolean;
  minRating?: number;
  maxPrice?: number;
  maxDeliveryEta?: number;
  spiceLevel?: number;
  openOnly?: boolean;
  query?: string;
  limit?: number;
}

export async function searchRestaurants(
  filters: RestaurantSearchFilters,
  user?: AuthenticatedUser | null
) {
  const where: Prisma.RestaurantWhereInput = {};
  if (filters.city) {
    where.city = { equals: filters.city, mode: "insensitive" };
  }
  if (filters.cuisine) {
    where.cuisine = { equals: filters.cuisine, mode: "insensitive" };
  }
  if (filters.minRating != null) {
    where.rating = { gte: filters.minRating };
  }
  if (filters.openOnly) {
    where.isOpen = true;
  }

  const restaurants = await prisma.restaurant.findMany({
    where,
    include: {
      dishes: {
        include: { nutrition: true },
      },
    },
    orderBy: [{ rating: "desc" }, { id: "asc" }],
  });

  const defaultAddr =
    user?.addresses.find((a) => a.isDefault) ?? user?.addresses[0] ?? null;
  const userLat = defaultAddr?.lat ?? null;
  const userLng = defaultAddr?.lng ?? null;
  const userCity =
    defaultAddr?.city ?? user?.profile?.defaultCity ?? filters.city ?? null;

  const queryLower = filters.query?.trim().toLowerCase();

  const results = [];
  for (const r of restaurants) {
    const matchingDishes = r.dishes.filter((dish) => {
      if (filters.vegetarian && dish.vegType !== "veg") return false;
      if (filters.maxPrice != null && dish.price > filters.maxPrice) return false;
      if (filters.spiceLevel != null && dish.spiceLevel > filters.spiceLevel)
        return false;
      if (queryLower) {
        const textHit =
          r.name.toLowerCase().includes(queryLower) ||
          r.cuisine.toLowerCase().includes(queryLower) ||
          dish.name.toLowerCase().includes(queryLower);
        if (!textHit) return false;
      }
      return true;
    });

    if (matchingDishes.length === 0) continue;

    // Evaluate ETA per matching dish cleanly so max_delivery_eta is never overstated
    const dishEtas = matchingDishes.map((d) =>
      calculateDeliveryETA({
        prepMinutes: d.prepMinutes,
        restaurantLat: r.lat,
        restaurantLng: r.lng,
        restaurantCity: r.city,
        userLat,
        userLng,
        userCity,
      })
    );

    const etaMatchingDishes =
      filters.maxDeliveryEta != null
        ? matchingDishes.filter(
            (_d, idx) => dishEtas[idx].etaMinutes <= filters.maxDeliveryEta!
          )
        : matchingDishes;

    if (etaMatchingDishes.length === 0) continue;

    const validEtas = dishEtas
      .map((e) => e.etaMinutes)
      .filter((eta) =>
        filters.maxDeliveryEta != null ? eta <= filters.maxDeliveryEta : true
      );

    const minEta = Math.min(...validEtas);
    const maxEta = Math.max(...validEtas);
    const minPrice = Math.min(...etaMatchingDishes.map((d) => d.price));

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      estimatedEtaMinutes: minEta,
      etaRangeMinutes: { min: minEta, max: maxEta },
      minDishPrice: minPrice,
      matchingDishCount: etaMatchingDishes.length,
      matchingDishes: etaMatchingDishes.slice(0, 12).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
        allergensVerified: d.allergensVerified,
        prepMinutes: d.prepMinutes,
        imageUrl: resolveDishImageUrl(d.name, d.imageUrl),
        nutrition: formatDishNutrition(d.nutrition),
      })),
    });
  }

  const limit = filters.limit ?? 50;
  return results.slice(0, limit);
}

export async function getRestaurantById(
  restaurantId: string,
  user?: AuthenticatedUser | null
) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { dishes: true },
  });
  if (!restaurant) {
    throw new DomainError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant '${restaurantId}' not found`,
      404
    );
  }

  const defaultAddr =
    user?.addresses.find((a) => a.isDefault) ?? user?.addresses[0] ?? null;
  const userLat = defaultAddr?.lat ?? null;
  const userLng = defaultAddr?.lng ?? null;
  const userCity = defaultAddr?.city ?? user?.profile?.defaultCity ?? restaurant.city;

  const prepTimes = restaurant.dishes.map((d) => d.prepMinutes);
  const minPrep = prepTimes.length > 0 ? Math.min(...prepTimes) : 15;
  const maxPrep = prepTimes.length > 0 ? Math.max(...prepTimes) : 30;

  const minEta = calculateDeliveryETA({
    prepMinutes: minPrep,
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    restaurantCity: restaurant.city,
    userLat,
    userLng,
    userCity,
  });
  const maxEta = calculateDeliveryETA({
    prepMinutes: maxPrep,
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    restaurantCity: restaurant.city,
    userLat,
    userLng,
    userCity,
  });

  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    description: restaurant.description,
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    openHours: restaurant.openHours,
    isOpen: restaurant.isOpen,
    priceBand: restaurant.priceBand,
    dishCount: restaurant.dishes.length,
    estimatedEtaMinutes: minEta.etaMinutes,
    etaRangeMinutes: { min: minEta.etaMinutes, max: maxEta.etaMinutes },
  };
}

export interface MenuFilters {
  vegetarian?: boolean;
  jainOnly?: boolean;
  maxPrice?: number;
  spiceLevel?: number;
  respectProfile?: boolean;
  effectiveDiet?: DietPreference;
}

export async function getRestaurantMenu(
  restaurantId: string,
  filters: MenuFilters = {},
  user?: AuthenticatedUser | null
) {
  await ensureCatalogNutritionPopulatedIfSparse();

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: {
      dishes: {
        include: { nutrition: true },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!restaurant) {
    throw new DomainError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant '${restaurantId}' not found`,
      404
    );
  }

  const defaultAddr =
    user?.addresses.find((a) => a.isDefault) ?? user?.addresses[0] ?? null;
  const userLat = defaultAddr?.lat ?? null;
  const userLng = defaultAddr?.lng ?? null;
  const userCity = defaultAddr?.city ?? user?.profile?.defaultCity ?? restaurant.city;
  const userPrefs = user?.preferences ?? null;

  const dishes = restaurant.dishes
    .filter((dish) => {
      if (filters.vegetarian && dish.vegType !== "veg") return false;
      if (filters.jainOnly && (!dish.jainFriendly || dish.vegType !== "veg"))
        return false;
      if (filters.maxPrice != null && dish.price > filters.maxPrice) return false;
      if (filters.spiceLevel != null && dish.spiceLevel > filters.spiceLevel)
        return false;
      if (filters.respectProfile && userPrefs) {
        const safety = validateDishSafetyForUser(dish, restaurant, {
          diet: userPrefs.diet as DietPreference,
          allergens: userPrefs.allergens,
        });
        if (!safety.valid && safety.code !== "RESTAURANT_CLOSED") return false;
      }
      return true;
    })
    .map((dish) => {
      const eta = calculateDeliveryETA({
        prepMinutes: dish.prepMinutes,
        restaurantLat: restaurant.lat,
        restaurantLng: restaurant.lng,
        restaurantCity: restaurant.city,
        userLat,
        userLng,
        userCity,
      });
      const safety = userPrefs
        ? validateDishSafetyForUser(dish, restaurant, {
            diet: (filters.effectiveDiet ?? userPrefs.diet) as DietPreference,
            allergens: userPrefs.allergens,
          })
        : null;

      return {
        id: dish.id,
        restaurantId: dish.restaurantId,
        name: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        allergens: dish.allergens,
        allergensVerified: dish.allergensVerified,
        price: dish.price,
        prepMinutes: dish.prepMinutes,
        rating: dish.rating,
        imageUrl: resolveDishImageUrl(dish.name, dish.imageUrl),
        nutrition: formatDishNutrition(dish.nutrition),
        estimatedEtaMinutes: eta.etaMinutes,
        ...(safety
          ? {
              safeForProfile: safety.valid,
              safetyWarning: safety.valid ? null : safety.reason,
            }
          : {}),
      };
    });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: restaurant.description,
      lat: restaurant.lat,
      lng: restaurant.lng,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
    },
    dishes,
  };
}

export async function getUserCart(user: AuthenticatedUser) {
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      restaurant: true,
      items: {
        include: { dish: { include: { nutrition: true } } },
        orderBy: { id: "asc" },
      },
    },
  });

  if (!cart || !cart.restaurant || cart.items.length === 0) {
    return {
      cartId: cart?.id ?? null,
      restaurant: null,
      items: [],
      subtotal: 0,
      taxes: 0,
      deliveryFee: 0,
      discountAmount: 0,
      discountPaise: 0,
      total: 0,
      totalPaise: 0,
      itemCount: 0,
      etaMinutes: null,
      etaBreakdown: null,
      nutritionSummary: aggregateCartOrOrderNutrition([]),
    };
  }

  const linkedOpenGroup = cart.groupOrderId
    ? await prisma.groupOrder.findFirst({
        where: {
          id: cart.groupOrderId,
          organizerId: user.id,
          finalizedOrderId: null,
        },
        select: { discountPaise: true },
      })
    : null;

  const defaultAddr =
    user.addresses.find((a) => a.isDefault) ?? user.addresses[0] ?? null;

  const totals = calculateCartTotal(
    cart.items.map((item) => ({
      unitPrice: item.dish.price,
      quantity: item.quantity,
    }))
  );
  const discounted = applyDiscountPaiseToTotals(
    totals,
    linkedOpenGroup?.discountPaise ?? 0
  );

  const maxPrepMinutes = Math.max(
    ...cart.items.map((item) => item.dish.prepMinutes)
  );
  const etaBreakdown = calculateDeliveryETA({
    prepMinutes: maxPrepMinutes,
    restaurantLat: cart.restaurant.lat,
    restaurantLng: cart.restaurant.lng,
    restaurantCity: cart.restaurant.city,
    userLat: defaultAddr?.lat ?? null,
    userLng: defaultAddr?.lng ?? null,
    userCity: defaultAddr?.city ?? user.profile?.defaultCity ?? cart.restaurant.city,
  });

  const formattedItems = cart.items.map((item) => {
    const nutrition = formatDishNutrition(item.dish.nutrition);
    return {
      id: item.id,
      dishId: item.dish.id,
      name: item.dish.name,
      vegType: item.dish.vegType,
      jainFriendly: item.dish.jainFriendly,
      allergens: item.dish.allergens,
      unitPrice: item.dish.price,
      quantity: item.quantity,
      lineTotal: item.dish.price * item.quantity,
      prepMinutes: item.dish.prepMinutes,
      imageUrl: resolveDishImageUrl(item.dish.name, item.dish.imageUrl),
      nutrition,
    };
  });

  const nutritionSummary = aggregateCartOrOrderNutrition(
    formattedItems.map((i) => ({
      dishName: i.name,
      quantity: i.quantity,
      nutrition: i.nutrition,
    }))
  );

  return {
    cartId: cart.id,
    restaurant: {
      id: cart.restaurant.id,
      name: cart.restaurant.name,
      city: cart.restaurant.city,
      cuisine: cart.restaurant.cuisine,
      isOpen: cart.restaurant.isOpen,
      openHours: cart.restaurant.openHours,
    },
    items: formattedItems,
    subtotal: totals.subtotal,
    taxes: totals.taxes,
    deliveryFee: totals.deliveryFee,
    discountAmount: discounted.discountInr,
    discountPaise: discounted.discountPaise,
    total: discounted.finalTotalInr,
    totalPaise: discounted.finalTotalPaise,
    itemCount: totals.itemCount,
    etaMinutes: etaBreakdown.etaMinutes,
    etaBreakdown,
    nutritionSummary,
  };
}

/**
 * Simulates an add/update/remove cart mutation against an explicit inclusive
 * total budget cap (including 5% GST and delivery fees) without mutating DB.
 */
export interface OrderDietOverrideOptions {
  effectiveDiet?: DietPreference;
  confirmJainOverride?: boolean;
}

export function resolveEffectiveOrderDiet(
  profileDiet: DietPreference,
  override?: OrderDietOverrideOptions
): DietPreference {
  const requested = override?.effectiveDiet;
  if (!requested || requested === profileDiet) {
    return profileDiet;
  }
  if (profileDiet === "jain" && requested !== "jain" && !override?.confirmJainOverride) {
    throw new DomainError(
      "JAIN_ORDER_CONFLICT",
      "Your profile follows Jain dietary restrictions. Please explicitly confirm switching this order's dietary preference away from Jain before proceeding with non-Jain or non-vegetarian items.",
      409
    );
  }
  return requested;
}

export async function checkCartSpendCapForUser(
  user: AuthenticatedUser,
  input: AddCartItemRequest,
  maxTotalBudget: number,
  dietOptions?: OrderDietOverrideOptions
): Promise<void> {
  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new DomainError(
      "DISH_NOT_FOUND",
      `Dish '${input.dishId}' not found`,
      404
    );
  }

  const userDiet = resolveEffectiveOrderDiet(
    (user.preferences?.diet ?? "veg") as DietPreference,
    dietOptions
  );
  const userAllergens = user.preferences?.allergens ?? [];
  assertValidResult(
    validateDishSafetyForUser(dish, dish.restaurant, {
      diet: userDiet,
      allergens: userAllergens,
    })
  );

  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: { items: { include: { dish: true } } },
  });

  if (
    !input.replaceCart &&
    cart?.restaurantId &&
    cart.restaurantId !== dish.restaurantId &&
    cart.items.length > 0
  ) {
    throw new DomainError(
      "CART_RESTAURANT_CONFLICT",
      `Cart already contains items from restaurant ${cart.restaurantId}. Stop and ask the user for explicit confirmation before switching restaurants.`,
      409
    );
  }

  const baseLines =
    input.replaceCart || !cart || cart.restaurantId !== dish.restaurantId
      ? []
      : cart.items.map((i) => ({
          dishId: i.dishId,
          unitPrice: i.dish.price,
          quantity: i.quantity,
        }));

  const mode = input.mode ?? "increment";
  const existingIdx = baseLines.findIndex((l) => l.dishId === dish.id);

  if (mode === "remove") {
    if (existingIdx >= 0) baseLines.splice(existingIdx, 1);
  } else if (existingIdx >= 0) {
    baseLines[existingIdx] = {
      ...baseLines[existingIdx],
      quantity:
        mode === "set" ? input.quantity : baseLines[existingIdx].quantity + input.quantity,
    };
  } else {
    baseLines.push({
      dishId: dish.id,
      unitPrice: dish.price,
      quantity: input.quantity,
    });
  }

  if (baseLines.length === 0) return;

  const projectedTotals = calculateCartTotal(baseLines);
  if (projectedTotals.total > maxTotalBudget) {
    const otherSubtotal = baseLines
      .filter((l) => l.dishId !== dish.id)
      .reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
    const maxSubtotal = calculateMaxAffordableSubtotal(maxTotalBudget);
    const maxUnitPrice = calculateMaxAffordableUnitPrice(
      maxTotalBudget,
      input.quantity,
      otherSubtotal
    );
    throw new DomainError(
      "SPEND_CAP_EXCEEDED",
      `Adding "${dish.name}" (${dish.id}, ₹${dish.price} × ${input.quantity}) brings total to ₹${projectedTotals.total} (subtotal ₹${projectedTotals.subtotal} + ₹${projectedTotals.taxes} GST + ₹${projectedTotals.deliveryFee} delivery), exceeding your ₹${maxTotalBudget} maximum budget. Maximum affordable subtotal is ₹${maxSubtotal} (max ₹${maxUnitPrice} per unit for quantity ${input.quantity}). Select a cheaper dish or inform the user before changing constraints.`,
      422
    );
  }
}

export async function addCartItem(
  user: AuthenticatedUser,
  input: AddCartItemRequest,
  dietOptions?: OrderDietOverrideOptions
) {
  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new DomainError(
      "DISH_NOT_FOUND",
      `Dish '${input.dishId}' not found`,
      404
    );
  }

  const userDiet = resolveEffectiveOrderDiet(
    (user.preferences?.diet ?? "veg") as DietPreference,
    dietOptions
  );
  const userAllergens = user.preferences?.allergens ?? [];

  assertValidResult(
    validateDishSafetyForUser(dish, dish.restaurant, {
      diet: userDiet,
      allergens: userAllergens,
    })
  );

  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
      include: { items: true },
    });

    if (
      cart.restaurantId &&
      cart.restaurantId !== dish.restaurantId &&
      cart.items.length > 0
    ) {
      if (!input.replaceCart) {
        throw new DomainError(
          "CART_RESTAURANT_CONFLICT",
          `Cart already contains items from restaurant ${cart.restaurantId}. Pass replaceCart=true to switch restaurants.`,
          409
        );
      }
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    }

    if (cart.restaurantId !== dish.restaurantId || input.replaceCart) {
      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: dish.restaurantId,
          ...(input.replaceCart ? { groupOrderId: null } : {}),
        },
      });
    }

    const existingItem = await tx.cartItem.findUnique({
      where: {
        cartId_dishId: {
          cartId: cart.id,
          dishId: dish.id,
        },
      },
    });

    const mode = input.mode ?? "increment";

    if (mode === "remove") {
      if (existingItem) {
        await tx.cartItem.delete({ where: { id: existingItem.id } });
      }
      const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
      if (remaining === 0) {
        await tx.cart.update({
          where: { id: cart.id },
          data: { restaurantId: null, groupOrderId: null },
        });
      }
      return;
    }

    if (existingItem) {
      await tx.cartItem.update({
        where: { id: existingItem.id },
        data: {
          quantity:
            mode === "set" ? input.quantity : existingItem.quantity + input.quantity,
        },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId: cart.id,
          dishId: dish.id,
          quantity: input.quantity,
        },
      });
    }
  });

  return getUserCart(user);
}

export async function updateCartItemQuantity(
  user: AuthenticatedUser,
  itemId: string,
  quantity: number
) {
  const item = await prisma.cartItem.findUnique({
    where: { id: itemId },
    include: {
      cart: true,
      dish: {
        include: { restaurant: true },
      },
    },
  });

  if (!item) {
    throw new DomainError(
      "CART_ITEM_NOT_FOUND",
      `Cart item '${itemId}' not found`,
      404
    );
  }
  if (item.cart.userId !== user.id) {
    throw new DomainError(
      "FORBIDDEN",
      "Cannot modify another user's cart item",
      403
    );
  }

  if (quantity === 0) {
    return removeCartItem(user, itemId);
  }

  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  assertValidResult(
    validateDishSafetyForUser(item.dish, item.dish.restaurant, {
      diet: userDiet,
      allergens: userAllergens,
    })
  );

  await prisma.cartItem.update({
    where: { id: item.id },
    data: { quantity },
  });

  return getUserCart(user);
}

export async function removeCartItem(user: AuthenticatedUser, itemId: string) {
  const item = await prisma.cartItem.findUnique({
    where: { id: itemId },
    include: { cart: true },
  });

  if (!item) {
    throw new DomainError(
      "CART_ITEM_NOT_FOUND",
      `Cart item '${itemId}' not found`,
      404
    );
  }
  if (item.cart.userId !== user.id) {
    throw new DomainError(
      "FORBIDDEN",
      "Cannot delete another user's cart item",
      403
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.cartItem.delete({ where: { id: item.id } });
    const remaining = await tx.cartItem.count({
      where: { cartId: item.cartId },
    });
    if (remaining === 0) {
      await tx.cart.update({
        where: { id: item.cartId },
        data: { restaurantId: null, groupOrderId: null },
      });
    }
  });

  return getUserCart(user);
}

export async function clearUserCart(user: AuthenticatedUser) {
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
  });
  if (cart) {
    await prisma.$transaction([
      prisma.cartItem.deleteMany({ where: { cartId: cart.id } }),
      prisma.cart.update({
        where: { id: cart.id },
        data: { restaurantId: null, groupOrderId: null },
      }),
    ]);
  }
  return getUserCart(user);
}

async function validateCartSafetyWithGroupContext(
  tx: Prisma.TransactionClient | typeof prisma,
  cart: {
    userId: string;
    groupOrderId: string | null;
    restaurant: { id: string; name: string; isOpen: boolean };
    items: Array<{
      dishId: string;
      quantity: number;
      dish: {
        id: string;
        name: string;
        vegType: "veg" | "egg" | "nonveg";
        jainFriendly: boolean;
        allergens: string[];
        allergensVerified: boolean;
      };
    }>;
  },
  organizerDiet: DietPreference,
  organizerAllergens: string[]
) {
  const groupQtyByDish = new Map<
    string,
    Array<{
      quantity: number;
      diet: DietPreference;
      allergens: string[];
    }>
  >();

  if (cart.groupOrderId) {
    const group = await tx.groupOrder.findFirst({
      where: {
        id: cart.groupOrderId,
        organizerId: cart.userId,
        status: "FINALIZED",
      },
      include: {
        participants: {
          where: { isActive: true },
          include: { user: { include: { preferences: true } } },
        },
        items: true,
      },
    });
    if (group) {
      const partMap = new Map(group.participants.map((p) => [p.id, p]));
      for (const gi of group.items) {
        const part = partMap.get(gi.participantId);
        if (!part) continue;
        const pDiet = (part.dietPreference ??
          part.user?.preferences?.diet ??
          "veg") as DietPreference;
        const pAllergens = part.user?.preferences?.allergens ?? [];
        const list = groupQtyByDish.get(gi.dishId) ?? [];
        list.push({ quantity: gi.quantity, diet: pDiet, allergens: pAllergens });
        groupQtyByDish.set(gi.dishId, list);
      }
    }
  }

  for (const item of cart.items) {
    const allocations = groupQtyByDish.get(item.dishId) ?? [];
    let coveredQty = 0;
    for (const alloc of allocations) {
      assertValidResult(
        validateDishSafetyForUser(item.dish, cart.restaurant, {
          diet: alloc.diet,
          allergens: alloc.allergens,
        })
      );
      coveredQty += alloc.quantity;
    }

    if (item.quantity > coveredQty) {
      assertValidResult(
        validateDishSafetyForUser(item.dish, cart.restaurant, {
          diet: organizerDiet,
          allergens: organizerAllergens,
        })
      );
    }
  }
}

function resolveDeliveryAddress(
  user: AuthenticatedUser,
  overrideAddress?: string
): { addressLine: string; addressId: string | null; lat: number | null; lng: number | null; city: string } {
  const defaultAddr =
    user.addresses.find((a) => a.isDefault) ?? user.addresses[0] ?? null;
  const city = defaultAddr?.city ?? user.profile?.defaultCity ?? "Bengaluru";

  if (overrideAddress && overrideAddress.trim().length > 0) {
    return {
      addressLine: overrideAddress.trim(),
      addressId: defaultAddr?.id ?? null,
      lat: null,
      lng: null,
      city,
    };
  }

  if (defaultAddr && defaultAddr.addressLine.trim().length > 0) {
    return {
      addressLine: defaultAddr.addressLine,
      addressId: defaultAddr.id,
      lat: defaultAddr.lat,
      lng: defaultAddr.lng,
      city: defaultAddr.city,
    };
  }

  return {
    addressLine: `${city} Default Delivery Address`,
    addressId: null,
    lat: null,
    lng: null,
    city,
  };
}

export async function previewOrderForUser(
  user: AuthenticatedUser,
  deliveryAddressOverride?: string,
  dietOptions?: OrderDietOverrideOptions
) {
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      restaurant: true,
      items: {
        include: { dish: true },
        orderBy: { dishId: "asc" },
      },
    },
  });

  if (!cart || !cart.restaurant || cart.items.length === 0) {
    throw new DomainError(
      "EMPTY_CART",
      "Cannot preview order with an empty cart",
      400
    );
  }

  assertValidResult(validateRestaurantAvailability(cart.restaurant));

  const userDiet = resolveEffectiveOrderDiet(
    (user.preferences?.diet ?? "veg") as DietPreference,
    dietOptions
  );
  const userAllergens = user.preferences?.allergens ?? [];
  await validateCartSafetyWithGroupContext(
    prisma,
    {
      userId: user.id,
      groupOrderId: cart.groupOrderId,
      restaurant: cart.restaurant,
      items: cart.items,
    },
    userDiet,
    userAllergens
  );

  const linkedGroup = cart.groupOrderId
    ? await prisma.groupOrder.findFirst({
        where: {
          id: cart.groupOrderId,
          organizerId: user.id,
          finalizedOrderId: null,
        },
        select: { id: true, discountPaise: true },
      })
    : null;
  if (cart.groupOrderId && !linkedGroup) {
    throw new DomainError(
      "GROUP_ALREADY_ORDERED",
      "This group order has already been placed; group discount cannot be applied twice",
      409
    );
  }

  const totals = calculateCartTotal(
    cart.items.map((i) => ({
      unitPrice: i.dish.price,
      quantity: i.quantity,
    }))
  );
  const discounted = applyDiscountPaiseToTotals(
    totals,
    linkedGroup?.discountPaise ?? 0
  );

  const addressInfo = resolveDeliveryAddress(user, deliveryAddressOverride);
  const maxPrepMinutes = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
  const eta = calculateDeliveryETA({
    prepMinutes: maxPrepMinutes,
    restaurantLat: cart.restaurant.lat,
    restaurantLng: cart.restaurant.lng,
    restaurantCity: cart.restaurant.city,
    userLat: addressInfo.lat,
    userLng: addressInfo.lng,
    userCity: addressInfo.city,
  });

  const confirmationId = generateConfirmationId();
  const confirmationHash = hashConfirmationId(confirmationId);
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);
  const cartSnapshotHash = computeCartSnapshotHash({
    userId: user.id,
    restaurantId: cart.restaurant.id,
    deliveryAddress: addressInfo.addressLine,
    totalAmount: discounted.finalTotalInr,
    discountPaise: discounted.discountPaise,
    items: cart.items.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPrice: i.dish.price,
    })),
  });

  const budgetCheck = validateBudget(
    discounted.finalTotalInr,
    user.preferences?.budgetLimit ?? null
  );

  await prisma.orderConfirmation.create({
    data: {
      confirmationId: confirmationHash,
      userId: user.id,
      cartId: cart.id,
      addressId: addressInfo.addressId,
      cartSnapshotHash,
      subtotalAmount: totals.subtotal,
      deliveryFee: totals.deliveryFee + totals.taxes,
      totalAmount: discounted.finalTotalInr,
      etaMinutes: eta.etaMinutes,
      deliveryAddress: addressInfo.addressLine,
      requiresDoubleCheck: discounted.finalTotalInr > 2000,
      expiresAt,
    },
  });

  return {
    confirmationId,
    confirmation_id: confirmationId,
    expiresAt: expiresAt.toISOString(),
    restaurant: {
      id: cart.restaurant.id,
      name: cart.restaurant.name,
      city: cart.restaurant.city,
    },
    items: cart.items.map((i) => ({
      dishId: i.dishId,
      name: i.dish.name,
      unitPrice: i.dish.price,
      quantity: i.quantity,
      lineTotal: i.dish.price * i.quantity,
    })),
    subtotal: totals.subtotal,
    taxes: totals.taxes,
    deliveryFee: totals.deliveryFee,
    discountAmount: discounted.discountInr,
    discountPaise: discounted.discountPaise,
    total: discounted.finalTotalInr,
    totalPaise: discounted.finalTotalPaise,
    etaMinutes: eta.etaMinutes,
    deliveryAddress: addressInfo.addressLine,
    requiresDoubleCheck: discounted.finalTotalInr > 2000,
    withinBudget: budgetCheck.valid,
    budgetWarning: budgetCheck.valid ? null : budgetCheck.reason,
  };
}

export async function placeOrderForUser(
  user: AuthenticatedUser,
  confirmationIdInput?: string,
  deliveryAddressOverride?: string,
  dietOptions?: OrderDietOverrideOptions
) {
  const confirmationId = confirmationIdInput?.trim();
  if (!confirmationId) {
    throw new DomainError(
      "CONFIRMATION_REQUIRED",
      "A valid confirmation_id from preview_order is required to place an order.",
      400
    );
  }
  const confirmationHash = hashConfirmationId(confirmationId);

  const userDiet = resolveEffectiveOrderDiet(
    (user.preferences?.diet ?? "veg") as DietPreference,
    dietOptions
  );
  const userAllergens = user.preferences?.allergens ?? [];

  const createdOrder = await prisma.$transaction(async (tx) => {
    const confirmation = await tx.orderConfirmation.findUnique({
      where: { confirmationId: confirmationHash },
    });

    if (!confirmation) {
      throw new DomainError(
        "INVALID_CONFIRMATION",
        "Confirmation ID does not exist",
        404
      );
    }
    if (confirmation.userId !== user.id) {
      throw new DomainError(
        "FORBIDDEN",
        "Confirmation ID belongs to another user",
        403
      );
    }
    if (confirmation.usedAt !== null) {
      throw new DomainError(
        "CONFIRMATION_ALREADY_USED",
        "Confirmation ID has already been consumed",
        409
      );
    }

    const now = new Date();
    if (confirmation.expiresAt <= now) {
      throw new DomainError(
        "CONFIRMATION_EXPIRED",
        "Confirmation ID has expired; please generate a fresh order preview",
        410
      );
    }

    const claimed = await tx.orderConfirmation.updateMany({
      where: {
        id: confirmation.id,
        userId: user.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) {
      throw new DomainError(
        "CONFIRMATION_CONFLICT",
        "Confirmation ID could not be atomically claimed",
        409
      );
    }

    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: {
        restaurant: true,
        items: {
          include: { dish: { include: { nutrition: true } } },
          orderBy: { dishId: "asc" },
        },
      },
    });

    if (!cart || !cart.restaurant || cart.items.length === 0) {
      throw new DomainError("EMPTY_CART", "Cart is empty", 400);
    }

    assertValidResult(validateRestaurantAvailability(cart.restaurant));

    await validateCartSafetyWithGroupContext(
      tx,
      {
        userId: user.id,
        groupOrderId: cart.groupOrderId,
        restaurant: cart.restaurant,
        items: cart.items,
      },
      userDiet,
      userAllergens
    );

    const effectiveAddress =
      deliveryAddressOverride?.trim() || confirmation.deliveryAddress;

    const linkedGroup = cart.groupOrderId
      ? await tx.groupOrder.findFirst({
          where: {
            id: cart.groupOrderId,
            organizerId: user.id,
            finalizedOrderId: null,
          },
          include: {
            participants: {
              where: { isActive: true },
              include: { payments: { orderBy: { createdAt: "desc" } } },
              orderBy: { createdAt: "asc" },
            },
            items: { include: { dish: true }, orderBy: { createdAt: "asc" } },
          },
        })
      : null;

    if (cart.groupOrderId && !linkedGroup) {
      throw new DomainError(
        "GROUP_ALREADY_ORDERED",
        "This group order has already been placed; group discount cannot be applied twice",
        409
      );
    }

    const currentTotals = calculateCartTotal(
      cart.items.map((i) => ({
        unitPrice: i.dish.price,
        quantity: i.quantity,
      }))
    );
    const currentDiscounted = applyDiscountPaiseToTotals(
      currentTotals,
      linkedGroup?.discountPaise ?? 0
    );

    const currentHash = computeCartSnapshotHash({
      userId: user.id,
      restaurantId: cart.restaurant.id,
      deliveryAddress: effectiveAddress,
      totalAmount: currentDiscounted.finalTotalInr,
      discountPaise: currentDiscounted.discountPaise,
      items: cart.items.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPrice: i.dish.price,
      })),
    });

    if (currentHash !== confirmation.cartSnapshotHash) {
      throw new DomainError(
        "CART_CHANGED",
        "Cart, pricing, or delivery address changed after preview; please generate a new preview",
        409
      );
    }

    const itemSnapshots = cart.items.map((i) => ({
      dishId: i.dishId,
      dishName: i.dish.name,
      unitPrice: i.dish.price,
      quantity: i.quantity,
      nutrition: formatDishNutrition(i.dish.nutrition),
    }));
    const orderNutritionSummary = aggregateCartOrOrderNutrition(
      itemSnapshots.map((s) => ({
        dishName: s.dishName,
        quantity: s.quantity,
        nutrition: s.nutrition,
      }))
    );

    const customerName = user.profile?.fullName?.trim() || user.email;
    const receiptSnapshotJson = {
      orderDateIso: new Date().toISOString(),
      customerName,
      restaurantName: cart.restaurant.name,
      restaurantCity: cart.restaurant.city,
      restaurantCuisine: cart.restaurant.cuisine,
      deliveryAddress: effectiveAddress,
      subtotalInr: currentTotals.subtotal,
      taxesInr: currentTotals.taxes,
      deliveryFeeInr: currentTotals.deliveryFee,
      discountPaise: currentDiscounted.discountPaise,
      totalPaise: currentDiscounted.finalTotalPaise,
      totalInr: currentDiscounted.finalTotalInr,
      paymentStatus: linkedGroup
        ? linkedGroup.participants.every(
            (p) => !p.isParticipating || p.paymentStatus === "PAID"
          )
          ? "PAID"
          : linkedGroup.participants.some((p) => p.paymentStatus === "PAID")
            ? "PARTIAL"
            : "PENDING"
        : "CONFIRMED",
      paymentReference: confirmation.confirmationId.slice(0, 12).toUpperCase(),
      items: itemSnapshots.map((s) => ({
        dishId: s.dishId,
        dishName: s.dishName,
        unitPriceInr: s.unitPrice,
        quantity: s.quantity,
        lineTotalInr: s.unitPrice * s.quantity,
        nutrition: s.nutrition,
      })),
      ...(linkedGroup
        ? {
            groupOrderId: linkedGroup.id,
            groupTitle: linkedGroup.title,
            splitMode: linkedGroup.splitMode,
          }
        : {}),
    };

    const orderNumber = generateOrderNumber();
    const order = await tx.order.create({
      data: {
        orderNumber,
        confirmationId: confirmation.confirmationId,
        userId: user.id,
        restaurantId: cart.restaurant.id,
        addressId: confirmation.addressId,
        status: "PLACED",
        subtotalAmount: currentTotals.subtotal,
        deliveryFee: currentTotals.deliveryFee,
        totalAmount: currentDiscounted.finalTotalInr,
        etaMinutes: confirmation.etaMinutes,
        deliveryAddress: effectiveAddress,
        nutritionSummaryJson:
          orderNutritionSummary as unknown as Prisma.InputJsonValue,
        receiptSnapshotJson:
          receiptSnapshotJson as unknown as Prisma.InputJsonValue,
        items: {
          create: itemSnapshots.map((s) => ({
            dishId: s.dishId,
            dishName: s.dishName,
            unitPrice: s.unitPrice,
            quantity: s.quantity,
            nutritionSnapshotJson:
              s.nutrition as unknown as Prisma.InputJsonValue,
          })),
        },
        statusHistory: {
          create: {
            status: "PLACED",
            note: "Order placed after confirmation verification",
            changedBy: "user",
          },
        },
      },
      include: {
        restaurant: true,
        address: true,
        items: { include: { dish: { select: { imageUrl: true } } } },
        statusHistory: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    let notifInfo: { groupOrderId: string | null; recipientUserIds: string[] } =
      { groupOrderId: null, recipientUserIds: [] };
    if (cart.groupOrderId) {
      const claimGroup = await tx.groupOrder.updateMany({
        where: {
          id: cart.groupOrderId,
          organizerId: user.id,
          finalizedOrderId: null,
        },
        data: {
          finalizedOrderId: order.id,
          discountPaise: currentDiscounted.discountPaise,
        },
      });
      if (claimGroup.count !== 1) {
        throw new DomainError(
          "GROUP_ALREADY_ORDERED",
          "Group order has already been placed concurrently",
          409
        );
      }
      notifInfo = await notifyGroupParticipantsForOrderInTx(
        tx,
        order.id,
        "PLACED"
      );
    }
    await tx.cart.update({
      where: { id: cart.id },
      data: { restaurantId: null, groupOrderId: null },
    });

    return { order, notifInfo };
  });

  if (createdOrder.notifInfo.groupOrderId) {
    emitOrderStatusEvent({
      orderId: createdOrder.order.id,
      orderNumber: createdOrder.order.orderNumber,
      status: createdOrder.order.status,
      groupOrderId: createdOrder.notifInfo.groupOrderId,
      participantUserIds: createdOrder.notifInfo.recipientUserIds,
      updatedAt: createdOrder.order.updatedAt.toISOString(),
    });
  }

  return formatOrderResponse(createdOrder.order);
}

export async function listUserOrders(userId: string) {
  const orders = await prisma.order.findMany({
    where: { userId },
    include: {
      restaurant: true,
      address: true,
      items: { include: { dish: { select: { imageUrl: true } } } },
      statusHistory: {
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  return orders.map(formatOrderResponse);
}

async function findOwnedOrder(userId: string, idOrOrderNumber: string) {
  const order = await prisma.order.findFirst({
    where: {
      OR: [{ id: idOrOrderNumber }, { orderNumber: idOrOrderNumber }],
    },
    include: {
      restaurant: true,
      address: true,
      items: { include: { dish: { select: { imageUrl: true } } } },
      statusHistory: {
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!order) {
    throw new DomainError("ORDER_NOT_FOUND", "Order not found", 404);
  }
  if (order.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "You do not have permission to access this order",
      403
    );
  }
  return order;
}

export async function getAuthorizedOrderTrackingSnapshot(
  viewerUserId: string,
  idOrOrderNumber: string
) {
  const order = await prisma.order.findFirst({
    where: {
      OR: [{ id: idOrOrderNumber }, { orderNumber: idOrOrderNumber }],
    },
    include: {
      restaurant: true,
      address: true,
      items: { include: { dish: { select: { imageUrl: true } } } },
      statusHistory: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) {
    throw new DomainError("ORDER_NOT_FOUND", "Order not found", 404);
  }

  if (order.userId === viewerUserId) {
    return formatOrderResponse(order);
  }

  const groupMemberAccess = await prisma.groupOrder.findFirst({
    where: {
      finalizedOrderId: order.id,
      OR: [
        { organizerId: viewerUserId },
        { participants: { some: { userId: viewerUserId, isActive: true } } },
      ],
    },
    select: { id: true, title: true },
  });

  if (!groupMemberAccess) {
    throw new DomainError(
      "FORBIDDEN",
      "You do not have permission to access this order",
      403
    );
  }

  const full = formatOrderResponse(order);
  return {
    id: full.id,
    orderNumber: full.orderNumber,
    status: full.status,
    restaurant: {
      id: full.restaurant.id,
      name: full.restaurant.name,
      city: full.restaurant.city,
      cuisine: full.restaurant.cuisine,
    },
    etaMinutes: full.etaMinutes,
    cancelledAt: full.cancelledAt,
    createdAt: full.createdAt,
    updatedAt: full.updatedAt,
    statusHistory: full.statusHistory,
    groupOrderId: groupMemberAccess.id,
    groupTitle: groupMemberAccess.title,
    isGroupParticipantView: true,
  };
}

export async function getUserOrder(userId: string, idOrOrderNumber: string) {
  const order = await findOwnedOrder(userId, idOrOrderNumber);
  return formatOrderResponse(order);
}

export async function cancelUserOrder(
  userId: string,
  idOrOrderNumber: string,
  reason?: string
) {
  const existing = await findOwnedOrder(userId, idOrOrderNumber);
  if (!CANCELLABLE_STATUSES.has(existing.status)) {
    throw new DomainError(
      "ORDER_NOT_CANCELLABLE",
      `Order ${existing.orderNumber} in status '${existing.status}' cannot be cancelled`,
      409
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.orderStatusHistory.create({
      data: {
        orderId: existing.id,
        status: "CANCELLED",
        note: reason?.trim() || "Cancelled by customer",
        changedBy: "user",
      },
    });

    const updatedOrder = await tx.order.update({
      where: { id: existing.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
      include: {
        restaurant: true,
        address: true,
        items: { include: { dish: { select: { imageUrl: true } } } },
        statusHistory: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    const notifInfo = await notifyGroupParticipantsForOrderInTx(
      tx,
      existing.id,
      "CANCELLED"
    );

    return { updatedOrder, notifInfo };
  });

  if (result.notifInfo.groupOrderId) {
    emitOrderStatusEvent({
      orderId: result.updatedOrder.id,
      orderNumber: result.updatedOrder.orderNumber,
      status: result.updatedOrder.status,
      groupOrderId: result.notifInfo.groupOrderId,
      participantUserIds: result.notifInfo.recipientUserIds,
      updatedAt: result.updatedOrder.updatedAt.toISOString(),
    });
  }

  return formatOrderResponse(result.updatedOrder);
}

export function formatOrderResponse(
  order: Prisma.OrderGetPayload<{
    include: {
      restaurant: true;
      items: true;
      statusHistory: true;
    };
  }> & {
    address?: { lat: number | null; lng: number | null; city: string } | null;
  }
) {
  const receiptSnap =
    order.receiptSnapshotJson && typeof order.receiptSnapshotJson === "object"
      ? (order.receiptSnapshotJson as {
          taxesInr?: number;
          discountPaise?: number;
          totalPaise?: number;
        })
      : null;

  const taxes =
    receiptSnap?.taxesInr != null
      ? receiptSnap.taxesInr
      : Math.max(0, order.totalAmount - order.subtotalAmount - order.deliveryFee);
  const discountPaise = Math.max(0, receiptSnap?.discountPaise ?? 0);
  const totalPaise =
    receiptSnap?.totalPaise != null
      ? receiptSnap.totalPaise
      : order.totalAmount * 100;
  const restPoint = { lat: order.restaurant.lat, lng: order.restaurant.lng };
  const hasAddressCoords =
    order.address?.lat != null &&
    order.address?.lng != null &&
    Number.isFinite(order.address.lat) &&
    Number.isFinite(order.address.lng);
  const fallbackPoint = resolveCityCentroid(
    order.address?.city ?? order.restaurant.city
  ) ?? restPoint;
  const destPoint = hasAddressCoords
    ? { lat: order.address!.lat!, lng: order.address!.lng! }
    : fallbackPoint;
  const distanceKm = haversineDistanceKm(restPoint, destPoint);

  const formattedItems = order.items.map((i) => {
    const snap =
      i.nutritionSnapshotJson && typeof i.nutritionSnapshotJson === "object"
        ? (i.nutritionSnapshotJson as unknown as FormattedDishNutrition)
        : formatDishNutrition(null);
    const maybeDish = (i as { dish?: { imageUrl?: string | null } | null }).dish;
    return {
      id: i.id,
      dishId: i.dishId,
      name: i.dishName,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.unitPrice * i.quantity,
      imageUrl: resolveDishImageUrl(i.dishName, maybeDish?.imageUrl),
      nutritionSnapshot: snap,
    };
  });

  const nutritionSummary: NutritionAggregateSummary =
    order.nutritionSummaryJson && typeof order.nutritionSummaryJson === "object"
      ? (order.nutritionSummaryJson as unknown as NutritionAggregateSummary)
      : aggregateCartOrOrderNutrition(
          formattedItems.map((i) => ({
            dishName: i.name,
            quantity: i.quantity,
            nutrition: i.nutritionSnapshot,
          }))
        );

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    confirmationId: order.confirmationId,
    status: order.status,
    restaurant: {
      id: order.restaurant.id,
      name: order.restaurant.name,
      city: order.restaurant.city,
      cuisine: order.restaurant.cuisine,
      lat: order.restaurant.lat,
      lng: order.restaurant.lng,
    },
    deliveryCoordinates: {
      lat: destPoint.lat,
      lng: destPoint.lng,
      distanceKm,
      usedFallback: !hasAddressCoords,
    },
    items: formattedItems,
    nutritionSummary,
    subtotal: order.subtotalAmount,
    taxes,
    deliveryFee: order.deliveryFee,
    discountAmount: Math.round(discountPaise / 100),
    discountPaise,
    total: order.totalAmount,
    totalPaise,
    etaMinutes: order.etaMinutes,
    deliveryAddress: order.deliveryAddress,
    cancelledAt: order.cancelledAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    statusHistory: order.statusHistory.map((h) => ({
      id: h.id,
      status: h.status,
      note: h.note,
      changedBy: h.changedBy,
      createdAt: h.createdAt,
    })),
  };
}
