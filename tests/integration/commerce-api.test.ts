import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as signupHandler } from "@/app/api/auth/signup/route";
import { POST as loginHandler } from "@/app/api/auth/login/route";
import { GET as meHandler } from "@/app/api/auth/me/route";
import { PUT as profileHandler } from "@/app/api/auth/profile/route";
import { POST as evalTokenHandler } from "@/app/api/eval/token/route";
import { GET as restaurantsHandler } from "@/app/api/restaurants/route";
import { GET as restaurantByIdHandler } from "@/app/api/restaurants/[id]/route";
import { GET as restaurantMenuHandler } from "@/app/api/restaurants/[id]/menu/route";
import {
  DELETE as clearCartHandler,
  GET as getCartHandler,
} from "@/app/api/cart/route";
import { POST as addCartItemHandler } from "@/app/api/cart/items/route";
import {
  DELETE as deleteCartItemHandler,
  PUT as updateCartItemHandler,
} from "@/app/api/cart/items/[itemId]/route";
import { POST as previewOrderHandler } from "@/app/api/orders/preview/route";
import {
  GET as listOrdersHandler,
  POST as placeOrderHandler,
} from "@/app/api/orders/route";
import { GET as getOrderHandler } from "@/app/api/orders/[id]/route";
import { POST as cancelOrderHandler } from "@/app/api/orders/[id]/cancel/route";
import { POST as simulateOrderHandler } from "@/app/api/orders/[id]/simulate/route";
import { GET as mcpGetHandler, POST as mcpPostHandler } from "@/app/mcp/route";
import { prisma } from "@/lib/db";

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

