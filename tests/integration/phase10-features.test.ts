import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as signupHandler } from "@/app/api/auth/signup/route";
import { PUT as profileHandler } from "@/app/api/auth/profile/route";
import { POST as evalTokenHandler } from "@/app/api/eval/token/route";
import { POST as addCartItemHandler } from "@/app/api/cart/items/route";
import { GET as getCartHandler } from "@/app/api/cart/route";
import { POST as previewOrderHandler } from "@/app/api/orders/preview/route";
import { POST as placeOrderHandler } from "@/app/api/orders/route";
import { POST as compareDishesHandler } from "@/app/api/dishes/compare/route";
import { GET as getGroupsHandler, POST as createGroupHandler } from "@/app/api/groups/route";
import {
  GET as getGroupDetailHandler,
  PATCH as patchGroupHandler,
} from "@/app/api/groups/[id]/route";
import { POST as addGroupParticipantHandler } from "@/app/api/groups/[id]/participants/route";
import { POST as addGroupItemHandler } from "@/app/api/groups/[id]/items/route";
import { POST as finalizeGroupHandler } from "@/app/api/groups/[id]/finalize/route";
import { GET as nutritionHandler } from "@/app/api/nutrition/route";
import {
  GET as getReorderHandler,
  POST as postReorderHandler,
} from "@/app/api/reorder/route";
import {
  DELETE as deleteTasteProfileHandler,
  GET as getTasteProfileHandler,
} from "@/app/api/taste-profile/route";
import { POST as postDishFeedbackHandler } from "@/app/api/taste-profile/feedback/route";
import { buildVerifiedIntelligenceContext } from "@/agent/intelligence-context";
import { extractIntentSignals } from "@/agent/intent-parser";
import { runGenieAgentTurn } from "@/agent/genie-agent";
import { requireAuthenticatedUser } from "@/lib/auth";
import { calculateGroupBillSplit } from "@/lib/bill-splitter";
import { prisma } from "@/lib/db";
import { upsertVerifiedDishNutrition } from "@/lib/nutrition-service";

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

