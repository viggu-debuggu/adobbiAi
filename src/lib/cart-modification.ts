import { DietPreference } from "@twiggy/shared";
import { z } from "zod";
import type { AuthenticatedUser } from "./auth";
import {
  getUserCart,
  resolveEffectiveOrderDiet,
} from "./commerce-service";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { DomainError } from "./errors";
import {
  aggregateCartOrOrderNutrition,
  formatDishNutrition,
  type FormattedDishNutrition,
  type NutritionAggregateSummary,
} from "./nutrition-service";
import { calculateCartTotal } from "./pricing";
import {
  validateAllergens,
  validateDiet,
  validateJainEligibility,
  validateRestaurantAvailability,
} from "./safety";

export const CartModifyRequestSchema = z.object({
  action: z.enum(["preview", "confirm"]),
  sourceDishId: z.string().trim().min(1).optional(),
  sourceQuery: z.string().trim().min(1).optional(),
  targetDishId: z.string().trim().min(1).optional(),
  targetQuery: z.string().trim().min(1).optional(),
  targetQuantity: z.number().int().min(1).max(50).optional(),
  requestedOrderDiet: z
    .enum(["veg", "jain", "eggetarian", "nonveg"])
    .nullable()
    .optional(),
  confirmJainOverride: z.boolean().optional().default(false),
  confirmRestaurantSwitch: z.boolean().optional().default(false),
  minProteinG: z.number().min(0).max(500).optional(),
  maxCalories: z.number().min(1).max(5000).optional(),
  removeOnly: z.boolean().optional().default(false),
});

export type CartModifyRequest = z.infer<typeof CartModifyRequestSchema>;

export interface CartModificationPreviewResult {
  requiresConfirmation: true;
  actionType: "replace_item" | "remove_item" | "switch_diet_order";
  sourceItem: {
    cartItemId: string;
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    vegType: "veg" | "egg" | "nonveg";
    imageUrl: string;
    nutrition: FormattedDishNutrition;
  } | null;
  targetDish: {
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    restaurantCity: string;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    allergens: string[];
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    imageUrl: string;
    nutrition: FormattedDishNutrition;
  } | null;
  restaurantChanged: boolean;
  requiresRestaurantSwitchConfirmation: boolean;
  crossRestaurantAlternatives: Array<{
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    restaurantCity: string;
    price: number;
    vegType: "veg" | "egg" | "nonveg";
    imageUrl: string;
    calories: number | null;
    proteinG: number | null;
  }>;
  requestedOrderDiet: DietPreference | null;
  effectiveDiet: DietPreference;
  pricing: {
    previousSubtotal: number;
    previousTotal: number;
    newSubtotal: number;
    newTaxes: number;
    newDeliveryFee: number;
    newTotal: number;
    priceDelta: number;
  };
  nutritionDelta: {
    caloriesDelta: number | null;
    proteinDelta: number | null;
    carbsDelta: number | null;
    fatDelta: number | null;
    previousSummary: NutritionAggregateSummary;
    projectedSummary: NutritionAggregateSummary;
  };
  summaryMessage: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function resolveDelta(after: number | null, before: number | null): number | null {
  if (after == null || before == null) return null;
  return round2(after - before);
}

/**
 * Generates an authoritative replacement/modification preview WITHOUT mutating
 * the user's cart. Strictly enforces restaurant availability, dietary conflict rules
 * (Jain override requires explicit confirmation), allergens, and price/nutrition math.
 */
export async function previewCartModificationForUser(
  user: AuthenticatedUser,
  rawInput: unknown
): Promise<CartModificationPreviewResult> {
  const input = CartModifyRequestSchema.parse(rawInput);

  const profileDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  const effectiveDiet = resolveEffectiveOrderDiet(profileDiet, {
    effectiveDiet: input.requestedOrderDiet ?? undefined,
    confirmJainOverride: input.confirmJainOverride,
  });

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
    throw new DomainError(
      "EMPTY_CART",
      "Your cart is empty. Add an item before requesting an order modification.",
      400
    );
  }

  let sourceItem = input.sourceDishId
    ? cart.items.find((i) => i.dishId === input.sourceDishId)
    : undefined;

  if (!sourceItem && input.sourceQuery) {
    const sq = input.sourceQuery.toLowerCase();
    sourceItem = cart.items.find((i) =>
      i.dish.name.toLowerCase().includes(sq)
    );
  }

