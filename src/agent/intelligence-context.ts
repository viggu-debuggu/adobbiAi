import type { AuthenticatedUser } from "@/lib/auth";
import { listUserGroupOrders } from "@/lib/bill-splitter";
import {
  confirmCartModificationForUser,
  previewCartModificationForUser,
} from "@/lib/cart-modification";
import { getUserCart, listUserOrders } from "@/lib/commerce-service";
import { getTodayNutritionSummary } from "@/lib/daily-nutrition";
import { compareDishesForUser } from "@/lib/dish-comparison";
import { DomainError } from "@/lib/errors";
import { searchNutritionAwareDishes } from "@/lib/nutrition-service";
import { getSmartReorderOverview } from "@/lib/smart-reorder";
import { getUserTasteProfile } from "@/lib/taste-profile";
import type { ExtractedIntentSignals } from "./intent-parser";
import type { ConversationAgentState } from "./types";

function extractComparisonQueries(message: string): string[] {
  const cleaned = message
    .replace(/₹\s*\d+(?:\.\d+)?/gi, " ")
    .replace(/\b(compare|between|under|below|less\s+than|\d+)\b/gi, " ")
    .replace(/[?!.,]+/g, " ")
    .trim();
  const parts = cleaned
    .split(/\s+(?:and|vs\.?|versus|with|or)\s+/i)
    .map((p) =>
      p
        .replace(/^(please|can you|could you|the|a|an)\s+/i, "")
        .trim()
    )
    .filter((p) => p.length >= 2);
  return parts.slice(0, 3);
}

/**
 * Computes strictly verified, user-scoped PostgreSQL domain context for
 * Nutrition Ordering, Today's Nutrition Tracker, Dynamic Cart Replacement, and Phase 10 features.
 * Mutates `state.pendingCartModification` ONLY with a preview proposal (never mutating cart without confirmation).
 */