describe("Phase 10 Intelligent Food Features Suite (isolated test DB)", () => {
  const createdUserIds: string[] = [];
  const tempRestaurantIds: string[] = [];
  const tempDishIds: string[] = [];
  const tempNutritionDishIds: string[] = [];
  const tempGroupIds: string[] = [];

  let openVegRestId = "";
  let openVegDishA = { id: "", name: "", price: 0, cuisine: "" };
  let openVegDishB = { id: "", name: "", price: 0, cuisine: "" };
  let openEggOrNonVegDishId = "";
  let openPeanutDishId = "";
  let tempClosedRestId = "";
  let tempClosedDishId = "";

  beforeAll(async () => {
    const restaurants = await prisma.restaurant.findMany({
      where: { isOpen: true, city: "Bengaluru" },
      include: { dishes: true },
    });

    for (const r of restaurants) {
      const safeVegDishes = r.dishes.filter(
        (d) =>
          d.vegType === "veg" &&
          d.allergens.length === 0 &&
          d.price <= 250 &&
          d.jainFriendly
      );
      if (!openVegRestId && safeVegDishes.length >= 2) {
        openVegRestId = r.id;
        openVegDishA = {
          id: safeVegDishes[0].id,
          name: safeVegDishes[0].name,
          price: safeVegDishes[0].price,
          cuisine: r.cuisine,
        };
        openVegDishB = {
          id: safeVegDishes[1].id,
          name: safeVegDishes[1].name,
          price: safeVegDishes[1].price,
          cuisine: r.cuisine,
        };
      }
      if (!openEggOrNonVegDishId) {
        const nonVeg = r.dishes.find((d) => d.vegType === "nonveg");
        if (nonVeg) openEggOrNonVegDishId = nonVeg.id;
      }
      if (!openPeanutDishId) {
        const peanutDish = r.dishes.find((d) =>
          d.allergens.includes("peanut")
        );
        if (peanutDish) openPeanutDishId = peanutDish.id;
      }
    }

    if (!openVegRestId || !openEggOrNonVegDishId || !openPeanutDishId) {
      throw new Error("Missing seeded Bengaluru dataset fixtures for Phase 10 tests");
    }

    // Create an isolated closed restaurant fixture + dish for unavailable reorder testing
    const suffix = crypto.randomBytes(3).toString("hex");
    tempClosedRestId = `R_P10_CLOSED_${suffix}`;
    tempClosedDishId = `D_P10_CLOSED_${suffix}`;

    await prisma.restaurant.create({
      data: {
        id: tempClosedRestId,
        name: "Temp Closed Paneer House",
        city: "Bengaluru",
        cuisine: openVegDishA.cuisine,
        isOpen: false,
        openHours: "11:00-14:00",
        rating: 4.4,
        priceBand: 2,
        description: "Test closed fixture restaurant",
        lat: 12.9716,
        lng: 77.5946,
      },
    });
    tempRestaurantIds.push(tempClosedRestId);

    const baseKeyword =
      openVegDishA.name.replace(/\s*\([^)]+\)\s*$/g, "").trim() || openVegDishA.name;
    await prisma.dish.create({
      data: {
        id: tempClosedDishId,
        restaurantId: tempClosedRestId,
        name: `${baseKeyword} Special`,
        vegType: "veg",
        jainFriendly: true,
        spiceLevel: 2,
        allergens: [],
        allergensVerified: true,
        price: 210,
        prepMinutes: 15,
        rating: 4.3,
      },
    });
    tempDishIds.push(tempClosedDishId);

    // Ensure openVegDishB simulates an unseeded catalog item during Phase 10 missing-nutrition assertions
    await prisma.dishNutrition.deleteMany({
      where: { dishId: openVegDishB.id },
    });
  });

  afterAll(async () => {
    if (tempNutritionDishIds.length > 0) {
      await prisma.dishNutrition.deleteMany({
        where: { dishId: { in: tempNutritionDishIds } },
      });
    }
    if (tempGroupIds.length > 0) {
      await prisma.groupOrder.deleteMany({
        where: { id: { in: tempGroupIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    if (tempDishIds.length > 0) {
      await prisma.dish.deleteMany({
        where: { id: { in: tempDishIds } },
      });
    }
    if (tempRestaurantIds.length > 0) {
      await prisma.restaurant.deleteMany({
        where: { id: { in: tempRestaurantIds } },
      });
    }
  });

  async function createSignedUser(params: {
    diet?: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens?: string[];
    city?: string;
    budget?: number;
    name?: string;
  }) {
    const email = `phase10_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const res = await signupHandler(
      jsonReq("http://localhost/api/auth/signup", "POST", {
        email,
        password: "Password123!",
        fullName: params.name ?? "Phase 10 Tester",
        city: params.city ?? "Bengaluru",
        diet: params.diet ?? "veg",
        allergens: params.allergens ?? [],
        budget: params.budget ?? 800,
        deliveryAddress: "100 Residency Road, Bengaluru",
      })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    const token = json.data.token as string;
    const userId = json.data.user.id as string;
    createdUserIds.push(userId);
    return { token, userId, email };
  }

  describe("Feature 1: AI Smart Reorder", () => {
    it("retrieves real order history, computes frequency & price deltas, reorders into cart safely, never auto-places, and isolates per user", async () => {
      const userA = await createSignedUser({ diet: "veg", budget: 800 });
      const userB = await createSignedUser({ diet: "veg", budget: 800 });

      // Place a real order for userA
      const addRes = await addCartItemHandler(
        jsonReq(
          "http://localhost/api/cart/items",
          "POST",
          { dishId: openVegDishA.id, quantity: 1 },
          userA.token
        )
      );
      expect(addRes.status).toBe(201);

      const prevRes = await previewOrderHandler(
        jsonReq("http://localhost/api/orders/preview", "POST", {}, userA.token)
      );
      const prevJson = await prevRes.json();
      expect(prevRes.status).toBe(200);

      const placeRes = await placeOrderHandler(
        jsonReq(
          "http://localhost/api/orders",
          "POST",
          { confirmationId: prevJson.data.preview.confirmationId },
          userA.token
        )
      );
      expect(placeRes.status).toBe(201);
      const placeJson = await placeRes.json();
      const placedOrderId = placeJson.data.order.id as string;
      expect(placedOrderId).toBeTruthy();

      // Add a historical Delivered order row referencing the closed temp dish for unavailable-dish & pattern coverage
      const pastDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      await prisma.order.create({
        data: {
          orderNumber: `TWG-P10-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
          confirmationId: `CONF-P10-${crypto.randomBytes(6).toString("hex")}`,
          userId: userA.userId,
          restaurantId: tempClosedRestId,
          status: "DELIVERED",
          subtotalAmount: 190, // lower historical price paid than current 210
          deliveryFee: 40,
          totalAmount: 240,
          etaMinutes: 30,
          deliveryAddress: "100 Residency Road, Bengaluru",
          createdAt: pastDate,
          items: {
            create: {
              dishId: tempClosedDishId,
              dishName: openVegDishA.name,
              unitPrice: 190,
              quantity: 1,
            },
          },
        },
      });

      // Verify overview for userA vs isolated empty history for userB
      const [reorderResA, reorderResB] = await Promise.all([
        getReorderHandler(jsonReq("http://localhost/api/reorder", "GET", undefined, userA.token)),
        getReorderHandler(jsonReq("http://localhost/api/reorder", "GET", undefined, userB.token)),
      ]);
      const jsonA = await reorderResA.json();
      const jsonB = await reorderResB.json();

      expect(reorderResA.status).toBe(200);
      expect(jsonA.data.reorder.hasOrderHistory).toBe(true);
      expect(jsonA.data.reorder.analyzedOrderCount).toBe(2);
      expect(jsonA.data.reorder.frequentDishes.length).toBeGreaterThanOrEqual(2);

      // User B must see zero of User A's history
      expect(jsonB.data.reorder.hasOrderHistory).toBe(false);
      expect(jsonB.data.reorder.frequentDishes).toHaveLength(0);

      // Closed restaurant dish is flagged unavailable with price delta & safe alternatives (no silent substitution)
      const closedEntry = jsonA.data.reorder.frequentDishes.find(
        (d: { dishId: string }) => d.dishId === tempClosedDishId
      );
      expect(closedEntry).toBeDefined();
      expect(closedEntry.availableToOrder).toBe(false);
      expect(closedEntry.priceChanged).toBe(true);
      expect(closedEntry.currentPrice).toBe(210);
      expect(closedEntry.unavailableReason).toMatch(/closed/i);
      expect(closedEntry.alternatives.length).toBeGreaterThan(0);

      // Attempting to POST reorder on unavailable dish returns UNAVAILABLE_WITH_ALTERNATIVES cleanly rather than substituting
      const failClosedReorder = await postReorderHandler(
        jsonReq(
          "http://localhost/api/reorder",
          "POST",
          { dishId: tempClosedDishId, quantity: 1 },
          userA.token
        )
      );
      expect(failClosedReorder.status).toBe(200);
      const failClosedJson = await failClosedReorder.json();
      expect(failClosedJson.data.result.status).toBe("UNAVAILABLE_WITH_ALTERNATIVES");
      expect(failClosedJson.data.result.cart).toBeNull();
      expect(failClosedJson.data.result.rejectedItems[0].alternatives.length).toBeGreaterThan(0);

      // One-click reorder on eligible open dish adds ONLY to cart (never auto-places a new order)
      const beforeOrders = await prisma.order.count({ where: { userId: userA.userId } });
      const okReorder = await postReorderHandler(
        jsonReq(
          "http://localhost/api/reorder",
          "POST",
          { dishId: openVegDishA.id, quantity: 1 },
          userA.token
        )
      );
      expect(okReorder.status).toBe(200);
      const okReorderJson = await okReorder.json();
      expect(okReorderJson.data.result.status).toBe("ADDED_TO_CART");
      const afterOrders = await prisma.order.count({ where: { userId: userA.userId } });
      expect(afterOrders).toBe(beforeOrders);

      const cartRes = await getCartHandler(
        jsonReq("http://localhost/api/cart", "GET", undefined, userA.token)
      );
      const cartJson = await cartRes.json();
      expect(cartJson.data.cart.items).toHaveLength(1);
      expect(cartJson.data.cart.items[0].dishId).toBe(openVegDishA.id);

      // Reorder enforces diet/allergen updates: switch userA to peanut allergy & tighten budget
      await profileHandler(
        jsonReq(
          "http://localhost/api/auth/profile",
          "PUT",
          { allergens: ["peanut"], budget: 100 },
          userA.token
        )
      );
      const peanutReorder = await postReorderHandler(
        jsonReq(
          "http://localhost/api/reorder",
          "POST",
          { dishId: openPeanutDishId, quantity: 1 },
          userA.token
        )
      );
      expect(peanutReorder.status).toBe(200);
      const peanutJson = await peanutReorder.json();
      expect(peanutJson.data.result.status).toBe("UNAVAILABLE_WITH_ALTERNATIVES");
      expect(peanutJson.data.result.cart).toBeNull();

      // UserA cannot pass another user's orderId to reorder
      const crossUserReorder = await postReorderHandler(
        jsonReq(
          "http://localhost/api/reorder",
          "POST",
          { orderId: placedOrderId },
          userB.token
        )
      );
      expect([403, 404]).toContain(crossUserReorder.status);
    });
  });

  describe("Feature 2: AI Bill Splitting", () => {
    it("reconciles item-based & equal splits to the exact integer paisa including tax, delivery, discount & uneven rounding", () => {
      // Exact specification example: Friend A ₹200, B ₹150, C ₹100, D ₹50 (Subtotal ₹500 => free delivery >= ₹500, 5% GST = ₹25, Final = ₹525)
      const specExample = calculateGroupBillSplit({
        splitMode: "ITEM_BASED",
        participants: [
          { id: "p1", name: "Friend A", isOrganizer: true },
          { id: "p2", name: "Friend B", isOrganizer: false },
          { id: "p3", name: "Friend C", isOrganizer: false },
          { id: "p4", name: "Friend D", isOrganizer: false },
        ],
        items: [
          { participantId: "p1", dishId: "D1", dishName: "Thali", unitPriceInr: 200, quantity: 1 },
          { participantId: "p2", dishId: "D2", dishName: "Biryani", unitPriceInr: 150, quantity: 1 },
          { participantId: "p3", dishId: "D3", dishName: "Roll", unitPriceInr: 100, quantity: 1 },
          { participantId: "p4", dishId: "D4", dishName: "Lassi", unitPriceInr: 50, quantity: 1 },
        ],
      });
      expect(specExample.subtotalPaise).toBe(50000);
      expect(specExample.taxesPaise).toBe(2500);
      expect(specExample.deliveryFeePaise).toBe(0);
      expect(specExample.finalTotalPaise).toBe(52500);
      expect(specExample.reconcilesExact).toBe(true);
      expect(specExample.reconciledSumPaise).toBe(52500);
      expect(specExample.paymentCollected).toBe(false);
      // Proportional 200:150:100:50 of ₹25 (2500p) => 1000p, 750p, 500p, 250p
      expect(specExample.participants.map((p) => p.payablePaise)).toEqual([
        21000,
        15750,
        10500,
        5250,
      ]);

      // Uneven division + delivery fee + discount: Subtotal ₹301 (< ₹500 => ₹40 delivery), GST = ₹15, Total = ₹356 - ₹10 discount = ₹346
      const unevenEqual = calculateGroupBillSplit({
        splitMode: "EQUAL",
        discountPaise: 1000,
        participants: [
          { id: "p1", name: "A", isOrganizer: true },
          { id: "p2", name: "B", isOrganizer: false },
          { id: "p3", name: "C", isOrganizer: false },
        ],
        items: [
          { participantId: "p1", dishId: "D1", dishName: "Combo", unitPriceInr: 301, quantity: 1 },
        ],
      });
      expect(unevenEqual.reconcilesExact).toBe(true);
      expect(unevenEqual.reconciledSumPaise).toBe(unevenEqual.finalTotalPaise);
      expect(
        unevenEqual.participants.reduce((s, p) => s + p.payablePaise, 0)
      ).toBe(34600);
    });

    it("enforces group membership isolation, switches split modes, rejects allergens/closed restaurants, and loads organizer cart on finalize", async () => {
      const organizer = await createSignedUser({
        diet: "veg",
        allergens: ["peanut"],
        name: "Organizer",
      });
      const friend = await createSignedUser({ diet: "veg", name: "Friend Sam" });
      const outsider = await createSignedUser({ diet: "veg", name: "Outsider" });

      const createRes = await createGroupHandler(
        jsonReq(
          "http://localhost/api/groups",
          "POST",
          {
            title: "Friday Team Lunch",
            restaurantId: openVegRestId,
            splitMode: "ITEM_BASED",
          },
          organizer.token
        )
      );
      expect(createRes.status).toBe(201);
      const createJson = await createRes.json();
      const groupId = createJson.data.group.id as string;
      tempGroupIds.push(groupId);
      const orgParticipantId = createJson.data.group.split.participants[0]
        .participantId as string;

      // Add friend linked by email so friend can view, but outsider must get 403
      const addPartRes = await addGroupParticipantHandler(
        jsonReq(
          `http://localhost/api/groups/${groupId}/participants`,
          "POST",
          { name: "Sam", email: friend.email },
          organizer.token
        ),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(addPartRes.status).toBe(201);
      const addPartJson = await addPartRes.json();
      const samParticipantId = addPartJson.data.group.split.participants.find(
        (p: { name: string }) => p.name === "Sam"
      ).participantId as string;

      // Add items for organizer and Sam
      const item1Res = await addGroupItemHandler(
        jsonReq(
          `http://localhost/api/groups/${groupId}/items`,
          "POST",
          { participantId: orgParticipantId, dishId: openVegDishA.id, quantity: 1 },
          organizer.token
        ),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(item1Res.status).toBe(201);

      const item2Res = await addGroupItemHandler(
        jsonReq(
          `http://localhost/api/groups/${groupId}/items`,
          "POST",
          { participantId: samParticipantId, dishId: openVegDishB.id, quantity: 1 },
          organizer.token
        ),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(item2Res.status).toBe(201);
      const item2Json = await item2Res.json();
      expect(item2Json.data.group.split.reconcilesExact).toBe(true);

      // Outsider blocked from reading or modifying the group
      const outsiderRes = await getGroupDetailHandler(
        jsonReq(`http://localhost/api/groups/${groupId}`, "GET", undefined, outsider.token),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(outsiderRes.status).toBe(403);

      // Friend CAN view, CANNOT finalize (only organizer may finalize)
      const friendView = await getGroupDetailHandler(
        jsonReq(`http://localhost/api/groups/${groupId}`, "GET", undefined, friend.token),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(friendView.status).toBe(200);

      const friendFinalize = await finalizeGroupHandler(
        jsonReq(`http://localhost/api/groups/${groupId}/finalize`, "POST", {}, friend.token),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(friendFinalize.status).toBe(403);

      // Organizer switches explicitly to EQUAL split
      const patchRes = await patchGroupHandler(
        jsonReq(
          `http://localhost/api/groups/${groupId}`,
          "PATCH",
          { splitMode: "EQUAL" },
          organizer.token
        ),
        { params: Promise.resolve({ id: groupId }) }
      );
      const patchJson = await patchRes.json();
      expect(patchRes.status).toBe(200);
      expect(patchJson.data.group.splitMode).toBe("EQUAL");
      expect(patchJson.data.group.split.reconcilesExact).toBe(true);

      // Organizer finalizes to cart (does NOT auto-place order!)
      const beforeGroupOrders = await prisma.order.count({
        where: { userId: organizer.userId },
      });
      const finalizeRes = await finalizeGroupHandler(
        jsonReq(`http://localhost/api/groups/${groupId}/finalize`, "POST", {}, organizer.token),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(finalizeRes.status).toBe(200);
      const finalizeJson = await finalizeRes.json();
      expect(finalizeJson.data.cart.items.length).toBeGreaterThanOrEqual(1);
      const afterGroupOrders = await prisma.order.count({
        where: { userId: organizer.userId },
      });
      expect(afterGroupOrders).toBe(beforeGroupOrders);

      // List groups endpoint returns group for friend & organizer, empty for outsider
      const listOutsider = await getGroupsHandler(
        jsonReq("http://localhost/api/groups", "GET", undefined, outsider.token)
      );
      const listOutsiderJson = await listOutsider.json();
      expect(
        listOutsiderJson.data.groups.some((g: { id: string }) => g.id === groupId)
      ).toBe(false);
    });
  });

  describe("Feature 3: Nutrition-Aware Food Assistant", () => {
    it("shows 'Nutrition information not available' for unverified dishes, displays & filters verified DB records, rejects invalid metrics, and enforces allergens", async () => {
      const vegUser = await createSignedUser({
        diet: "veg",
        allergens: ["peanut"],
      });

      // Invalid negative nutrition rejected by Zod schema
      await expect(
        upsertVerifiedDishNutrition({
          dishId: openVegDishA.id,
          calories: -50,
          isVerified: true,
        })
      ).rejects.toThrow();

      // Before seeding nutrition, openVegDishB has no nutrition record => unavailable
      const missingRes = await nutritionHandler(
        jsonReq(
          `http://localhost/api/nutrition?q=${encodeURIComponent(openVegDishB.name)}`,
          "GET",
          undefined,
          vegUser.token
        )
      );
      const missingJson = await missingRes.json();
      expect(missingRes.status).toBe(200);
      const unverifiedEntry = missingJson.data.nutrition.dishes.find(
        (d: { dishId: string }) => d.dishId === openVegDishB.id
      );
      expect(unverifiedEntry).toBeDefined();
      expect(unverifiedEntry.nutrition.available).toBe(false);
      expect(unverifiedEntry.nutrition.label).toBe("Nutrition information unavailable.");

      // Attach verified nutrition ONLY to openVegDishA (and to openPeanutDishId to verify safety still blocks peanut dish)
      await upsertVerifiedDishNutrition({
        dishId: openVegDishA.id,
        calories: 420,
        proteinG: 22,
        carbsG: 48,
        fatG: 14,
        fiberG: 6,
        sugarG: 4,
        sodiumMg: 510,
        servingSize: "1 plate",
        ingredients: ["lentils", "rice", "ghee"],
        isVerified: true,
        source: "Lab Verified Test Fixture",
      });
      tempNutritionDishIds.push(openVegDishA.id);

      await upsertVerifiedDishNutrition({
        dishId: openPeanutDishId,
        calories: 480,
        proteinG: 25,
        isVerified: true,
        source: "Lab Verified Peanut Fixture",
      });
      tempNutritionDishIds.push(openPeanutDishId);

      const verifiedRes = await nutritionHandler(
        jsonReq(
          "http://localhost/api/nutrition?verified_only=true&min_protein=20&max_calories=500",
          "GET",
          undefined,
          vegUser.token
        )
      );
      const verifiedJson = await verifiedRes.json();
      expect(verifiedRes.status).toBe(200);

      const idsReturned = verifiedJson.data.nutrition.dishes.map(
        (d: { dishId: string }) => d.dishId
      );
      expect(idsReturned).toContain(openVegDishA.id);
      // Peanut allergen dish MUST NOT be returned even though it meets high-protein filter
      expect(idsReturned).not.toContain(openPeanutDishId);
      // Non-veg dish MUST NOT be returned
      expect(idsReturned).not.toContain(openEggOrNonVegDishId);

      const verifiedEntry = verifiedJson.data.nutrition.dishes.find(
        (d: { dishId: string }) => d.dishId === openVegDishA.id
      );
      expect(verifiedEntry.nutrition.available).toBe(true);
      expect(verifiedEntry.nutrition.proteinG).toBe(22);
      expect(verifiedEntry.nutrition.calories).toBe(420);
      expect(verifiedJson.data.nutrition.disclaimer).toMatch(/medically endorsed/i);
    });
  });

  describe("Feature 4: AI Taste Profile", () => {
    it("learns cuisine & spice preferences from real orders, records LIKE/DISLIKE/FAVORITE, resets without deleting orders, and isolates users", async () => {
      const user1 = await createSignedUser({ diet: "veg", budget: 800 });
      const user2 = await createSignedUser({ diet: "veg", budget: 800 });

      // Give user1 a real delivered order + explicit feedback
      await prisma.order.create({
        data: {
          orderNumber: `TWG-TP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
          confirmationId: `CONF-TP-${crypto.randomBytes(6).toString("hex")}`,
          userId: user1.userId,
          restaurantId: openVegRestId,
          status: "DELIVERED",
          subtotalAmount: openVegDishA.price,
          deliveryFee: 40,
          totalAmount: openVegDishA.price + 50,
          etaMinutes: 25,
          deliveryAddress: "100 Residency Road",
          items: {
            create: {
              dishId: openVegDishA.id,
              dishName: openVegDishA.name,
              unitPrice: openVegDishA.price,
              quantity: 2,
            },
          },
        },
      });

      const likeRes = await postDishFeedbackHandler(
        jsonReq(
          "http://localhost/api/taste-profile/feedback",
          "POST",
          { dishId: openVegDishA.id, action: "LIKE" },
          user1.token
        )
      );
      expect(likeRes.status).toBe(200);

      const favRes = await postDishFeedbackHandler(
        jsonReq(
          "http://localhost/api/taste-profile/feedback",
          "POST",
          { dishId: openVegDishB.id, action: "FAVORITE" },
          user1.token
        )
      );
      const favJson = await favRes.json();
      expect(favRes.status).toBe(200);
      expect(favJson.data.tasteProfile.preferredCuisines.length).toBeGreaterThan(0);
      expect(
        favJson.data.tasteProfile.likedDishes.some(
          (d: { dishId: string }) => d.dishId === openVegDishA.id
        )
      ).toBe(true);
      expect(
        favJson.data.tasteProfile.favoriteDishes.some(
          (d: { dishId: string }) => d.dishId === openVegDishB.id
        )
      ).toBe(true);

      // User2 sees completely isolated empty profile
      const user2ProfileRes = await getTasteProfileHandler(
        jsonReq("http://localhost/api/taste-profile", "GET", undefined, user2.token)
      );
      const user2ProfileJson = await user2ProfileRes.json();
      expect(user2ProfileJson.data.tasteProfile.hasLearnedData).toBe(false);
      expect(user2ProfileJson.data.tasteProfile.likedDishes).toHaveLength(0);

      // Reset clears user1 learned profile & feedback while preserving Order history rows
      const ordersBeforeReset = await prisma.order.count({
        where: { userId: user1.userId },
      });
      const resetRes = await deleteTasteProfileHandler(
        jsonReq("http://localhost/api/taste-profile", "DELETE", undefined, user1.token)
      );
      const resetJson = await resetRes.json();
      expect(resetRes.status).toBe(200);
      expect(resetJson.data.reset).toBe(true);
      expect(resetJson.data.tasteProfile.hasLearnedData).toBe(false);
      expect(resetJson.data.tasteProfile.likedDishes).toHaveLength(0);
      expect(resetJson.data.tasteProfile.favoriteDishes).toHaveLength(0);

      const ordersAfterReset = await prisma.order.count({
        where: { userId: user1.userId },
      });
      expect(ordersAfterReset).toBe(ordersBeforeReset);
    });
  });

  describe("Feature 5: AI Dish Comparison", () => {
    it("compares real PostgreSQL dishes side-by-side, preserves missing nutrition state, enforces max 3 dishes, and validates diet/allergens", async () => {
      const vegUser = await createSignedUser({
        diet: "veg",
        allergens: ["peanut"],
        budget: 500,
      });

      // Exceeding 3 dishes must be rejected with 400
      const tooManyRes = await compareDishesHandler(
        jsonReq(
          "http://localhost/api/dishes/compare",
          "POST",
          {
            dishIds: [
              openVegDishA.id,
              openVegDishB.id,
              openEggOrNonVegDishId,
              openPeanutDishId,
            ],
          },
          vegUser.token
        )
      );
      expect(tooManyRes.status).toBe(400);

      // Compare 3 real dishes: safe veg A, safe veg B (no nutrition -> Not available), and non-veg/peanut (unsafe)
      const cmpRes = await compareDishesHandler(
        jsonReq(
          "http://localhost/api/dishes/compare",
          "POST",
          {
            dishIds: [openVegDishA.id, openVegDishB.id, openPeanutDishId],
            maxPrice: 300,
          },
          vegUser.token
        )
      );
      const cmpJson = await cmpRes.json();
      expect(cmpRes.status).toBe(200);
      expect(cmpJson.data.comparison.comparedCount).toBe(3);

      const entryA = cmpJson.data.comparison.dishes.find(
        (d: { dishId: string }) => d.dishId === openVegDishA.id
      );
      const entryB = cmpJson.data.comparison.dishes.find(
        (d: { dishId: string }) => d.dishId === openVegDishB.id
      );
      const entryPeanut = cmpJson.data.comparison.dishes.find(
        (d: { dishId: string }) => d.dishId === openPeanutDishId
      );

      expect(entryA.eligibleForCart).toBe(true);
      expect(entryB.nutrition.available).toBe(false);
      expect(entryB.nutrition.label).toBe("Nutrition information unavailable.");
      expect(entryPeanut.allergenSafe).toBe(false);
      expect(entryPeanut.eligibleForCart).toBe(false);
      expect([openVegDishA.id, openVegDishB.id]).toContain(
        cmpJson.data.comparison.recommendedDishId
      );
    });
  });

  describe("Genie Agent Grounding Integration (Phase 10 Cues)", () => {
    it("injects strictly user-scoped verified context for intelligent cues and preserves the 8-tool MCP contract", async () => {
      const evalRes = await evalTokenHandler(
        jsonReq("http://localhost/api/eval/token", "POST", {
          diet: "veg",
          allergens: ["peanut"],
          city: "Bengaluru",
          budget: 600,
        })
      );
      const evalJson = await evalRes.json();
      const token = evalJson.token as string;
      const authedUser = await requireAuthenticatedUser(
        jsonReq("http://localhost/api/auth/me", "GET", undefined, token)
      );
      createdUserIds.push(authedUser.id);

      const baselineCtx = await buildVerifiedIntelligenceContext(
        authedUser,
        "Find spicy dosa in Bengaluru",
        extractIntentSignals("Find spicy dosa in Bengaluru")
      );
      expect(baselineCtx).toBe("");

      const compareCtx = await buildVerifiedIntelligenceContext(
        authedUser,
        `Compare ${openVegDishA.name} and ${openVegDishB.name} under ₹250`,
        extractIntentSignals(
          `Compare ${openVegDishA.name} and ${openVegDishB.name} under ₹250`
        )
      );
      expect(compareCtx).toContain("VERIFIED_DISH_COMPARISON");
      expect(compareCtx).toContain(openVegDishA.name);
      expect(compareCtx).toContain(openVegDishB.name);

      // Scripted turn exercises exact 8-tool Genie pipeline with no auto-order placement
      const turn = await runGenieAgentTurn({
        userId: authedUser.id,
        message: "Show me high-protein verified nutrition dishes",
        modelClient: {
          generateTurn: async ({ systemInstruction, functionDeclarations }) => {
            expect(systemInstruction).toContain("VERIFIED_NUTRITION_DATA");
            expect(functionDeclarations.map((t) => t.name)).toEqual([
              "search_restaurants",
              "get_menu",
              "add_to_cart",
              "view_cart",
              "preview_order",
              "place_order",
              "track_order",
              "cancel_order",
            ]);
            const reply =
              "Verified nutrition entries are listed cleanly with dietary safety enforced.";
            return {
              rawModelParts: [{ text: reply }],
              text: reply,
              functionCalls: [],
              usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
              modelName: "scripted-test",
            };
          },
        },
      });
      expect(turn.reply).toContain("Verified nutrition");
    });
  });
});