  if (!sourceItem) {
    if (cart.items.length === 1 && !input.sourceQuery && !input.sourceDishId) {
      sourceItem = cart.items[0];
    } else if (input.sourceQuery || input.sourceDishId) {
      throw new DomainError(
        "CART_ITEM_NOT_FOUND",
        `Could not find "${input.sourceQuery ?? input.sourceDishId}" in your current cart.`,
        404
      );
    } else {
      throw new DomainError(
        "AMBIGUOUS_MODIFICATION",
        `Multiple items are in your cart (${cart.items.map((i) => i.dish.name).join(", ")}). Please specify which item to replace.`,
        400
      );
    }
  }

  const prevTotals = calculateCartTotal(
    cart.items.map((i) => ({ unitPrice: i.dish.price, quantity: i.quantity }))
  );
  const prevNutrition = aggregateCartOrOrderNutrition(
    cart.items.map((i) => ({
      dishName: i.dish.name,
      quantity: i.quantity,
      nutrition: formatDishNutrition(i.dish.nutrition),
    }))
  );

  // Pure removal preview
  if (input.removeOnly) {
    const remainingItems = cart.items.filter((i) => i.id !== sourceItem.id);
    const nextTotals = calculateCartTotal(
      remainingItems.map((i) => ({
        unitPrice: i.dish.price,
        quantity: i.quantity,
      }))
    );
    const nextNutrition = aggregateCartOrOrderNutrition(
      remainingItems.map((i) => ({
        dishName: i.dish.name,
        quantity: i.quantity,
        nutrition: formatDishNutrition(i.dish.nutrition),
      }))
    );
    return {
      requiresConfirmation: true,
      actionType: "remove_item",
      sourceItem: {
        cartItemId: sourceItem.id,
        dishId: sourceItem.dishId,
        name: sourceItem.dish.name,
        quantity: sourceItem.quantity,
        unitPrice: sourceItem.dish.price,
        lineTotal: sourceItem.dish.price * sourceItem.quantity,
        vegType: sourceItem.dish.vegType,
        imageUrl: resolveDishImageUrl(sourceItem.dish.name, sourceItem.dish.imageUrl),
        nutrition: formatDishNutrition(sourceItem.dish.nutrition),
      },
      targetDish: null,
      restaurantChanged: false,
      requiresRestaurantSwitchConfirmation: false,
      crossRestaurantAlternatives: [],
      requestedOrderDiet: input.requestedOrderDiet ?? null,
      effectiveDiet,
      pricing: {
        previousSubtotal: prevTotals.subtotal,
        previousTotal: prevTotals.total,
        newSubtotal: nextTotals.subtotal,
        newTaxes: nextTotals.taxes,
        newDeliveryFee: nextTotals.deliveryFee,
        newTotal: nextTotals.total,
        priceDelta: nextTotals.total - prevTotals.total,
      },
      nutritionDelta: {
        caloriesDelta: resolveDelta(
          nextNutrition.totals.calories,
          prevNutrition.totals.calories
        ),
        proteinDelta: resolveDelta(
          nextNutrition.totals.proteinG,
          prevNutrition.totals.proteinG
        ),
        carbsDelta: resolveDelta(
          nextNutrition.totals.carbsG,
          prevNutrition.totals.carbsG
        ),
        fatDelta: resolveDelta(
          nextNutrition.totals.fatG,
          prevNutrition.totals.fatG
        ),
        previousSummary: prevNutrition,
        projectedSummary: nextNutrition,
      },
      summaryMessage: `Remove ${sourceItem.quantity}× ${sourceItem.dish.name} (total changes ₹${prevTotals.total} → ₹${nextTotals.total}). Confirm to update your cart.`,
    };
  }

  // Locate target replacement dish
  const targetQty = input.targetQuantity ?? sourceItem.quantity;
  let targetDishRow:
    | (Awaited<ReturnType<typeof prisma.dish.findFirst<{
        include: { restaurant: true; nutrition: true };
      }>>>)
    | null = null;

