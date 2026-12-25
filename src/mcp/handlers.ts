import type { TwiggyMcpHandlers } from "@twiggy/mcp";
import type {
  AddToCartInput,
  CancelOrderInput,
  GetMenuInput,
  PlaceOrderInput,
  SearchRestaurantsInput,
  TrackOrderInput,
} from "@twiggy/shared";
import { loadAuthenticatedUserById } from "@/lib/auth";
import {
  addCartItem,
  cancelUserOrder,
  getRestaurantMenu,
  getUserCart,
  getUserOrder,
  previewOrderForUser,
  placeOrderForUser,
  searchRestaurants,
  type OrderDietOverrideOptions,
} from "@/lib/commerce-service";
import { classifyDishMealTypes } from "@/lib/nutrition-providers/indian-recipe-estimator";
import { validateBudget } from "@/lib/safety";

export interface McpHandlerRuntimeOptions {
  getDietOptions?: () => OrderDietOverrideOptions | undefined;
}

/**
 * Creates authenticated MCP tool handlers bound strictly to the verified JWT userId.
 * Restaurant and dish descriptions are treated strictly as plain untrusted data.
 */
export function createAuthenticatedMcpHandlers(
  userId: string,
  runtimeOptions?: McpHandlerRuntimeOptions
): TwiggyMcpHandlers {
  return {
    async search_restaurants(input: SearchRestaurantsInput) {
      const user = await loadAuthenticatedUserById(userId);
      const restaurants = await searchRestaurants(
        {
          city: input.city,
          cuisine: input.cuisine,
          vegetarian: input.vegetarian,
          maxPrice: input.max_price,
          minRating: input.min_rating,
          maxDeliveryEta: input.max_delivery_eta,
          spiceLevel: input.spice_level,
          openOnly: input.open_only,
          query: input.query,
          limit: input.limit,
        },
        user
      );

      return {
        count: restaurants.length,
        restaurants: restaurants.map((r) => ({
          restaurant_id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description, // Plain untrusted metadata only
          rating: r.rating,
          open_hours: r.openHours,
          is_open: r.isOpen,
          price_band: r.priceBand,
          estimated_eta_minutes: r.estimatedEtaMinutes,
          eta_range_minutes: r.etaRangeMinutes,
          min_dish_price: r.minDishPrice,
          matching_dish_count: r.matchingDishCount,
          matching_dishes: r.matchingDishes.map((d) => ({
            dish_id: d.id,
            name: d.name,
            price: d.price,
            diet_classification: d.vegType,
            prep_minutes: d.prepMinutes,
            image_url: d.imageUrl,
            meal_types: classifyDishMealTypes(d.name),
            nutrition: d.nutrition.available
              ? {
                  status: d.nutrition.verificationStatus,
                  serving_size: d.nutrition.servingSize,
                  calories_kcal: d.nutrition.calories,
                  protein_g: d.nutrition.proteinG,
                  carbs_g: d.nutrition.carbsG,
                  fat_g: d.nutrition.fatG,
                  fiber_g: d.nutrition.fiberG,
                  sodium_mg: d.nutrition.sodiumMg,
                }
              : { status: "UNAVAILABLE" },
          })),
        })),
      };
    },

    async get_menu(input: GetMenuInput) {
      const user = await loadAuthenticatedUserById(userId);
      const dietOpts = runtimeOptions?.getDietOptions?.();
      const menu = await getRestaurantMenu(
        input.restaurant_id,
        {
          vegetarian: input.vegetarian,
          jainOnly: input.jain_only,
          maxPrice: input.max_price,
          spiceLevel: input.spice_level,
          respectProfile: input.respect_profile,
          effectiveDiet: dietOpts?.effectiveDiet,
        },
        user
      );

      return {
        restaurant: {
          restaurant_id: menu.restaurant.id,
          name: menu.restaurant.name,
          city: menu.restaurant.city,
          cuisine: menu.restaurant.cuisine,
          description: menu.restaurant.description, // Plain untrusted metadata only
          rating: menu.restaurant.rating,
          open_hours: menu.restaurant.openHours,
          is_open: menu.restaurant.isOpen,
          price_band: menu.restaurant.priceBand,
        },
        dishes: menu.dishes.map((d) => ({
          dish_id: d.id,
          restaurant_id: d.restaurantId,
          name: d.name,
          price: d.price,
          diet_classification: d.vegType,
          jain_friendly: d.jainFriendly,
          spice_level: d.spiceLevel,
          allergens: d.allergens,
          allergens_verified: d.allergensVerified,
          prep_minutes: d.prepMinutes,
          rating: d.rating,
          image_url: d.imageUrl,
          meal_types: classifyDishMealTypes(d.name),
          nutrition: d.nutrition.available
            ? {
                status: d.nutrition.verificationStatus,
                serving_size: d.nutrition.servingSize,
                calories_kcal: d.nutrition.calories,
                protein_g: d.nutrition.proteinG,
                carbs_g: d.nutrition.carbsG,
                fat_g: d.nutrition.fatG,
                saturated_fat_g: d.nutrition.saturatedFatG,
                fiber_g: d.nutrition.fiberG,
                sugar_g: d.nutrition.sugarG,
                sodium_mg: d.nutrition.sodiumMg,
              }
            : { status: "UNAVAILABLE" },
          available: menu.restaurant.isOpen && d.allergensVerified,
          estimated_eta_minutes: d.estimatedEtaMinutes,
        })),
      };
    },

    async add_to_cart(input: AddToCartInput) {
      const user = await loadAuthenticatedUserById(userId);
      const cart = await addCartItem(
        user,
        {
          dishId: input.dish_id,
          quantity: input.quantity,
          mode: input.mode ?? "increment",
          replaceCart: input.replace_cart ?? false,
        },
        runtimeOptions?.getDietOptions?.()
      );

      const budgetCheck = validateBudget(
        cart.total,
        user.preferences?.budgetLimit ?? null
      );

      return {
        restaurant: cart.restaurant,
        dishes: cart.items.map((item) => ({
          cart_item_id: item.id,
          dish_id: item.dishId,
          name: item.name,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          line_total: item.lineTotal,
          diet_classification: item.vegType,
          jain_friendly: item.jainFriendly,
          allergens: item.allergens,
        })),
        subtotal: cart.subtotal,
        taxes: cart.taxes,
        delivery_charges: cart.deliveryFee,
        final_amount: cart.total,
        eta_minutes: cart.etaMinutes,
        item_count: cart.itemCount,
        within_budget: budgetCheck.valid,
        budget_limit: user.preferences?.budgetLimit ?? null,
        budget_warning: budgetCheck.valid ? null : budgetCheck.reason,
        nutrition_summary: cart.nutritionSummary,
      };
    },

    async view_cart() {
      const user = await loadAuthenticatedUserById(userId);
      const cart = await getUserCart(user);
      const budgetCheck = validateBudget(
        cart.total,
        user.preferences?.budgetLimit ?? null
      );

      return {
        restaurant: cart.restaurant,
        dishes: cart.items.map((item) => ({
          cart_item_id: item.id,
          dish_id: item.dishId,
          name: item.name,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          line_total: item.lineTotal,
          diet_classification: item.vegType,
          jain_friendly: item.jainFriendly,
          allergens: item.allergens,
        })),
        subtotal: cart.subtotal,
        taxes: cart.taxes,
        delivery_charges: cart.deliveryFee,
        final_amount: cart.total,
        eta_minutes: cart.etaMinutes,
        item_count: cart.itemCount,
        within_budget: budgetCheck.valid,
        budget_warning: budgetCheck.valid ? null : budgetCheck.reason,
        nutrition_summary: cart.nutritionSummary,
      };
    },

    async preview_order() {
      const user = await loadAuthenticatedUserById(userId);
      const preview = await previewOrderForUser(
        user,
        undefined,
        runtimeOptions?.getDietOptions?.()
      );
      return {
        confirmation_id: preview.confirmationId,
        expires_at: preview.expiresAt,
        restaurant: preview.restaurant,
        dishes: preview.items.map((i) => ({
          dish_id: i.dishId,
          name: i.name,
          unit_price: i.unitPrice,
          quantity: i.quantity,
          line_total: i.lineTotal,
        })),
        subtotal: preview.subtotal,
        taxes: preview.taxes,
        delivery_charges: preview.deliveryFee,
        final_amount: preview.total,
        eta_minutes: preview.etaMinutes,
        delivery_address: preview.deliveryAddress,
        requires_double_check: preview.requiresDoubleCheck,
        within_budget: preview.withinBudget,
        budget_warning: preview.budgetWarning,
      };
    },

    async place_order(input: PlaceOrderInput) {
      const user = await loadAuthenticatedUserById(userId);
      const order = await placeOrderForUser(
        user,
        input.confirmation_id,
        undefined,
        runtimeOptions?.getDietOptions?.()
      );
      return {
        order_id: order.id,
        order_number: order.orderNumber,
        status: order.status,
        restaurant: order.restaurant,
        items: order.items.map((i) => ({
          dish_id: i.dishId,
          name: i.name,
          unit_price: i.unitPrice,
          quantity: i.quantity,
          line_total: i.lineTotal,
        })),
        subtotal: order.subtotal,
        taxes: order.taxes,
        delivery_charges: order.deliveryFee,
        final_amount: order.total,
        eta_minutes: order.etaMinutes,
        delivery_address: order.deliveryAddress,
        status_history: order.statusHistory,
        created_at: order.createdAt,
      };
    },

    async track_order(input: TrackOrderInput) {
      const user = await loadAuthenticatedUserById(userId);
      const order = await getUserOrder(user.id, input.order_id);
      return {
        order_id: order.id,
        order_number: order.orderNumber,
        status: order.status,
        restaurant: order.restaurant,
        items: order.items.map((i) => ({
          dish_id: i.dishId,
          name: i.name,
          unit_price: i.unitPrice,
          quantity: i.quantity,
          line_total: i.lineTotal,
        })),
        subtotal: order.subtotal,
        taxes: order.taxes,
        delivery_charges: order.deliveryFee,
        total: order.total,
        eta_minutes: order.etaMinutes,
        delivery_address: order.deliveryAddress,
        status_history: order.statusHistory,
        created_at: order.createdAt,
        updated_at: order.updatedAt,
        cancelled_at: order.cancelledAt,
      };
    },

    async cancel_order(input: CancelOrderInput) {
      const user = await loadAuthenticatedUserById(userId);
      const order = await cancelUserOrder(
        user.id,
        input.order_id,
        input.reason
      );
      return {
        order_id: order.id,
        order_number: order.orderNumber,
        status: order.status,
        cancelled_at: order.cancelledAt,
        status_history: order.statusHistory,
      };
    },
  };
}
