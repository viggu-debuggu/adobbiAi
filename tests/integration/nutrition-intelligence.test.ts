import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as signupHandler } from "@/app/api/auth/signup/route";
import { POST as addCartItemHandler } from "@/app/api/cart/items/route";
import { GET as getCartHandler } from "@/app/api/cart/route";
import { POST as compareDishesHandler } from "@/app/api/dishes/compare/route";
import {
  GET as getNutritionHandler,
  POST as postNutritionHandler,
} from "@/app/api/nutrition/route";
import { POST as previewOrderHandler } from "@/app/api/orders/preview/route";
import { POST as placeOrderHandler } from "@/app/api/orders/route";
import { GET as getOrderHandler } from "@/app/api/orders/[id]/route";
import { buildVerifiedIntelligenceContext } from "@/agent/intelligence-context";
import { extractIntentSignals } from "@/agent/intent-parser";
import { requireAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  aggregateCartOrOrderNutrition,
  formatDishNutrition,
  upsertVerifiedDishNutrition,
} from "@/lib/nutrition-service";
import { runBulkNutritionEnrichment } from "@/lib/nutrition-enrichment";
import { UsdaFoodDataClient } from "@/lib/nutrition-providers/usda-fdc";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  token?: string,
  extraHeaders?: Record<string, string>
): NextRequest {
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers["authorization"] = `Bearer ${token}`;

  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("Nutrition Intelligence Suite (isolated test DB)", () => {
  const createdUserIds: string[] = [];
  const seededNutritionDishIds: string[] = [];
  const previousAdminKey = process.env.ADMIN_API_KEY;

  let dishVerified = { id: "", name: "" };
  let dishEstimated = { id: "", name: "" };
  let dishMissing = { id: "", name: "" };

  beforeAll(async () => {
    process.env.ADMIN_API_KEY = "test-admin-nutrition-secret";

    const openRestaurants = await prisma.restaurant.findMany({
      where: { isOpen: true, city: "Bengaluru" },
      include: { dishes: true },
    });

    for (const r of openRestaurants) {
      const safe = r.dishes.filter(
        (d) => d.vegType === "veg" && d.allergens.length === 0 && d.price <= 300
      );
      if (safe.length >= 3) {
        dishVerified = { id: safe[0].id, name: safe[0].name };
        dishEstimated = { id: safe[1].id, name: safe[1].name };
        dishMissing = { id: safe[2].id, name: safe[2].name };
        break;
      }
    }

    if (!dishVerified.id || !dishEstimated.id || !dishMissing.id) {
      throw new Error("Missing 3 Bengaluru veg safe dishes for Nutrition tests");
    }

    // Seed verified and estimated records for dishes 1 and 2; leave dish 3 unavailable
    await upsertVerifiedDishNutrition({
      dishId: dishVerified.id,
      calories: 320,
      proteinG: 14.5,
      carbsG: 42,
      fatG: 9,
      saturatedFatG: 2.5,
      fiberG: 5,
      sugarG: 3,
      sodiumMg: 410,
      servingSize: "1 plate (260g)",
      measurementUnit: "per serving",
      verificationStatus: "VERIFIED",
      isVerified: true,
      source: "FSSAI Lab Analysis",
    });
    seededNutritionDishIds.push(dishVerified.id);

    await upsertVerifiedDishNutrition({
      dishId: dishEstimated.id,
      calories: 180,
      proteinG: 4,
      carbsG: 28,
      fatG: 6,
      saturatedFatG: 3.5,
      fiberG: 0,
      sugarG: 0,
      sodiumMg: 90,
      servingSize: "1 cup (150ml)",
      measurementUnit: "per cup",
      verificationStatus: "ESTIMATED",
      isVerified: false,
      source: "ICMR Standard Portion Estimate",
    });
    seededNutritionDishIds.push(dishEstimated.id);

    // Ensure dish 3 has no nutrition row during this suite, then restore in afterAll
    seededNutritionDishIds.push(dishMissing.id);
    await prisma.dishNutrition.deleteMany({
      where: { dishId: dishMissing.id },
    });
  });

  afterAll(async () => {
    process.env.ADMIN_API_KEY = previousAdminKey;
    if (seededNutritionDishIds.length > 0) {
      await prisma.dishNutrition.deleteMany({
        where: { dishId: { in: seededNutritionDishIds } },
      });
      await runBulkNutritionEnrichment({
        dishIds: seededNutritionDishIds,
        forceRefreshEstimates: true,
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  async function signupTester(name: string) {
    const email = `nutr_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const res = await signupHandler(
      jsonReq("http://localhost/api/auth/signup", "POST", {
        email,
        password: "Password123!",
        fullName: name,
        city: "Bengaluru",
        diet: "veg",
        allergens: [],
        budget: 1500,
        deliveryAddress: "12 MG Road, Bengaluru",
      })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    createdUserIds.push(json.data.user.id);
    return {
      token: json.data.token as string,
      userId: json.data.user.id as string,
    };
  }

  it("1. Handles zero nutrients, invalid negative inputs, and verified vs estimated status cleanly", async () => {
    // Zero sugar and zero fiber are preserved accurately as 0 (not treated as null/unavailable)
    const zeroNut = formatDishNutrition({
      calories: 180,
      proteinG: 4,
      carbsG: 28,
      fatG: 6,
      saturatedFatG: 3.5,
      fiberG: 0,
      sugarG: 0,
      sodiumMg: 90,
      servingSize: "1 cup",
      measurementUnit: "per cup",
      ingredients: [],
      isVerified: false,
      verificationStatus: "ESTIMATED",
      source: "ICMR Standard Portion Estimate",
      updatedAt: new Date(),
    });
    expect(zeroNut.available).toBe(true);
    expect(zeroNut.isEstimated).toBe(true);
    expect(zeroNut.isVerified).toBe(false);
    expect(zeroNut.sugarG).toBe(0);
    expect(zeroNut.fiberG).toBe(0);

    // Unavailable row renders canonical message cleanly
    expect(formatDishNutrition(null).label).toBe(
      "Nutrition information unavailable."
    );

    // Invalid negative nutrition rejected by Zod via admin endpoint
    const badAdminRes = await postNutritionHandler(
      jsonReq(
        "http://localhost/api/nutrition",
        "POST",
        {
          dishId: dishVerified.id,
          saturatedFatG: -1,
          verificationStatus: "VERIFIED",
        },
        undefined,
        { "x-admin-key": "test-admin-nutrition-secret" }
      )
    );
    expect(badAdminRes.status).toBe(400);

    // Unauthenticated customer cannot mutate global DishNutrition without x-admin-key
    const forbiddenRes = await postNutritionHandler(
      jsonReq("http://localhost/api/nutrition", "POST", {
        dishId: dishVerified.id,
        calories: 1,
        verificationStatus: "VERIFIED",
      })
    );
    expect(forbiddenRes.status).toBe(403);
  });

  it("2. Computes cart totals (per-serving x qty), flags incomplete partial carts, freezes order snapshots across later edits, and isolates users", async () => {
    const userA = await signupTester("Nutrition User A");
    const userB = await signupTester("Nutrition User B");

    // Add 2x dishVerified (320 kcal each) + 1x dishEstimated (180 kcal) -> mixed complete total = 820 kcal
    expect(
      (
        await addCartItemHandler(
          jsonReq(
            "http://localhost/api/cart/items",
            "POST",
            { dishId: dishVerified.id, quantity: 2 },
            userA.token
          )
        )
      ).status
    ).toBe(201);
    expect(
      (
        await addCartItemHandler(
          jsonReq(
            "http://localhost/api/cart/items",
            "POST",
            { dishId: dishEstimated.id, quantity: 1 },
            userA.token
          )
        )
      ).status
    ).toBe(201);

    const mixedCartJson = await (
      await getCartHandler(
        jsonReq("http://localhost/api/cart", "GET", undefined, userA.token)
      )
    ).json();
    const mixedSum = mixedCartJson.data.cart.nutritionSummary;
    expect(mixedSum.completeness).toBe("COMPLETE");
    expect(mixedSum.isComplete).toBe(true);
    expect(mixedSum.hasEstimatedValues).toBe(true);
    expect(mixedSum.totals.calories).toBe(2 * 320 + 180); // 820
    expect(mixedSum.totals.proteinG).toBe(2 * 14.5 + 4); // 33
    expect(mixedSum.totals.saturatedFatG).toBe(2 * 2.5 + 3.5); // 8.5

    // Now add 1x dishMissing -> completeness MUST downgrade to PARTIAL and identify missing dish
    expect(
      (
        await addCartItemHandler(
          jsonReq(
            "http://localhost/api/cart/items",
            "POST",
            { dishId: dishMissing.id, quantity: 1 },
            userA.token
          )
        )
      ).status
    ).toBe(201);

    const partialCartJson = await (
      await getCartHandler(
        jsonReq("http://localhost/api/cart", "GET", undefined, userA.token)
      )
    ).json();
    const partialSum = partialCartJson.data.cart.nutritionSummary;
    expect(partialSum.completeness).toBe("PARTIAL");
    expect(partialSum.isComplete).toBe(false);
    expect(partialSum.missingDishes).toContain(dishMissing.name);

    // Genie context includes VERIFIED_CART_NUTRITION cleanly (even on Hinglish query)
    const authedA = await requireAuthenticatedUser(
      jsonReq("http://localhost/api/auth/me", "GET", undefined, userA.token)
    );
    const agentCtx = await buildVerifiedIntelligenceContext(
      authedA,
      "Mere order mein kitna protein hai?",
      extractIntentSignals("Mere order mein kitna protein hai?")
    );
    expect(agentCtx).toContain("VERIFIED_CART_NUTRITION");
    expect(agentCtx).toContain("PARTIAL");

    // Place order with frozen nutrition snapshot at checkout
    const prevJson = await (
      await previewOrderHandler(
        jsonReq("http://localhost/api/orders/preview", "POST", {}, userA.token)
      )
    ).json();
    const placeRes = await placeOrderHandler(
      jsonReq(
        "http://localhost/api/orders",
        "POST",
        { confirmationId: prevJson.data.preview.confirmationId },
        userA.token
      )
    );
    expect(placeRes.status).toBe(201);
    const placedOrder = (await placeRes.json()).data.order;
    expect(placedOrder.nutritionSummary.totals.calories).toBe(820);
    expect(placedOrder.nutritionSummary.completeness).toBe("PARTIAL");

    // Later administrator update mutates live DishNutrition for dishVerified (320 -> 999 kcal)
    await upsertVerifiedDishNutrition({
      dishId: dishVerified.id,
      calories: 999,
      proteinG: 88,
      servingSize: "1 plate (260g)",
      verificationStatus: "VERIFIED",
      isVerified: true,
      source: "Updated Recipe Later",
    });

    // Historical completed order MUST preserve original checkout snapshot (820 kcal, NOT mutated)
    const histRes = await getOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${placedOrder.id}`,
        "GET",
        undefined,
        userA.token
      ),
      { params: Promise.resolve({ id: placedOrder.id }) }
    );
    expect(histRes.status).toBe(200);
    const histOrder = (await histRes.json()).data.order;
    expect(histOrder.nutritionSummary.totals.calories).toBe(820);
    expect(histOrder.nutritionSummary.totals.proteinG).toBe(33);
    const histItem = histOrder.items.find(
      (i: { dishId: string }) => i.dishId === dishVerified.id
    );
    expect(histItem.nutritionSnapshot.calories).toBe(320);

    // User isolation: User B cannot access User A's completed order nutrition snapshot
    const crossUserOrder = await getOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${placedOrder.id}`,
        "GET",
        undefined,
        userB.token
      ),
      { params: Promise.resolve({ id: placedOrder.id }) }
    );
    expect(crossUserOrder.status).toBe(403);
  });

  it("3. Compares serving sizes honestly and searches nutrition catalog with verified vs estimated values", async () => {
    const user = await signupTester("Comparison Tester");

    const cmpRes = await compareDishesHandler(
      jsonReq(
        "http://localhost/api/dishes/compare",
        "POST",
        { dishIds: [dishVerified.id, dishEstimated.id, dishMissing.id] },
        user.token
      )
    );
    expect(cmpRes.status).toBe(200);
    const cmpJson = await cmpRes.json();
    // Serving sizes differ ("1 plate (260g)" vs "1 cup (150ml)") -> explicit warning note surfaced!
    expect(cmpJson.data.comparison.servingSizeNote).toMatch(/serving size/i);

    const searchRes = await getNutritionHandler(
      jsonReq(
        "http://localhost/api/nutrition?min_protein=1",
        "GET",
        undefined,
        user.token
      )
    );
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(searchJson.data.nutrition.estimatedDishesInCatalog).toBeGreaterThanOrEqual(
      1
    );

    // Pure math check on empty & all-missing aggregation
    const unavailableAgg = aggregateCartOrOrderNutrition([
      {
        dishName: "Mystery Item",
        quantity: 2,
        nutrition: formatDishNutrition(null),
      },
    ]);
    expect(unavailableAgg.completeness).toBe("UNAVAILABLE");
    expect(unavailableAgg.statusLabel).toBe("Nutrition information unavailable.");
    expect(unavailableAgg.totals.calories).toBeNull();
  });

  it("4. Runs repeatable batched enrichment, caches USDA FDC lookups, preserves VERIFIED records, and prevents duplicates", async () => {
    const tmpCache = path.join(os.tmpdir(), `fdc-cache-${Date.now()}.json`);
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCalls += 1;
      return new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 173417,
              description: "Cheese, cottage / paneer mock USDA",
              foodNutrients: [
                { nutrientNumber: "208", value: 270 },
                { nutrientNumber: "203", value: 19 },
                { nutrientNumber: "205", value: 3.5 },
                { nutrientNumber: "204", value: 21 },
                { nutrientNumber: "606", value: 13 },
                { nutrientNumber: "291", value: 0 },
                { nutrientNumber: "269", value: 2.5 },
                { nutrientNumber: "307", value: 30 },
              ],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const client = new UsdaFoodDataClient({
      apiKey: "test-usda-key",
      cachePath: tmpCache,
      minIntervalMs: 0,
      fetchImpl: mockFetch,
    });

    // Lookup twice -> 2nd lookup must hit cache without making duplicate HTTP requests
    const first = await client.lookupIngredientPer100g("paneer");
    const second = await client.lookupIngredientPer100g("paneer");
    expect(first?.fdcId).toBe(173417);
    expect(second?.fdcId).toBe(173417);
    expect(fetchCalls).toBe(1);

    // Find a documented recipe dish and an undocumented Combo/Thali dish
    const [recipeDish, comboDish] = await Promise.all([
      prisma.dish.findFirst({ where: { name: "Paneer Biryani" } }),
      prisma.dish.findFirst({ where: { name: { contains: "(Combo)" } } }),
    ]);
    if (!recipeDish || !comboDish) {
      throw new Error("Expected Paneer Biryani and Combo dishes in dataset");
    }

    // Ensure dishVerified stays VERIFIED and is NEVER overwritten even with forceRefreshEstimates
    const run1 = await runBulkNutritionEnrichment({
      dishIds: [dishVerified.id, recipeDish.id, comboDish.id],
      batchSize: 25,
      forceRefreshEstimates: true,
      usdaClient: client,
    });
    expect(run1.verifiedPreserved).toBeGreaterThanOrEqual(1);
    expect(run1.errorCount).toBe(0);

    // Running again without forceRefresh skips already-processed dishes (resumable & zero duplicates)
    const run2 = await runBulkNutritionEnrichment({
      dishIds: [dishVerified.id, recipeDish.id, comboDish.id],
      batchSize: 25,
      forceRefreshEstimates: false,
      usdaClient: client,
    });
    expect(run2.verifiedPreserved).toBeGreaterThanOrEqual(1);
    expect(run2.resumedSkipped).toBe(2);

    const [verifiedRow, recipeRow, comboRow] = await Promise.all([
      prisma.dishNutrition.findUnique({ where: { dishId: dishVerified.id } }),
      prisma.dishNutrition.findUnique({ where: { dishId: recipeDish.id } }),
      prisma.dishNutrition.findUnique({ where: { dishId: comboDish.id } }),
    ]);
    expect(verifiedRow?.verificationStatus).toBe("VERIFIED");
    expect(recipeRow?.verificationStatus).toBe("ESTIMATED");
    expect(comboRow?.verificationStatus).toBe("ESTIMATED");
    expect(comboRow?.estimationMethod).toBe("DISH_CATEGORY_COMBO_ESTIMATE");
    expect(comboRow?.requiresManualReview).toBe(true);
    expect(comboRow?.confidenceLevel).toBe("LOW");

    if (fs.existsSync(tmpCache)) fs.unlinkSync(tmpCache);
  });
});