export async function buildVerifiedIntelligenceContext(
  user: AuthenticatedUser,
  message: string,
  signals: ExtractedIntentSignals,
  state?: ConversationAgentState,
  currentTurnIndex = 1
): Promise<string> {
  const blocks: string[] = [];

  if (
    /\b(reorder|usual|last\s+time|most\s+frequently|ordered\s+before|last\s+(?:friday|monday|tuesday|wednesday|thursday|saturday|sunday)|alternatives?)\b/i.test(
      message
    )
  ) {
    const reorder = await getSmartReorderOverview(user);
    blocks.push(
      `VERIFIED_SMART_REORDER: ${JSON.stringify({
        hasOrderHistory: reorder.hasOrderHistory,
        analyzedOrderCount: reorder.analyzedOrderCount,
        suggestedPrompt: reorder.suggestedPrompt,
        frequentDishes: reorder.frequentDishes.slice(0, 4).map((d) => ({
          dishId: d.dishId,
          name: d.dishName,
          restaurantId: d.restaurantId,
          restaurantName: d.restaurantName,
          currentPrice: d.currentPrice,
          orderCount: d.orderCount,
          pattern: d.patternLabel,
          availableToOrder: d.availableToOrder,
          unavailableReason: d.unavailableReason,
          alternatives: d.alternatives.slice(0, 2),
        })),
      })}`
    );
  }

  if (/\b(split|friend|friends|group\s+bill|owe|share\s+the\s+bill)\b/i.test(message)) {
    const groups = await listUserGroupOrders(user.id);
    blocks.push(
      `VERIFIED_GROUP_BILLS: ${JSON.stringify(
        groups.slice(0, 2).map((g) => ({
          id: g.id,
          title: g.title,
          splitMode: g.splitMode,
          status: g.status,
          finalTotalInr: g.split.finalTotalPaise / 100,
          paymentCollected: false,
          participants: g.split.participants.map((p) => ({
            name: p.name,
            payable: p.payableInrFormatted,
            itemSubtotal: p.itemSubtotalPaise / 100,
            taxShare: p.taxSharePaise / 100,
            deliveryShare: p.deliverySharePaise / 100,
          })),
        }))
      )}`
    );
  }

  const wantsNutritionSearch =
    signals.nutrition.hasNutritionRequest ||
    /\b(protein|calories?|kcal|nutrition|nutritional|carbs|carbohydrate|fat|saturated|fiber|sugar|sodium|balanced\s+meal|daily\s+goal|remaining\s+calories|today'?s\s+intake)\b/i.test(
      message
    );

  if (wantsNutritionSearch) {
    const effectiveOrderDiet =
      state?.sessionDietOverride ?? signals.requestedDiet ?? undefined;
    const [nutrition, currentCart, recentOrders, todayTracker] = await Promise.all([
      searchNutritionAwareDishes(user, {
        minProteinG: signals.nutrition.minProteinG ?? undefined,
        maxCalories: signals.nutrition.maxCalories ?? undefined,
        maxCarbsG: signals.nutrition.maxCarbsG ?? undefined,
        maxFatG: signals.nutrition.maxFatG ?? undefined,
        minFiberG: signals.nutrition.minFiberG ?? undefined,
        maxSodiumMg: signals.nutrition.maxSodiumMg ?? undefined,
        maxPrice: signals.maxBudget ?? undefined,
        mealType: signals.nutrition.mealType ?? undefined,
        dietFilter: effectiveOrderDiet,
        allowOrderDietSwitch: Boolean(
          effectiveOrderDiet &&
            effectiveOrderDiet !== user.preferences?.diet &&
            (user.preferences?.diet !== "jain" || state?.confirmJainOverride)
        ),
        city: signals.cityMentioned ?? undefined,
        limit: 8,
      }),
      getUserCart(user),
      listUserOrders(user.id),
      getTodayNutritionSummary(user),
    ]);
    blocks.push(`VERIFIED_NUTRITION_DATA: ${JSON.stringify(nutrition)}`);
    blocks.push(
      `VERIFIED_TODAY_TRACKER: ${JSON.stringify({
        localDate: todayTracker.localDate,
        timeZone: todayTracker.timeZone,
        completedOrderCount: todayTracker.completedOrderCount,
        manualMealCount: todayTracker.manualMealCount,
        consumed: todayTracker.consumed,
        goals: todayTracker.goals,
        progress: todayTracker.progress,
      })}`
    );
    if (currentCart.items.length > 0) {
      blocks.push(
        `VERIFIED_CART_NUTRITION: ${JSON.stringify({
          restaurantName: currentCart.restaurant?.name ?? null,
          itemCount: currentCart.itemCount,
          nutritionSummary: currentCart.nutritionSummary,
          items: currentCart.items.map((i) => ({
            dishName: i.name,
            quantity: i.quantity,
            nutrition: i.nutrition,
          })),
        })}`
      );
    }
    if (recentOrders.length > 0) {
      const latest = recentOrders[0];
      blocks.push(
        `VERIFIED_LATEST_ORDER_NUTRITION: ${JSON.stringify({
          orderNumber: latest.orderNumber,
          status: latest.status,
          restaurantName: latest.restaurant.name,
          nutritionSummary: latest.nutritionSummary,
          items: latest.items.map((i) => ({
            dishName: i.name,
            quantity: i.quantity,
            nutritionSnapshot: i.nutritionSnapshot,
          })),
        })}`
      );
    }
  }

  // Handle pending cart modification confirmation or generate a new modification preview
  if (state?.pendingCartModification && currentTurnIndex > state.pendingCartModification.createdAtTurnIndex) {
    if (signals.modification.isModificationConfirmation) {
      const mod = state.pendingCartModification;
      try {
        const applied = await confirmCartModificationForUser(user, {
          action: "confirm",
          sourceDishId: mod.sourceDishId,
          targetDishId: mod.targetDishId ?? undefined,
          targetQuantity: mod.targetQuantity,
          requestedOrderDiet: mod.requestedOrderDiet ?? undefined,
          confirmJainOverride: Boolean(state.confirmJainOverride),
          confirmRestaurantSwitch: mod.restaurantChanged,
          removeOnly: mod.actionType === "remove_item",
        });
        state.pendingCartModification = null;
        state.pendingPreview = null;
        if (applied.cart.restaurant?.id) {
          state.lastRestaurantId = applied.cart.restaurant.id;
        }
        blocks.push(`CONFIRMED_CART_MODIFICATION_APPLIED: ${JSON.stringify(applied)}`);
      } catch (err) {
        if (err instanceof DomainError) {
          blocks.push(
            `MODIFICATION_CONFIRMATION_ERROR: ${JSON.stringify({ code: err.code, message: err.message })}`
          );
        }
      }
    } else if (!signals.modification.isModificationRequest) {
      blocks.push(
        `PENDING_MODIFICATION_AWAITING_CONFIRMATION: ${JSON.stringify(state.pendingCartModification)}`
      );
    }
  } else if (signals.modification.isModificationRequest) {
    const cartNow = await getUserCart(user);
    if (cartNow.items.length > 0 && state) {
      try {
        const modPreview = await previewCartModificationForUser(user, {
          action: "preview",
          sourceQuery: signals.modification.sourceQuery,
          targetQuery: signals.modification.targetQuery,
          targetQuantity: signals.modification.targetQuantity,
          requestedOrderDiet:
            state.sessionDietOverride ?? signals.requestedDiet ?? undefined,
          confirmJainOverride: Boolean(state.confirmJainOverride),
          minProteinG: signals.modification.wantsMoreProtein
            ? (cartNow.items[0]?.nutrition?.proteinG ?? 0) + 5
            : undefined,
          maxCalories: signals.nutrition.maxCalories ?? undefined,
          removeOnly: signals.modification.removeOnly,
        });

        state.pendingCartModification = {
          actionType: modPreview.actionType,
          sourceDishId: modPreview.sourceItem!.dishId,
          sourceDishName: modPreview.sourceItem!.name,
          targetDishId: modPreview.targetDish?.dishId ?? null,
          targetDishName: modPreview.targetDish?.name ?? null,
          targetQuantity: modPreview.targetDish?.quantity ?? 1,
          targetRestaurantId: modPreview.targetDish?.restaurantId ?? null,
          targetRestaurantName: modPreview.targetDish?.restaurantName ?? null,
          restaurantChanged: modPreview.restaurantChanged,
          priceDelta: modPreview.pricing.priceDelta,
          newTotal: modPreview.pricing.newTotal,
          caloriesDelta: modPreview.nutritionDelta.caloriesDelta,
          proteinDelta: modPreview.nutritionDelta.proteinDelta,
          requestedOrderDiet: modPreview.requestedOrderDiet,
          summaryMessage: modPreview.summaryMessage,
          createdAtTurnIndex: currentTurnIndex,
        };
        if (
          modPreview.targetDish &&
          !state.observedDishIds.includes(modPreview.targetDish.dishId)
        ) {
          state.observedDishIds.push(modPreview.targetDish.dishId);
        }
        blocks.push(
          `VERIFIED_MODIFICATION_PREVIEW_AWAITING_CONFIRMATION: ${JSON.stringify(modPreview)}`
        );
      } catch (err) {
        if (err instanceof DomainError) {
          if (err.code === "JAIN_ORDER_CONFLICT") {
            state.pendingJainOverrideRequested = true;
          }
          blocks.push(
            `MODIFICATION_CONFLICT_OR_ERROR: ${JSON.stringify({ code: err.code, message: err.message })}`
          );
        }
      }
    }
  }

  if (
    /\b(taste\s+profile|what\s+cuisines?|my\s+preferences?|match(?:es)?\s+my\s+taste|liked\s+dishes?|favorite\s+cuisines?)\b/i.test(
      message
    )
  ) {
    const taste = await getUserTasteProfile(user);
    blocks.push(
      `VERIFIED_TASTE_PROFILE: ${JSON.stringify({
        hasLearnedData: taste.hasLearnedData,
        preferredCuisines: taste.preferredCuisines,
        preferredSpiceLevel: taste.preferredSpiceLevel,
        favoriteCategories: taste.favoriteCategories,
        personalizedSummary: taste.personalizedSummary,
        recommendations: taste.recommendations,
      })}`
    );
  }

  if (
    /\b(compare|vs\.?|versus|which\s+(?:dish|option)\s+(?:is\s+cheaper|has\s+more\s+protein|has\s+fewer\s+calories)|cheaper\s+option)\b/i.test(
      message
    )
  ) {
    const queries = extractComparisonQueries(message);
    if (queries.length > 0) {
      const comparison = await compareDishesForUser(user, {
        queries,
        maxPrice: signals.maxBudget ?? undefined,
      });
      blocks.push(`VERIFIED_DISH_COMPARISON: ${JSON.stringify(comparison)}`);
    }
  }

  if (blocks.length === 0) {
    return "";
  }

  return [
    "",
    "### VERIFIED BACKEND INTELLIGENCE (FACTS ONLY — NEVER INVENT MISSING VALUES)",
    ...blocks,
    "- Rules for above data: NEVER invent order history, nutrition facts, group bills, or dish IDs. Never present ESTIMATED nutrition as VERIFIED or use 0 for missing metrics. NEVER silently modify or replace a cart item when `VERIFIED_MODIFICATION_PREVIEW_AWAITING_CONFIRMATION` is present—display the price delta, updated nutrition, and ask for explicit confirmation first. Never call `place_order` without `preview_order` + explicit user confirmation.",
  ].join("\n");
}