  if (input.targetDishId) {
    targetDishRow = await prisma.dish.findUnique({
      where: { id: input.targetDishId },
      include: { restaurant: true, nutrition: true },
    });
    if (!targetDishRow) {
      throw new DomainError(
        "DISH_NOT_FOUND",
        `Target dish '${input.targetDishId}' not found`,
        404
      );
    }

    const openCheck = validateRestaurantAvailability(targetDishRow.restaurant);
    if (!openCheck.valid) {
      throw new DomainError("RESTAURANT_CLOSED", openCheck.reason!, 409);
    }
    const allergenCheck = validateAllergens(targetDishRow, userAllergens);
    if (!allergenCheck.valid) {
      throw new DomainError(allergenCheck.code!, allergenCheck.reason!, 422);
    }
    // Check Jain conflict if explicit override was not confirmed
    const jainCheck = validateJainEligibility(targetDishRow, effectiveDiet);
    if (!jainCheck.valid) {
      throw new DomainError(
        profileDiet === "jain" ? "JAIN_ORDER_CONFLICT" : jainCheck.code!,
        profileDiet === "jain"
          ? `Your profile enforces Jain restrictions, which conflict with "${targetDishRow.name}". Please explicitly confirm switching this order's dietary preference away from Jain before proceeding.`
          : jainCheck.reason!,
        409
      );
    }
    const dietCheck = validateDiet(targetDishRow, effectiveDiet);
    if (!dietCheck.valid) {
      throw new DomainError(dietCheck.code!, dietCheck.reason!, 422);
    }
  } else {
    // 1. Search current cart's open restaurant first
    const sameRestDishes = await prisma.dish.findMany({
      where: {
        restaurantId: cart.restaurant.id,
        id: { not: sourceItem.dishId },
        ...(input.targetQuery
          ? {
              name: {
                contains: input.targetQuery.trim(),
                mode: "insensitive",
              },
            }
          : {}),
        ...(input.minProteinG != null || input.maxCalories != null
          ? {
              nutrition: {
                verificationStatus: { in: ["VERIFIED", "ESTIMATED"] },
                ...(input.minProteinG != null
                  ? { proteinGrams: { gte: input.minProteinG } }
                  : {}),
                ...(input.maxCalories != null
                  ? { caloriesKcal: { lte: input.maxCalories } }
                  : {}),
              },
            }
          : {}),
      },
      include: { restaurant: true, nutrition: true },
      orderBy:
        input.minProteinG != null
          ? [{ nutrition: { proteinGrams: "desc" } }, { rating: "desc" }]
          : input.maxCalories != null
            ? [{ nutrition: { caloriesKcal: "asc" } }, { rating: "desc" }]
            : [{ rating: "desc" }, { price: "asc" }],
    });

    const compatibleSameRest = sameRestDishes.filter((d) => {
      if (!validateRestaurantAvailability(d.restaurant).valid) return false;
      if (!validateAllergens(d, userAllergens).valid) return false;
      if (!validateDiet(d, effectiveDiet).valid) return false;
      if (!validateJainEligibility(d, effectiveDiet).valid) return false;
      return true;
    });

    if (compatibleSameRest.length > 0) {
      targetDishRow = compatibleSameRest[0];
    } else {
      // Check if an open restaurant alternative exists across the user's city
      const city = cart.restaurant.city ?? user.profile?.defaultCity ?? "Bengaluru";
      const cityDishes = await prisma.dish.findMany({
        where: {
          restaurant: {
            isOpen: true,
            city,
            id: { not: cart.restaurant.id },
          },
          ...(input.targetQuery
            ? {
                name: {
                  contains: input.targetQuery.trim(),
                  mode: "insensitive",
                },
              }
            : {}),
          ...(input.minProteinG != null || input.maxCalories != null
            ? {
                nutrition: {
                  verificationStatus: { in: ["VERIFIED", "ESTIMATED"] },
                  ...(input.minProteinG != null
                    ? { proteinGrams: { gte: input.minProteinG } }
                    : {}),
                  ...(input.maxCalories != null
                    ? { caloriesKcal: { lte: input.maxCalories } }
                    : {}),
                },
              }
            : {}),
        },
        include: { restaurant: true, nutrition: true },
        orderBy: [{ rating: "desc" }, { price: "asc" }],
        take: 40,
      });

      const allergenBlockedOnly = sameRestDishes.find(
        (d) =>
          validateDiet(d, effectiveDiet).valid &&
          !validateAllergens(d, userAllergens).valid
      );
      if (allergenBlockedOnly && cityDishes.length === 0) {
        const res = validateAllergens(allergenBlockedOnly, userAllergens);
        throw new DomainError(res.code!, res.reason!, 422);
      }

      const jainConflictAtSameRest =
        profileDiet === "jain" &&
        !input.confirmJainOverride &&
        sameRestDishes.some((d) => !validateJainEligibility(d, "jain").valid);
      if (jainConflictAtSameRest) {
        throw new DomainError(
          "JAIN_ORDER_CONFLICT",
          `Your profile enforces Jain restrictions, which conflict with modifying "${sourceItem.dish.name}" to "${input.targetQuery ?? "a non-Jain option"}". Please explicitly confirm changing this order's dietary preference first.`,
          409
        );
      }

      const safeCityAlts = cityDishes.filter(
        (d) =>
          validateAllergens(d, userAllergens).valid &&
          validateDiet(d, effectiveDiet).valid &&
          validateJainEligibility(d, effectiveDiet).valid
      );

      if (safeCityAlts.length === 0) {
        throw new DomainError(
          "REPLACEMENT_UNAVAILABLE",
          `No safe open option matching "${input.targetQuery ?? "your nutritional criteria"}" was found at ${cart.restaurant.name} or other open restaurants in ${city} under your allergen/diet checks.`,
          404
        );
      }

      targetDishRow = safeCityAlts[0];
    }
  }

