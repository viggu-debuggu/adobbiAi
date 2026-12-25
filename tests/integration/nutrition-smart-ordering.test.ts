import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { runGenieAgentTurn } from "@/agent/genie-agent";
import { extractIntentSignals } from "@/agent/intent-parser";
import type {
  GenieModelClient,
  ModelTurnInput,
  ModelTurnOutput,
} from "@/agent/types";
import { POST as evalTokenHandler } from "@/app/api/eval/token/route";
import { POST as cartModifyHandler } from "@/app/api/cart/modify/route";
import { POST as addCartItemHandler } from "@/app/api/cart/items/route";
import { GET as getNutritionHandler } from "@/app/api/nutrition/route";
import { GET as getTodayHandler } from "@/app/api/nutrition/today/route";
import { PUT as putGoalsHandler } from "@/app/api/nutrition/goals/route";
import { POST as postLogHandler } from "@/app/api/nutrition/logs/route";
import { DELETE as deleteLogHandler } from "@/app/api/nutrition/logs/[id]/route";
import { POST as previewOrderHandler } from "@/app/api/orders/preview/route";
import { POST as placeOrderHandler } from "@/app/api/orders/route";
import { POST as cancelOrderHandler } from "@/app/api/orders/[id]/cancel/route";
import { requireAuthenticatedUser } from "@/lib/auth";
import { confirmCartModificationForUser } from "@/lib/cart-modification";
import { getLocalDayRange } from "@/lib/daily-nutrition";
import { prisma } from "@/lib/db";
import { runBulkNutritionEnrichment } from "@/lib/nutrition-enrichment";
import { formatDishNutrition } from "@/lib/nutrition-service";

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  token?: string
): NextRequest {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers["authorization"] = `Bearer ${token}`;
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function createScriptedClient(
  steps: Array<(input: ModelTurnInput) => ModelTurnOutput>
): GenieModelClient {
  let i = 0;
  return {
    async generateTurn(input) {
      const fn = steps[Math.min(i++, steps.length - 1)];
      return fn(input);
    },
  };
}

function fcTurn(name: string, args: Record<string, unknown>): ModelTurnOutput {
  return {
    rawModelParts: [{ functionCall: { id: `fc_${name}`, name, args } }],
    text: "",
    functionCalls: [{ id: `fc_${name}`, name, args }],
    usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
    modelName: "scripted-test-model",
  };
}

function textTurn(text: string): ModelTurnOutput {
  return {
    rawModelParts: [{ text }],
    text,
    functionCalls: [],
    usage: { promptTokens: 10, completionTokens: 8, totalTokens: 18 },
    modelName: "scripted-test-model",
  };
}

describe("Nutrition-Based Smart Ordering, Daily Tracker & Dynamic Replacement Suite", () => {
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  async function createTestUser(opts: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens?: string[];
    city?: string;
    budget?: number;
  }) {
    const res = await evalTokenHandler(
      jsonReq("http://localhost/api/eval/token", "POST", {
        diet: opts.diet,
        allergens: opts.allergens ?? [],
        city: opts.city ?? "Bengaluru",
        budget: opts.budget ?? 1500,
      })
    );
    const json = await res.json();
    const token = json.token as string;
    const authUser = await requireAuthenticatedUser(
      jsonReq("http://localhost/api/auth/me", "GET", undefined, token)
    );
    createdUserIds.push(authUser.id);
    return { token, user: authUser };
  }

  it("1. Verifies 100% nutrition coverage, non-zero missing semantics, portion scaling & macro/meal filters", async () => {
    const enrichment = await runBulkNutritionEnrichment({ batchSize: 250 });
    expect(enrichment.dishesWithoutSufficientInfo).toBe(0);
    expect(enrichment.catalogTotals.coveragePercent).toBe(100);

    const totalDishes = await prisma.dish.count();
    const populatedCount = await prisma.dishNutrition.count({
      where: { verificationStatus: { in: ["VERIFIED", "ESTIMATED"] } },
    });
    expect(totalDishes).toBe(3000);
    expect(populatedCount).toBe(3000);

    // Missing individual metrics must NEVER be converted to 0
    const sparse = formatDishNutrition({
      calories: 250,
      proteinG: null,
      carbsG: 30,
      fatG: null,
      saturatedFatG: null,
      fiberG: null,
      sugarG: null,
      sodiumMg: null,
      servingSize: "1 bowl",
      measurementUnit: "per serving",
      ingredients: [],
      isVerified: false,
      verificationStatus: "ESTIMATED",
      source: "Category test",
      updatedAt: new Date(),
    });
    expect(sparse.proteinG).toBeNull();
    expect(sparse.proteinG).not.toBe(0);
    expect(sparse.fatG).toBeNull();

    // Large portion scales calories cleanly above Regular portion
    const regularDosa = await prisma.dish.findFirst({
      where: { name: "Masala Dosa (Regular)" },
      include: { nutrition: true },
    });
    const largeDosa = await prisma.dish.findFirst({
      where: { name: "Masala Dosa (Large)" },
      include: { nutrition: true },
    });
    expect(Number(largeDosa!.nutrition!.caloriesKcal)).toBeGreaterThan(
      Number(regularDosa!.nutrition!.caloriesKcal)
    );

    // Multi-filter search: non-veg high-protein lunch <= 650 kcal <= ₹350
    const { token } = await createTestUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    const lunchRes = await getNutritionHandler(
      jsonReq(
        "http://localhost/api/nutrition?min_protein=20&max_calories=650&max_price=350&meal_type=lunch&diet=nonveg&allow_diet_switch=true",
        "GET",
        undefined,
        token
      )
    );
    expect(lunchRes.status).toBe(200);
    const lunchBody = await lunchRes.json();
    const dishes = lunchBody.data.nutrition.dishes as Array<{
      price: number;
      allergens: string[];
      mealTypes: string[];
      nutrition: { calories: number | null; proteinG: number | null };
    }>;
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      expect(d.price).toBeLessThanOrEqual(350);
      expect(d.allergens).not.toContain("peanut");
      expect(d.mealTypes).toContain("lunch");
      expect(d.nutrition.proteinG).toBeGreaterThanOrEqual(20);
      expect(d.nutrition.calories).toBeLessThanOrEqual(650);
    }
  });

  it("2. Tracks Today's Nutrition across placed orders (excluding abandoned carts/cancelled), manual logs, goals & local timezone boundaries", async () => {
    const { token, user } = await createTestUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1500,
    });

    // Save explicit user goals + timezone
    const goalRes = await putGoalsHandler(
      jsonReq(
        "http://localhost/api/nutrition/goals",
        "PUT",
        {
          dailyCalorieGoal: 2000,
          dailyProteinGoal: 100,
          timezone: "Asia/Kolkata",
        },
        token
      )
    );
    expect(goalRes.status).toBe(200);

    // Find a safe veg dish and add to cart (abandoned cart MUST NOT count)
    const dish = await prisma.dish.findFirst({
      where: {
        restaurant: { isOpen: true, city: "Bengaluru" },
        vegType: "veg",
        allergens: { equals: [] },
        price: { lte: 300 },
      },
      include: { nutrition: true },
    });
    expect(dish).not.toBeNull();

    const addCartRes = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: dish!.id, quantity: 2, mode: "set" },
        token
      )
    );
    expect(addCartRes.status).toBe(201);

    const beforeOrderRes = await getTodayHandler(
      jsonReq("http://localhost/api/nutrition/today?tz=Asia/Kolkata", "GET", undefined, token)
    );
    const beforeTracker = (await beforeOrderRes.json()).data.tracker;
    expect(beforeTracker.completedOrderCount).toBe(0);
    expect(beforeTracker.consumed.calories).toBeNull();

    // Place order -> completed order counts (2x calories!)
    const prevRes = await previewOrderHandler(
      jsonReq("http://localhost/api/orders/preview", "POST", {}, token)
    );
    const confId = (await prevRes.json()).data.preview.confirmationId;
    const orderRes = await placeOrderHandler(
      jsonReq("http://localhost/api/orders", "POST", { confirmationId: confId }, token)
    );
    expect(orderRes.status).toBe(201);
    const placedOrder = (await orderRes.json()).data.order;

    const unitCal = Number(dish!.nutrition!.caloriesKcal);
    const afterOrderRes = await getTodayHandler(
      jsonReq("http://localhost/api/nutrition/today?tz=Asia/Kolkata", "GET", undefined, token)
    );
    const afterTracker = (await afterOrderRes.json()).data.tracker;
    expect(afterTracker.completedOrderCount).toBe(1);
    expect(afterTracker.consumed.calories).toBeCloseTo(Math.round(unitCal * 2), 0);
    expect(afterTracker.progress.calories.goal).toBe(2000);
    expect(afterTracker.progress.calories.remaining).toBe(
      Math.max(0, 2000 - afterTracker.consumed.calories)
    );

    // Log manual outside meal -> distinguishes MANUAL vs TWIGGY_ORDER
    const logRes = await postLogHandler(
      jsonReq(
        "http://localhost/api/nutrition/logs",
        "POST",
        {
          mealName: "Homemade Oats & Whey Shake",
          mealType: "breakfast",
          servingSize: "1 bowl",
          caloriesKcal: 350,
          proteinGrams: 28,
        },
        token
      )
    );
    expect(logRes.status).toBe(201);
    const logId = (await logRes.json()).data.log.id as string;

    const combinedRes = await getTodayHandler(
      jsonReq("http://localhost/api/nutrition/today?tz=Asia/Kolkata", "GET", undefined, token)
    );
    const combinedTracker = (await combinedRes.json()).data.tracker;
    expect(combinedTracker.manualMealCount).toBe(1);
    expect(combinedTracker.consumed.calories).toBeCloseTo(
      Math.round(unitCal * 2) + 350,
      0
    );
    expect(
      combinedTracker.entries.map((e: { sourceType: string }) => e.sourceType).sort()
    ).toEqual(["MANUAL", "TWIGGY_ORDER"]);

    // Local timezone date boundary check (IST midnight 2026-12-25T18:30:00Z is 2026-12-26 00:00 IST)
    const istRange = getLocalDayRange("2026-12-25", "Asia/Kolkata");
    const nyRange = getLocalDayRange("2026-12-25", "America/New_York");
    expect(istRange.startUtc.toISOString()).toBe("2026-12-24T18:30:00.000Z");
    expect(nyRange.startUtc.toISOString()).toBe("2026-12-25T05:00:00.000Z");

    // Cancelling the order removes it from completed intake; deleting manual log clears it
    const cancelRes = await cancelOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${placedOrder.id}/cancel`,
        "POST",
        { reason: "Changed plan" },
        token
      ),
      { params: Promise.resolve({ id: placedOrder.id }) }
    );
    expect(cancelRes.status).toBe(200);
    const delRes = await deleteLogHandler(
      jsonReq(`http://localhost/api/nutrition/logs/${logId}`, "DELETE", undefined, token),
      { params: Promise.resolve({ id: logId }) }
    );
    expect(delRes.status).toBe(200);

    const finalRes = await getTodayHandler(
      jsonReq("http://localhost/api/nutrition/today?tz=Asia/Kolkata", "GET", undefined, token)
    );
    const finalTracker = (await finalRes.json()).data.tracker;
    expect(finalTracker.completedOrderCount).toBe(0);
    expect(finalTracker.manualMealCount).toBe(0);
    expect(finalTracker.consumed.calories).toBeNull();
    expect(user.id).toBeTruthy();
  });

  it("3. Handles veg->nonveg & nonveg->veg replacement with explicit confirmation, price/nutrition diffs, restaurant switches, allergen blocks & Jain conflicts", async () => {
    // Find a restaurant serving BOTH veg and nonveg safe dishes (no peanuts)
    const restaurants = await prisma.restaurant.findMany({
      where: { isOpen: true, city: "Bengaluru" },
      include: { dishes: true },
    });

    const mixedRest = restaurants.find(
      (r) =>
        r.dishes.some((d) => d.vegType === "veg" && !d.allergens.includes("peanut")) &&
        r.dishes.some((d) => d.vegType === "nonveg" && !d.allergens.includes("peanut"))
    );
    const vegOnlyRest = restaurants.find(
      (r) =>
        r.dishes.some((d) => d.vegType === "veg" && !d.allergens.includes("peanut")) &&
        !r.dishes.some((d) => d.vegType === "nonveg")
    );
    const peanutDish = restaurants
      .flatMap((r) => r.dishes)
      .find((d) => d.allergens.includes("peanut"))!;

    expect(mixedRest).toBeTruthy();
    expect(vegOnlyRest).toBeTruthy();

    const vegDishSame = mixedRest!.dishes.find(
      (d) => d.vegType === "veg" && !d.allergens.includes("peanut")
    )!;
    const chickenDishSame = mixedRest!.dishes.find(
      (d) => d.vegType === "nonveg" && !d.allergens.includes("peanut")
    )!;

    // Case A: Veg user adds veg dish -> previews veg-to-nonveg swap -> confirms -> permanent profile stays "veg"
    const { token: vegToken, user: vegUser } = await createTestUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: vegDishSame.id, quantity: 2 },
        vegToken
      )
    );

    const previewRes = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "preview",
          sourceDishId: vegDishSame.id,
          targetDishId: chickenDishSame.id,
          targetQuantity: 2,
          requestedOrderDiet: "nonveg",
        },
        vegToken
      )
    );
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()).data.preview;
    expect(previewBody.requiresConfirmation).toBe(true);
    expect(previewBody.restaurantChanged).toBe(false);
    expect(previewBody.targetDish.dishId).toBe(chickenDishSame.id);

    // Cart must NOT have mutated during preview!
    const cartMid = await prisma.cart.findUnique({
      where: { userId: vegUser.id },
      include: { items: true },
    });
    expect(cartMid?.items[0].dishId).toBe(vegDishSame.id);

    // Allergen violation still strictly blocked even during veg->nonveg switch!
    const peanutAttempt = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "preview",
          sourceDishId: vegDishSame.id,
          targetDishId: peanutDish.id,
          requestedOrderDiet: "nonveg",
        },
        vegToken
      )
    );
    expect(peanutAttempt.status).toBe(422);

    // Confirm veg -> nonveg replacement
    const confirmRes = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "confirm",
          sourceDishId: vegDishSame.id,
          targetDishId: chickenDishSame.id,
          targetQuantity: 2,
          requestedOrderDiet: "nonveg",
        },
        vegToken
      )
    );
    expect(confirmRes.status).toBe(200);
    const confirmJson = await confirmRes.json();
    expect(confirmJson.data.cart.items[0].dishId).toBe(chickenDishSame.id);
    expect(confirmJson.data.cart.items[0].quantity).toBe(2);

    // Permanent profile diet MUST STILL be "veg"!
    const freshPref = await prisma.userPreference.findUnique({
      where: { userId: vegUser.id },
    });
    expect(freshPref?.diet).toBe("veg");

    // Non-veg -> Veg switch back confirmation
    const backRes = await confirmCartModificationForUser(vegUser, {
      action: "confirm",
      sourceDishId: chickenDishSame.id,
      targetDishId: vegDishSame.id,
      targetQuantity: 1,
      requestedOrderDiet: "veg",
    });
    expect(backRes.cart.items[0].dishId).toBe(vegDishSame.id);

    // Case B: Cross-restaurant unavailability check (veg-only restaurant cannot silently switch!)
    const vegOnlyDish = vegOnlyRest!.dishes.find(
      (d) => d.vegType === "veg" && !d.allergens.includes("peanut")
    )!;
    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: vegOnlyDish.id, quantity: 1, replaceCart: true },
        vegToken
      )
    );

    const crossPreviewRes = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "preview",
          sourceDishId: vegOnlyDish.id,
          targetDishId: chickenDishSame.id,
          requestedOrderDiet: "nonveg",
        },
        vegToken
      )
    );
    expect(crossPreviewRes.status).toBe(200);
    const crossPreview = (await crossPreviewRes.json()).data.preview;
    expect(crossPreview.restaurantChanged).toBe(true);
    expect(crossPreview.requiresRestaurantSwitchConfirmation).toBe(true);

    const blockedCrossConfirm = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "confirm",
          sourceDishId: vegOnlyDish.id,
          targetDishId: chickenDishSame.id,
          requestedOrderDiet: "nonveg",
          confirmRestaurantSwitch: false,
        },
        vegToken
      )
    );
    expect(blockedCrossConfirm.status).toBe(409);

    // Non-existent replacement dish query returns 404 REPLACEMENT_UNAVAILABLE
    const missingRes = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "preview",
          sourceDishId: vegOnlyDish.id,
          targetQuery: "Nonexistent Unicorn Steak 999",
          requestedOrderDiet: "nonveg",
        },
        vegToken
      )
    );
    expect(missingRes.status).toBe(404);

    // Case C: Jain restriction conflict requires explicit confirmation
    const { token: jainToken } = await createTestUser({
      diet: "jain",
      allergens: [],
      city: "Bengaluru",
    });
    const jainDish = mixedRest!.dishes.find((d) => d.vegType === "veg" && d.jainFriendly)!;
    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: jainDish.id, quantity: 1 },
        jainToken
      )
    );

    const jainConflictRes = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "preview",
          sourceDishId: jainDish.id,
          targetDishId: chickenDishSame.id,
          requestedOrderDiet: "nonveg",
          confirmJainOverride: false,
        },
        jainToken
      )
    );
    expect(jainConflictRes.status).toBe(409);
    expect((await jainConflictRes.json()).error.code).toBe("JAIN_ORDER_CONFLICT");

    const jainOverrideOk = await cartModifyHandler(
      jsonReq(
        "http://localhost/api/cart/modify",
        "POST",
        {
          action: "preview",
          sourceDishId: jainDish.id,
          targetDishId: chickenDishSame.id,
          requestedOrderDiet: "nonveg",
          confirmJainOverride: true,
        },
        jainToken
      )
    );
    expect(jainOverrideOk.status).toBe(200);
  });

  it("4. Gemini agent understands Hindi/Hinglish/English nutrition + replacement intents and blocks silent swaps", async () => {
    const hinglishSignals = extractIntentSignals(
      "Aaj mujhe 600 calories ke andar high protein lunch chahiye"
    );
    expect(hinglishSignals.nutrition.maxCalories).toBe(600);
    expect(hinglishSignals.nutrition.minProteinG).toBe(20);
    expect(hinglishSignals.nutrition.mealType).toBe("lunch");

    const modSignals = extractIntentSignals(
      "Veg biryani ki jagah chicken biryani kar do"
    );
    expect(modSignals.modification.isModificationRequest).toBe(true);
    expect(modSignals.modification.sourceQuery).toMatch(/veg biryani/i);
    expect(modSignals.modification.targetQuery).toMatch(/chicken biryani/i);
    expect(modSignals.requestedDiet).toBe("nonveg");

    // Multi-turn silent-swap prevention & confirmation in PostgreSQL
    const restaurants = await prisma.restaurant.findMany({
      where: { isOpen: true },
      include: { dishes: true },
    });
    const biryaniRest = restaurants.find(
      (r) =>
        r.dishes.some((d) => /biryani/i.test(d.name) && d.vegType === "veg") &&
        r.dishes.some((d) => /chicken.*biryani/i.test(d.name) && d.vegType === "nonveg")
    );
    expect(biryaniRest).toBeTruthy();

    const vegBiryani = biryaniRest!.dishes.find(
      (d) => /biryani/i.test(d.name) && d.vegType === "veg"
    )!;
    const chickenBiryani = biryaniRest!.dishes.find(
      (d) => /chicken.*biryani/i.test(d.name) && d.vegType === "nonveg"
    )!;

    const { token, user } = await createTestUser({
      diet: "veg",
      allergens: [],
      city: biryaniRest!.city,
    });

    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: vegBiryani.id, quantity: 1 },
        token
      )
    );

    // Turn 1: User asks in Hinglish to swap veg biryani -> chicken biryani; silent swap MUST be blocked in same turn!
    const modTurn = await runGenieAgentTurn({
      userId: user.id,
      language: "hi-IN",
      message: `${vegBiryani.name} ki jagah chicken biryani kar do`,
      modelClient: createScriptedClient([
        // Simulate misbehaving model attempting immediate swap on Turn 1 -> Guardrail MUST block!
        () =>
          fcTurn("add_to_cart", {
            dish_id: chickenBiryani.id,
            quantity: 1,
            replace_cart: true,
          }),
        () =>
          textTurn(
            "आपकी वेज बिरयानी की जगह चिकन बिरयानी उपलब्ध है। इसकी कीमत और पोषण जानकारी बदल जाएगी। क्या मैं इसे बदल दूँ?"
          ),
      ]),
    });

    expect(modTurn.toolTrace.some((t) => t.errorCode === "MODIFICATION_CONFIRMATION_REQUIRED")).toBe(
      true
    );
    const cartUnchanged = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });
    expect(cartUnchanged?.items[0].dishId).toBe(vegBiryani.id);

    // Turn 2: User explicitly confirms in Hindi -> confirmed modification applies cleanly to cart!
    const confirmTurn = await runGenieAgentTurn({
      userId: user.id,
      conversationId: modTurn.conversationId,
      language: "hi-IN",
      message: "हाँ, बदल दें।",
      modelClient: createScriptedClient([
        () => fcTurn("view_cart", {}),
        (input) => {
          expect(input.systemInstruction).toContain(
            "CONFIRMED_CART_MODIFICATION_APPLIED"
          );
          return textTurn("चिकन बिरयानी आपकी कार्ट में अपडेट कर दी गई है।");
        },
      ]),
    });

    expect(confirmTurn.reply).toContain("चिकन बिरयानी");
    const cartSwapped = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: { include: { dish: true } } },
    });
    expect(cartSwapped?.items[0].dishId).not.toBe(vegBiryani.id);
    expect(cartSwapped?.items[0].dish.vegType).toBe("nonveg");
    expect(cartSwapped?.items[0].dish.name.toLowerCase()).toContain("chicken biryani");
  });
});