describe("Phase 2 Commerce API Integration Suite (isolated test DB)", () => {
  const createdEmails: string[] = [];
  const tempDishIds: string[] = [];
  let fixtures: {
    closedRestaurantId: string;
    closedDishId: string;
    openVegJainDishId: string;
    openVegJainPrice: number;
    openVegJainRestaurantId: string;
    openSecondDishSameRestId: string;
    openVegNonJainDishId: string;
    openEggDishId: string;
    openNonVegDishId: string;
    openPeanutDishId: string;
    openDairyVegDishId: string;
  };

  beforeAll(async () => {
    const [closedRestaurant, openRestaurants] = await Promise.all([
      prisma.restaurant.findFirst({
        where: { isOpen: false },
        include: { dishes: true },
      }),
      prisma.restaurant.findMany({
        where: { isOpen: true },
        include: { dishes: true },
      }),
    ]);

    if (!closedRestaurant || closedRestaurant.dishes.length === 0) {
      throw new Error("Test DB missing seeded closed restaurant fixtures");
    }

    const allOpenDishes = openRestaurants.flatMap((r) => r.dishes);
    const openVegJain = allOpenDishes.find(
      (d) =>
        d.vegType === "veg" &&
        d.jainFriendly &&
        d.allergens.length === 0 &&
        d.price < 500
    )!;
    const secondSafeDish = allOpenDishes.find(
      (d) =>
        d.restaurantId === openVegJain.restaurantId &&
        d.id !== openVegJain.id &&
        d.vegType === "veg" &&
        d.allergens.length === 0
    )!;
    const openVegNonJain = allOpenDishes.find(
      (d) => d.vegType === "veg" && !d.jainFriendly
    )!;
    const openEgg = allOpenDishes.find((d) => d.vegType === "egg")!;
    const openNonVeg = allOpenDishes.find((d) => d.vegType === "nonveg")!;
    const openPeanut = allOpenDishes.find((d) =>
      d.allergens.includes("peanut")
    )!;
    const openDairyVeg = allOpenDishes.find(
      (d) => d.vegType === "veg" && d.allergens.includes("dairy")
    )!;

    fixtures = {
      closedRestaurantId: closedRestaurant.id,
      closedDishId: closedRestaurant.dishes[0].id,
      openVegJainDishId: openVegJain.id,
      openVegJainPrice: openVegJain.price,
      openVegJainRestaurantId: openVegJain.restaurantId,
      openSecondDishSameRestId: secondSafeDish.id,
      openVegNonJainDishId: openVegNonJain.id,
      openEggDishId: openEgg.id,
      openNonVegDishId: openNonVeg.id,
      openPeanutDishId: openPeanut.id,
      openDairyVegDishId: openDairyVeg.id,
    };
  });

  afterAll(async () => {
    for (const id of tempDishIds) {
      await prisma.dish.deleteMany({ where: { id } });
    }
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await prisma.user.deleteMany({
      where: { isEvalUser: true },
    });
    await prisma.$disconnect();
  });

  it("1-4. Signup, Login, Invalid Password, Me & Profile Update", async () => {
    const email = `user-${crypto.randomUUID().slice(0, 8)}@test.local`;
    createdEmails.push(email);

    // 1. Signup
    const signupRes = await signupHandler(
      jsonReq("http://localhost/api/auth/signup", "POST", {
        email,
        password: "StrongPassword123!",
        fullName: "Asha Rao",
        city: "Bengaluru",
        diet: "veg",
        allergens: ["peanuts"],
        budget: 600,
        deliveryAddress: "12 MG Road, Bengaluru",
      })
    );
    expect(signupRes.status).toBe(201);
    const signupBody = await signupRes.json();
    expect(signupBody.ok).toBe(true);
    expect(signupBody.data.token).toBeTypeOf("string");
    expect(signupBody.data.user.allergens).toEqual(["peanut"]);

    // 3. Invalid password rejected with 401
    const badLoginRes = await loginHandler(
      jsonReq("http://localhost/api/auth/login", "POST", {
        email,
        password: "WrongPassword!",
      })
    );
    expect(badLoginRes.status).toBe(401);

    // 2. Valid login
    const loginRes = await loginHandler(
      jsonReq("http://localhost/api/auth/login", "POST", {
        email,
        password: "StrongPassword123!",
      })
    );
    expect(loginRes.status).toBe(200);
    const loginBody = await loginRes.json();
    const token = loginBody.data.token as string;

    // GET /api/auth/me resolves identity from JWT only
    const meRes = await meHandler(
      jsonReq("http://localhost/api/auth/me", "GET", undefined, token)
    );
    expect(meRes.status).toBe(200);
    const meBody = await meRes.json();
    expect(meBody.data.user.email).toBe(email);

    // 4. PUT /api/auth/profile
    const updateRes = await profileHandler(
      jsonReq(
        "http://localhost/api/auth/profile",
        "PUT",
        {
          city: "Hyderabad",
          diet: "jain",
          allergens: ["peanuts", "dairy"],
          budget: 800,
          deliveryAddress: "Banjara Hills, Hyderabad",
        },
        token
      )
    );
    expect(updateRes.status).toBe(200);
    const updatedBody = await updateRes.json();
    expect(updatedBody.data.user.city).toBe("Hyderabad");
    expect(updatedBody.data.user.diet).toBe("jain");
    expect(updatedBody.data.user.allergens).toEqual(["peanut", "dairy"]);
    expect(updatedBody.data.user.budget).toBe(800);
    expect(updatedBody.data.user.deliveryAddress).toBe(
      "Banjara Hills, Hyderabad"
    );
  });

  it("5-6. POST /api/eval/token creates fresh user for all 4 diets & authenticates /api/auth/me + /mcp", async () => {
    const diets = ["veg", "jain", "eggetarian", "nonveg"] as const;
    const issuedTokens: string[] = [];

    for (const diet of diets) {
      const res = await evalTokenHandler(
        jsonReq("http://localhost/api/eval/token", "POST", {
          diet,
          allergens: ["peanuts"],
          city: "Hyderabad",
          budget: 500,
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Object.keys(body)).toEqual(["token"]);
      expect(body.token).toBeTypeOf("string");
      issuedTokens.push(body.token);

      const meRes = await meHandler(
        jsonReq("http://localhost/api/auth/me", "GET", undefined, body.token)
      );
      expect(meRes.status).toBe(200);
      const meBody = await meRes.json();
      expect(meBody.data.user.diet).toBe(diet);
      expect(meBody.data.user.allergens).toEqual(["peanut"]);
      expect(meBody.data.user.city).toBe("Hyderabad");

      const mcpReq = jsonReq(
        "http://localhost/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "phase2-eval-check", version: "1.0.0" },
          },
        },
        body.token
      );
      mcpReq.headers.set("accept", "application/json, text/event-stream");
      const mcpRes = await mcpPostHandler(mcpReq);
      expect(mcpRes.status).toBe(200);
      expect(mcpRes.headers.get("mcp-session-id")).toBeTruthy();
    }

    expect(new Set(issuedTokens).size).toBe(4);

    // Unauthenticated /mcp POST rejected with 401
    const unauthMcp = await mcpPostHandler(
      jsonReq("http://localhost/mcp", "POST", {})
    );
    expect(unauthMcp.status).toBe(401);
  });

  it("7-10. Restaurant search, cuisine, price, ETA filters & menu endpoints", async () => {
    // 7. City & open filter
    const allBlrRes = await restaurantsHandler(
      jsonReq(
        "http://localhost/api/restaurants?city=Bengaluru&open_only=true",
        "GET"
      )
    );
    expect(allBlrRes.status).toBe(200);
    const allBlr = await allBlrRes.json();
    expect(allBlr.data.count).toBeGreaterThan(0);
    expect(allBlr.data.restaurants.every((r: { city: string; isOpen: boolean }) => r.city === "Bengaluru" && r.isOpen)).toBe(true);

    // 8. Cuisine filter
    const cuisineRes = await restaurantsHandler(
      jsonReq(
        "http://localhost/api/restaurants?city=Bengaluru&cuisine=South%20Indian",
        "GET"
      )
    );
    const cuisineBody = await cuisineRes.json();
    expect(cuisineBody.data.count).toBeGreaterThan(0);
    expect(
      cuisineBody.data.restaurants.every(
        (r: { cuisine: string }) => r.cuisine === "South Indian"
      )
    ).toBe(true);

    // 9. Price filter + vegetarian filter
    const priceRes = await restaurantsHandler(
      jsonReq(
        "http://localhost/api/restaurants?city=Bengaluru&vegetarian=true&max_price=200",
        "GET"
      )
    );
    const priceBody = await priceRes.json();
    expect(priceBody.data.count).toBeGreaterThan(0);
    expect(
      priceBody.data.restaurants.every(
        (r: { minDishPrice: number }) => r.minDishPrice <= 200
      )
    ).toBe(true);

    // 10. ETA filter guarantees estimatedEtaMinutes <= max_delivery_eta
    const etaRes = await restaurantsHandler(
      jsonReq(
        "http://localhost/api/restaurants?city=Bengaluru&max_delivery_eta=28",
        "GET"
      )
    );
    const etaBody = await etaRes.json();
    expect(
      etaBody.data.restaurants.every(
        (r: { estimatedEtaMinutes: number }) => r.estimatedEtaMinutes <= 28
      )
    ).toBe(true);

    const impossibleEtaRes = await restaurantsHandler(
      jsonReq(
        "http://localhost/api/restaurants?city=Bengaluru&max_delivery_eta=5",
        "GET"
      )
    );
    const impossibleEtaBody = await impossibleEtaRes.json();
    expect(impossibleEtaBody.data.count).toBe(0);

    // Single restaurant & menu endpoints preserve official IDs
    const restRes = await restaurantByIdHandler(
      jsonReq("http://localhost/api/restaurants/R001", "GET"),
      { params: Promise.resolve({ id: "R001" }) }
    );
    expect(restRes.status).toBe(200);
    const restBody = await restRes.json();
    expect(restBody.data.restaurant.id).toBe("R001");

    const menuRes = await restaurantMenuHandler(
      jsonReq("http://localhost/api/restaurants/R001/menu", "GET"),
      { params: Promise.resolve({ id: "R001" }) }
    );
    expect(menuRes.status).toBe(200);
    const menuBody = await menuRes.json();
    expect(menuBody.data.dishes).toHaveLength(25);
  });

  it("11-12 & 19. Cart CRUD, cross-user cart isolation & server-side pricing", async () => {
    const tokenResA = await evalTokenHandler(
      jsonReq("http://localhost/api/eval/token", "POST", {
        diet: "veg",
        allergens: [],
        city: "Bengaluru",
      })
    );
    const tokenA = (await tokenResA.json()).token as string;

    const tokenResB = await evalTokenHandler(
      jsonReq("http://localhost/api/eval/token", "POST", {
        diet: "veg",
        allergens: [],
        city: "Bengaluru",
      })
    );
    const tokenB = (await tokenResB.json()).token as string;

    // Add item as User A (even if extra tampered price sent, backend uses DB price)
    const addRes = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openVegJainDishId, quantity: 2, price: 1 },
        tokenA
      )
    );
    expect(addRes.status).toBe(201);
    const cartA = (await addRes.json()).data.cart;
    expect(cartA.subtotal).toBe(fixtures.openVegJainPrice * 2);
    expect(cartA.taxes).toBe(Math.round(cartA.subtotal * 0.05));
    expect(cartA.total).toBe(cartA.subtotal + cartA.taxes + cartA.deliveryFee);

    const itemIdA = cartA.items[0].id as string;

    // 12. User B's cart is isolated (empty) & cannot update/delete User A's cart item
    const getCartB = await getCartHandler(
      jsonReq("http://localhost/api/cart", "GET", undefined, tokenB)
    );
    expect((await getCartB.json()).data.cart.items).toHaveLength(0);

    const hijackUpdate = await updateCartItemHandler(
      jsonReq(
        `http://localhost/api/cart/items/${itemIdA}`,
        "PUT",
        { quantity: 10 },
        tokenB
      ),
      { params: Promise.resolve({ itemId: itemIdA }) }
    );
    expect(hijackUpdate.status).toBe(403);

    const hijackDelete = await deleteCartItemHandler(
      jsonReq(
        `http://localhost/api/cart/items/${itemIdA}`,
        "DELETE",
        undefined,
        tokenB
      ),
      { params: Promise.resolve({ itemId: itemIdA }) }
    );
    expect(hijackDelete.status).toBe(403);

    // User A updates quantity, adds second item, removes item, clears cart
    const putRes = await updateCartItemHandler(
      jsonReq(
        `http://localhost/api/cart/items/${itemIdA}`,
        "PUT",
        { quantity: 3 },
        tokenA
      ),
      { params: Promise.resolve({ itemId: itemIdA }) }
    );
    expect(putRes.status).toBe(200);
    expect((await putRes.json()).data.cart.subtotal).toBe(
      fixtures.openVegJainPrice * 3
    );

    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openSecondDishSameRestId, quantity: 1 },
        tokenA
      )
    );

    const delItemRes = await deleteCartItemHandler(
      jsonReq(
        `http://localhost/api/cart/items/${itemIdA}`,
        "DELETE",
        undefined,
        tokenA
      ),
      { params: Promise.resolve({ itemId: itemIdA }) }
    );
    expect(delItemRes.status).toBe(200);
    expect((await delItemRes.json()).data.cart.items).toHaveLength(1);

    const clearRes = await clearCartHandler(
      jsonReq("http://localhost/api/cart", "DELETE", undefined, tokenA)
    );
    expect(clearRes.status).toBe(200);
    expect((await clearRes.json()).data.cart.items).toHaveLength(0);
  });

  it("13-18. Safety enforcement: peanut, multi-allergen, Jain, veg, eggetarian, unknown allergens & closed restaurants", async () => {
    // 13 & 14. Peanut + multiple allergens
    const multiAllergenToken = (
      await (
        await evalTokenHandler(
          jsonReq("http://localhost/api/eval/token", "POST", {
            diet: "nonveg",
            allergens: ["peanuts", "dairy"],
            city: "Bengaluru",
          })
        )
      ).json()
    ).token as string;

    const peanutReject = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openPeanutDishId, quantity: 1 },
        multiAllergenToken
      )
    );
    expect(peanutReject.status).toBe(422);
    expect((await peanutReject.json()).error.code).toBe("ALLERGEN_VIOLATION");

    const dairyReject = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openDairyVegDishId, quantity: 1 },
        multiAllergenToken
      )
    );
    expect(dairyReject.status).toBe(422);
    expect((await dairyReject.json()).error.code).toBe("ALLERGEN_VIOLATION");

    // 15. Jain restrictions
    const jainToken = (
      await (
        await evalTokenHandler(
          jsonReq("http://localhost/api/eval/token", "POST", {
            diet: "jain",
            allergens: [],
            city: "Bengaluru",
          })
        )
      ).json()
    ).token as string;

    const nonJainReject = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openVegNonJainDishId, quantity: 1 },
        jainToken
      )
    );
    expect(nonJainReject.status).toBe(422);
    expect((await nonJainReject.json()).error.code).toBe("JAIN_VIOLATION");

    const jainAccept = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openVegJainDishId, quantity: 1 },
        jainToken
      )
    );
    expect(jainAccept.status).toBe(201);

    // 16. Veg vs Eggetarian restrictions
    const vegToken = (
      await (
        await evalTokenHandler(
          jsonReq("http://localhost/api/eval/token", "POST", {
            diet: "veg",
            allergens: [],
            city: "Bengaluru",
          })
        )
      ).json()
    ).token as string;

    expect(
      (
        await addCartItemHandler(
          jsonReq(
            "http://localhost/api/cart/items",
            "POST",
            { dishId: fixtures.openNonVegDishId, quantity: 1 },
            vegToken
          )
        )
      ).status
    ).toBe(422);
    expect(
      (
        await addCartItemHandler(
          jsonReq(
            "http://localhost/api/cart/items",
            "POST",
            { dishId: fixtures.openEggDishId, quantity: 1 },
            vegToken
          )
        )
      ).status
    ).toBe(422);

    const eggToken = (
      await (
        await evalTokenHandler(
          jsonReq("http://localhost/api/eval/token", "POST", {
            diet: "eggetarian",
            allergens: [],
            city: "Bengaluru",
          })
        )
      ).json()
    ).token as string;

    expect(
      (
        await addCartItemHandler(
          jsonReq(
            "http://localhost/api/cart/items",
            "POST",
            { dishId: fixtures.openEggDishId, quantity: 1 },
            eggToken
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
            { dishId: fixtures.openNonVegDishId, quantity: 1, replaceCart: true },
            eggToken
          )
        )
      ).status
    ).toBe(422);

    // 17. Unknown allergen data in Dish & untracked allergen in user profile
    const tempDishId = `D_TEST_UNVERIFIED_${crypto.randomUUID().slice(0, 6)}`;
    tempDishIds.push(tempDishId);
    await prisma.dish.create({
      data: {
        id: tempDishId,
        restaurantId: fixtures.openVegJainRestaurantId,
        name: "Unverified Special",
        vegType: "veg",
        jainFriendly: true,
        spiceLevel: 1,
        allergens: [],
        allergensVerified: false,
        price: 150,
        prepMinutes: 15,
        rating: 4.0,
      },
    });

    const unverifiedRes = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: tempDishId, quantity: 1 },
        vegToken
      )
    );
    expect(unverifiedRes.status).toBe(422);
    expect((await unverifiedRes.json()).error.code).toBe("UNKNOWN_ALLERGEN_DATA");

    // 18. Closed restaurant rejection
    const closedRes = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.closedDishId, quantity: 1 },
        vegToken
      )
    );
    expect(closedRes.status).toBe(409);
    expect((await closedRes.json()).error.code).toBe("RESTAURANT_CLOSED");
  });

  it("20-22. Order lifecycle, deterministic simulator, ownership isolation & cancellation restrictions", async () => {
    const tokenA = (
      await (
        await evalTokenHandler(
          jsonReq("http://localhost/api/eval/token", "POST", {
            diet: "veg",
            allergens: [],
            city: "Bengaluru",
          })
        )
      ).json()
    ).token as string;

    const tokenB = (
      await (
        await evalTokenHandler(
          jsonReq("http://localhost/api/eval/token", "POST", {
            diet: "veg",
            allergens: [],
            city: "Bengaluru",
          })
        )
      ).json()
    ).token as string;

    // Order #1: Preview -> Place -> Cancel while PLACED
    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openVegJainDishId, quantity: 1 },
        tokenA
      )
    );
    const preview1 = (
      await (
        await previewOrderHandler(
          jsonReq("http://localhost/api/orders/preview", "POST", {}, tokenA)
        )
      ).json()
    ).data.preview;

    // Direct place without confirmation_id rejected
    expect(
      (
        await placeOrderHandler(
          jsonReq("http://localhost/api/orders", "POST", {}, tokenA)
        )
      ).status
    ).toBe(400);

    const place1Res = await placeOrderHandler(
      jsonReq(
        "http://localhost/api/orders",
        "POST",
        { confirmationId: preview1.confirmationId },
        tokenA
      )
    );
    expect(place1Res.status).toBe(201);
    const order1 = (await place1Res.json()).data.order;
    expect(order1.status).toBe("PLACED");
    expect(order1.statusHistory).toHaveLength(1);

    // 21. User B cannot view or cancel User A's order
    expect(
      (
        await getOrderHandler(
          jsonReq(`http://localhost/api/orders/${order1.id}`, "GET", undefined, tokenB),
          { params: Promise.resolve({ id: order1.id }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await cancelOrderHandler(
          jsonReq(
            `http://localhost/api/orders/${order1.id}/cancel`,
            "POST",
            {},
            tokenB
          ),
          { params: Promise.resolve({ id: order1.id }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await (
          await listOrdersHandler(
            jsonReq("http://localhost/api/orders", "GET", undefined, tokenB)
          )
        ).json()
      ).data.orders
    ).toHaveLength(0);

    // Cancel while PLACED succeeds & updates statusHistory
    const cancel1Res = await cancelOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${order1.id}/cancel`,
        "POST",
        { reason: "Changed my mind" },
        tokenA
      ),
      { params: Promise.resolve({ id: order1.id }) }
    );
    expect(cancel1Res.status).toBe(200);
    const cancelled1 = (await cancel1Res.json()).data.order;
    expect(cancelled1.status).toBe("CANCELLED");
    expect(
      cancelled1.statusHistory.map((h: { status: string }) => h.status)
    ).toEqual(["PLACED", "CANCELLED"]);

    // Cannot cancel an already cancelled order
    expect(
      (
        await cancelOrderHandler(
          jsonReq(
            `http://localhost/api/orders/${order1.id}/cancel`,
            "POST",
            {},
            tokenA
          ),
          { params: Promise.resolve({ id: order1.id }) }
        )
      ).status
    ).toBe(409);

    // Order #2: Cancel while ACCEPTED succeeds cleanly
    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openVegJainDishId, quantity: 1 },
        tokenA
      )
    );
    const prevAccepted = (
      await (
        await previewOrderHandler(
          jsonReq("http://localhost/api/orders/preview", "POST", {}, tokenA)
        )
      ).json()
    ).data.preview;
    const orderAccepted = (
      await (
        await placeOrderHandler(
          jsonReq(
            "http://localhost/api/orders",
            "POST",
            { confirmationId: prevAccepted.confirmationId },
            tokenA
          )
        )
      ).json()
    ).data.order;
    await simulateOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${orderAccepted.id}/simulate`,
        "POST",
        { targetStatus: "ACCEPTED" },
        tokenA
      ),
      { params: Promise.resolve({ id: orderAccepted.id }) }
    );
    const cancelAcceptedRes = await cancelOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${orderAccepted.id}/cancel`,
        "POST",
        { reason: "Cancel in ACCEPTED state" },
        tokenA
      ),
      { params: Promise.resolve({ id: orderAccepted.id }) }
    );
    expect(cancelAcceptedRes.status).toBe(200);
    expect((await cancelAcceptedRes.json()).data.order.status).toBe("CANCELLED");

    // Order #3: Full deterministic simulation + PREPARING / OUT_FOR_DELIVERY cancellation rejection
    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: fixtures.openVegJainDishId, quantity: 2 },
        tokenA
      )
    );
    const preview2 = (
      await (
        await previewOrderHandler(
          jsonReq("http://localhost/api/orders/preview", "POST", {}, tokenA)
        )
      ).json()
    ).data.preview;

    const order2 = (
      await (
        await placeOrderHandler(
          jsonReq(
            "http://localhost/api/orders",
            "POST",
            { confirmationId: preview2.confirmationId },
            tokenA
          )
        )
      ).json()
    ).data.order;

    const simPrepRes = await simulateOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${order2.id}/simulate`,
        "POST",
        { targetStatus: "PREPARING" },
        tokenA
      ),
      { params: Promise.resolve({ id: order2.id }) }
    );
    expect(simPrepRes.status).toBe(200);

    // 22a. Cancellation rejected once order enters PREPARING
    const rejectCancelPrep = await cancelOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${order2.id}/cancel`,
        "POST",
        {},
        tokenA
      ),
      { params: Promise.resolve({ id: order2.id }) }
    );
    expect(rejectCancelPrep.status).toBe(409);
    expect((await rejectCancelPrep.json()).error.code).toBe(
      "ORDER_NOT_CANCELLABLE"
    );

    const simOutRes = await simulateOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${order2.id}/simulate`,
        "POST",
        { targetStatus: "OUT_FOR_DELIVERY" },
        tokenA
      ),
      { params: Promise.resolve({ id: order2.id }) }
    );
    expect(simOutRes.status).toBe(200);
    const simOutOrder = (await simOutRes.json()).data.order;
    expect(simOutOrder.status).toBe("OUT_FOR_DELIVERY");
    expect(simOutOrder.statusHistory.map((h: { status: string }) => h.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
    ]);

    // 22b. Cancellation restriction: cannot cancel OUT_FOR_DELIVERY
    const rejectCancelOut = await cancelOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${order2.id}/cancel`,
        "POST",
        {},
        tokenA
      ),
      { params: Promise.resolve({ id: order2.id }) }
    );
    expect(rejectCancelOut.status).toBe(409);
    expect((await rejectCancelOut.json()).error.code).toBe(
      "ORDER_NOT_CANCELLABLE"
    );

    const simDelivered = await simulateOrderHandler(
      jsonReq(
        `http://localhost/api/orders/${order2.id}/simulate`,
        "POST",
        { targetStatus: "DELIVERED" },
        tokenA
      ),
      { params: Promise.resolve({ id: order2.id }) }
    );
    expect(simDelivered.status).toBe(200);
    expect((await simDelivered.json()).data.order.status).toBe("DELIVERED");
  });
});