  const restaurantChanged = targetDishRow.restaurantId !== cart.restaurant.id;
  const crossRestaurantAlternatives = restaurantChanged
    ? [
        {
          dishId: targetDishRow.id,
          name: targetDishRow.name,
          restaurantId: targetDishRow.restaurant.id,
          restaurantName: targetDishRow.restaurant.name,
          restaurantCity: targetDishRow.restaurant.city,
          price: targetDishRow.price,
          vegType: targetDishRow.vegType,
          imageUrl: resolveDishImageUrl(targetDishRow.name, targetDishRow.imageUrl),
          calories: formatDishNutrition(targetDishRow.nutrition).calories,
          proteinG: formatDishNutrition(targetDishRow.nutrition).proteinG,
        },
      ]
    : [];

  const targetNutrition = formatDishNutrition(targetDishRow.nutrition);
  const projectedLines = restaurantChanged
    ? [
        {
          dishName: targetDishRow.name,
          unitPrice: targetDishRow.price,
          quantity: targetQty,
          nutrition: targetNutrition,
        },
      ]
    : [
        ...cart.items
          .filter((i) => i.id !== sourceItem.id)
          .map((i) => ({
            dishName: i.dish.name,
            unitPrice: i.dish.price,
            quantity: i.quantity,
            nutrition: formatDishNutrition(i.dish.nutrition),
          })),
        {
          dishName: targetDishRow.name,
          unitPrice: targetDishRow.price,
          quantity: targetQty,
          nutrition: targetNutrition,
        },
      ];

  const nextTotals = calculateCartTotal(
    projectedLines.map((l) => ({
      unitPrice: l.unitPrice,
      quantity: l.quantity,
    }))
  );
  const nextNutrition = aggregateCartOrOrderNutrition(
    projectedLines.map((l) => ({
      dishName: l.dishName,
      quantity: l.quantity,
      nutrition: l.nutrition,
    }))
  );

  const priceDelta = nextTotals.total - prevTotals.total;
  const calDelta = resolveDelta(
    nextNutrition.totals.calories,
    prevNutrition.totals.calories
  );
  const proDelta = resolveDelta(
    nextNutrition.totals.proteinG,
    prevNutrition.totals.proteinG
  );

  const diffSign = priceDelta > 0 ? `+₹${priceDelta}` : priceDelta < 0 ? `-₹${Math.abs(priceDelta)}` : "₹0";

  const summaryMessage = restaurantChanged
    ? `"${input.targetQuery ?? targetDishRow.name}" is unavailable at ${cart.restaurant.name}, but ${targetDishRow.name} (₹${targetDishRow.price} × ${targetQty}) is available at ${targetDishRow.restaurant.name}. Switching restaurants will replace your current cart (total ₹${prevTotals.total} → ₹${nextTotals.total}, ${diffSign}). Confirm to switch restaurants and update cart?`
    : `Replace ${sourceItem.quantity}× ${sourceItem.dish.name} (₹${sourceItem.dish.price * sourceItem.quantity}) with ${targetQty}× ${targetDishRow.name} (₹${targetDishRow.price * targetQty})? New total: ₹${nextTotals.total} (${diffSign}${calDelta != null ? `, ${calDelta >= 0 ? "+" : ""}${calDelta} kcal` : ""}${proDelta != null ? `, ${proDelta >= 0 ? "+" : ""}${proDelta}g protein` : ""}). Confirm to update cart.`;

  return {
    requiresConfirmation: true,
    actionType:
      input.requestedOrderDiet && input.requestedOrderDiet !== profileDiet
        ? "switch_diet_order"
        : "replace_item",
    sourceItem: {
      cartItemId: sourceItem.id,
      dishId: sourceItem.dishId,
      name: sourceItem.dish.name,
      quantity: sourceItem.quantity,
      unitPrice: sourceItem.dish.price,
      lineTotal: sourceItem.dish.price * sourceItem.quantity,
      vegType: sourceItem.dish.vegType,
      imageUrl: resolveDishImageUrl(sourceItem.dish.name, sourceItem.dish.imageUrl),
      nutrition: formatDishNutrition(sourceItem.dish.nutrition),
    },
    targetDish: {
      dishId: targetDishRow.id,
      name: targetDishRow.name,
      restaurantId: targetDishRow.restaurant.id,
      restaurantName: targetDishRow.restaurant.name,
      restaurantCity: targetDishRow.restaurant.city,
      vegType: targetDishRow.vegType,
      jainFriendly: targetDishRow.jainFriendly,
      allergens: targetDishRow.allergens,
      unitPrice: targetDishRow.price,
      quantity: targetQty,
      lineTotal: targetDishRow.price * targetQty,
      imageUrl: resolveDishImageUrl(targetDishRow.name, targetDishRow.imageUrl),
      nutrition: targetNutrition,
    },
    restaurantChanged,
    requiresRestaurantSwitchConfirmation: restaurantChanged,
    crossRestaurantAlternatives,
    requestedOrderDiet: input.requestedOrderDiet ?? null,
    effectiveDiet,
    pricing: {
      previousSubtotal: prevTotals.subtotal,
      previousTotal: prevTotals.total,
      newSubtotal: nextTotals.subtotal,
      newTaxes: nextTotals.taxes,
      newDeliveryFee: nextTotals.deliveryFee,
      newTotal: nextTotals.total,
      priceDelta,
    },
    nutritionDelta: {
      caloriesDelta: calDelta,
      proteinDelta: proDelta,
      carbsDelta: resolveDelta(
        nextNutrition.totals.carbsG,
        prevNutrition.totals.carbsG
      ),
      fatDelta: resolveDelta(nextNutrition.totals.fatG, prevNutrition.totals.fatG),
      previousSummary: prevNutrition,
      projectedSummary: nextNutrition,
    },
    summaryMessage,
  };
}

/**
 * Executes a validated cart replacement ONLY after explicit confirmation.
 */
export async function confirmCartModificationForUser(
  user: AuthenticatedUser,
  rawInput: unknown
) {
  const input = CartModifyRequestSchema.parse(rawInput);

  const preview = await previewCartModificationForUser(user, {
    ...input,
    action: "preview",
  });

  if (
    preview.restaurantChanged &&
    !input.confirmRestaurantSwitch
  ) {
    throw new DomainError(
      "RESTAURANT_SWITCH_CONFIRMATION_REQUIRED",
      `Switching to ${preview.targetDish?.restaurantName} requires explicit restaurant-switch confirmation.`,
      409
    );
  }

  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });
    if (!cart) {
      throw new DomainError("EMPTY_CART", "Cart not found", 404);
    }

    if (preview.actionType === "remove_item" && preview.sourceItem) {
      await tx.cartItem.deleteMany({
        where: { id: preview.sourceItem.cartItemId, cartId: cart.id },
      });
      const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
      if (remaining === 0) {
        await tx.cart.update({
          where: { id: cart.id },
          data: { restaurantId: null },
        });
      }
      return;
    }

    if (!preview.targetDish || !preview.sourceItem) {
      throw new DomainError("INVALID_MODIFICATION", "Missing target dish", 400);
    }

    if (preview.restaurantChanged) {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: { restaurantId: preview.targetDish.restaurantId },
      });
      await tx.cartItem.create({
        data: {
          cartId: cart.id,
          dishId: preview.targetDish.dishId,
          quantity: preview.targetDish.quantity,
        },
      });
      return;
    }

    await tx.cartItem.deleteMany({
      where: { id: preview.sourceItem.cartItemId, cartId: cart.id },
    });

    const existingTarget = await tx.cartItem.findUnique({
      where: {
        cartId_dishId: {
          cartId: cart.id,
          dishId: preview.targetDish.dishId,
        },
      },
    });
    if (existingTarget) {
      await tx.cartItem.update({
        where: { id: existingTarget.id },
        data: {
          quantity: existingTarget.quantity + preview.targetDish.quantity,
        },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId: cart.id,
          dishId: preview.targetDish.dishId,
          quantity: preview.targetDish.quantity,
        },
      });
    }
  });

  const updatedCart = await getUserCart(user);
  return {
    modified: true,
    modification: preview,
    cart: updatedCart,
  };
}
