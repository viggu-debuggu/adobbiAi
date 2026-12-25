import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as signupHandler } from "@/app/api/auth/signup/route";
import { POST as addCartItemHandler } from "@/app/api/cart/items/route";
import { POST as createGroupHandler } from "@/app/api/groups/route";
import { PATCH as updateSplitHandler } from "@/app/api/groups/[id]/route";
import { POST as joinGroupHandler } from "@/app/api/groups/join/route";
import { POST as addGroupItemHandler } from "@/app/api/groups/[id]/items/route";
import { POST as demoPayHandler } from "@/app/api/groups/[id]/payments/route";
import { POST as finalizeGroupHandler } from "@/app/api/groups/[id]/finalize/route";
import { GET as groupReceiptHandler } from "@/app/api/groups/[id]/receipt/route";
import { POST as previewOrderHandler } from "@/app/api/orders/preview/route";
import { POST as placeOrderHandler } from "@/app/api/orders/route";
import { POST as transitionStatusHandler } from "@/app/api/orders/[id]/status/route";
import { POST as simulateStatusHandler } from "@/app/api/orders/[id]/simulate/route";
import { GET as streamOrderHandler } from "@/app/api/orders/[id]/stream/route";
import { GET as orderReceiptHandler } from "@/app/api/orders/[id]/receipt/route";
import { GET as notificationsHandler } from "@/app/api/notifications/route";
import { POST as markNotificationsReadHandler } from "@/app/api/notifications/read/route";
import {
  GET as getDishReviewsHandler,
  POST as postDishReviewHandler,
} from "@/app/api/reviews/dishes/route";
import {
  DELETE as deleteDishReviewHandler,
  PATCH as patchDishReviewHandler,
} from "@/app/api/reviews/dishes/[id]/route";
import {
  GET as getRestaurantReviewsHandler,
  POST as postRestaurantReviewHandler,
} from "@/app/api/reviews/restaurants/route";
import {
  DELETE as deleteRestaurantReviewHandler,
  PATCH as patchRestaurantReviewHandler,
} from "@/app/api/reviews/restaurants/[id]/route";
import { GET as tasteProfileHandler } from "@/app/api/taste-profile/route";
import { POST as dishFeedbackHandler } from "@/app/api/taste-profile/feedback/route";
import { prisma } from "@/lib/db";
import {
  generateGroupReceiptPdf,
  generateOrderReceiptPdf,
  renderReceiptPdfBuffer,
} from "@/lib/receipts";
import { notifyGroupParticipantsForOrderInTx } from "@/lib/notifications";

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

describe("Live Order Tracking, Group Notifications, Ratings & PDF Receipts Suite", () => {
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];
  const createdOrderIds: string[] = [];

  let restId = "";
  let vegDish1 = { id: "", name: "", price: 0 };
  let vegDish2 = { id: "", name: "", price: 0 };
  let nonVegDish = { id: "", name: "", price: 0 };
  let originalDish1Price = 0;

  beforeAll(async () => {
    const restaurants = await prisma.restaurant.findMany({
      where: { isOpen: true },
      include: { dishes: true },
    });

    for (const r of restaurants) {
      const veg = r.dishes.filter(
        (d) =>
          d.vegType === "veg" && d.allergensVerified && d.allergens.length === 0
      );
      const nonVeg = r.dishes.filter(
        (d) =>
          d.vegType === "nonveg" &&
          d.allergensVerified &&
          d.allergens.length === 0
      );
      if (veg.length >= 2 && nonVeg.length >= 1) {
        restId = r.id;
        vegDish1 = { id: veg[0].id, name: veg[0].name, price: veg[0].price };
        vegDish2 = { id: veg[1].id, name: veg[1].name, price: veg[1].price };
        nonVegDish = {
          id: nonVeg[0].id,
          name: nonVeg[0].name,
          price: nonVeg[0].price,
        };
        originalDish1Price = veg[0].price;
        break;
      }
    }

    if (!restId) {
      throw new Error("Need an open restaurant with >=2 veg and >=1 nonveg safe dishes");
    }
  });

  afterAll(async () => {
    if (originalDish1Price > 0 && vegDish1.id) {
      await prisma.dish.update({
        where: { id: vegDish1.id },
        data: { price: originalDish1Price },
      });
    }
    if (createdOrderIds.length > 0) {
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdGroupIds.length > 0) {
      await prisma.groupOrder.deleteMany({
        where: { id: { in: createdGroupIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  async function signupUser(
    name: string,
    diet: "veg" | "nonveg" = "veg",
    maxSpiceLevel?: number
  ) {
    const email = `trk_${crypto.randomBytes(5).toString("hex")}@example.com`;
    const res = await signupHandler(
      jsonReq("http://localhost/api/auth/signup", "POST", {
        email,
        password: "Password123!",
        fullName: name,
        city: "Bengaluru",
        diet,
        allergens: [],
        budget: 10000,
        deliveryAddress: "42 Church Street, Bengaluru",
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    const userId = json.data.user.id as string;
    createdUserIds.push(userId);
    if (maxSpiceLevel !== undefined) {
      await prisma.userPreference.update({
        where: { userId },
        data: { maxSpiceLevel },
      });
    }
    return {
      userId,
      token: json.data.token as string,
      email,
    };
  }

  it("1. Live Order Tracking, Status Validation, SSE Stream & Deduplicated Group Notifications", async () => {
    const organizer = await signupUser("Org User", "veg");
    const friend = await signupUser("Friend User", "nonveg");
    const outsider = await signupUser("Outsider User", "veg");

    // Create group, friend joins, both add items, pay, finalize & place
    const gRes = await createGroupHandler(
      jsonReq(
        "http://localhost/api/groups",
        "POST",
        { title: "Friday Live Feast", restaurantId: restId, splitMode: "ITEM_BASED" },
        organizer.token
      )
    );
    const gJson = (await gRes.json()).data.group;
    const groupId = gJson.id as string;
    createdGroupIds.push(groupId);
    const orgPid = gJson.myParticipantId as string;

    const jRes = await joinGroupHandler(
      jsonReq(
        "http://localhost/api/groups/join",
        "POST",
        { inviteCode: gJson.inviteCode, dietPreference: "nonveg" },
        friend.token
      )
    );
    const friendPid = (await jRes.json()).data.group.myParticipantId as string;

    await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: orgPid, dishId: vegDish1.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: friendPid, dishId: nonVegDish.id, quantity: 1 },
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );

    await demoPayHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/payments`,
        "POST",
        { participantId: friendPid, outcome: "PAID" },
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );

    await finalizeGroupHandler(
      jsonReq(`http://localhost/api/groups/${groupId}/finalize`, "POST", {}, organizer.token),
      { params: Promise.resolve({ id: groupId }) }
    );

    const prevJson = (
      await (
        await previewOrderHandler(
          jsonReq("http://localhost/api/orders/preview", "POST", {}, organizer.token)
        )
      ).json()
    ).data.preview;

    const placeRes = await placeOrderHandler(
      jsonReq(
        "http://localhost/api/orders",
        "POST",
        { confirmationId: prevJson.confirmationId },
        organizer.token
      )
    );
    expect(placeRes.status).toBe(201);
    const order = (await placeRes.json()).data.order;
    createdOrderIds.push(order.id);
    expect(order.status).toBe("PLACED");

    // Unauthorized outsider blocked from SSE stream
    const outsiderStreamRes = await streamOrderHandler(
      jsonReq(`http://localhost/api/orders/${order.id}/stream`, "GET", undefined, outsider.token),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(outsiderStreamRes.status).toBe(403);

    // Open SSE stream as friend participant (live without reload!)
    const abortController = new AbortController();
    const sseReq = new NextRequest(`http://localhost/api/orders/${order.id}/stream`, {
      method: "GET",
      headers: { authorization: `Bearer ${friend.token}` },
      signal: abortController.signal,
    });
    const sseRes = await streamOrderHandler(sseReq, {
      params: Promise.resolve({ id: order.id }),
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const reader = sseRes.body!.getReader();
    const firstChunk = await reader.read();
    const firstText = new TextDecoder().decode(firstChunk.value);
    expect(firstText).toContain("event: order_status");
    expect(firstText).toContain('"status":"PLACED"');

    // Phase 1 Security: Customers, outsiders, forged role headers, and unauthenticated requests MUST NOT alter order status
    const unauthStatusRes = await transitionStatusHandler(
      jsonReq(`http://localhost/api/orders/${order.id}/status`, "POST", {
        status: "DELIVERED",
      }),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(unauthStatusRes.status).toBe(401);

    const customerSelfDeliverRes = await transitionStatusHandler(
      jsonReq(
        `http://localhost/api/orders/${order.id}/status`,
        "POST",
        { status: "DELIVERED" },
        organizer.token,
        { "x-user-role": "admin" }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(customerSelfDeliverRes.status).toBe(403);

    const customerWrongKeyRes = await transitionStatusHandler(
      jsonReq(
        `http://localhost/api/orders/${order.id}/status`,
        "POST",
        { status: "CONFIRMED" },
        organizer.token,
        { "x-admin-key": "wrong-admin-key" }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(customerWrongKeyRes.status).toBe(403);

    const otherCustomerRes = await transitionStatusHandler(
      jsonReq(
        `http://localhost/api/orders/${order.id}/status`,
        "POST",
        { status: "CONFIRMED" },
        outsider.token
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(otherCustomerRes.status).toBe(403);

    // Production guard on /simulate blocks arbitrary customer simulation
    vi.stubEnv("NODE_ENV", "production");
    try {
      const prodSimBlockedRes = await simulateStatusHandler(
        jsonReq(
          `http://localhost/api/orders/${order.id}/simulate`,
          "POST",
          { targetStatus: "DELIVERED" },
          organizer.token
        ),
        { params: Promise.resolve({ id: order.id }) }
      );
      expect(prodSimBlockedRes.status).toBe(403);
    } finally {
      vi.unstubAllEnvs();
    }

    vi.stubEnv("ADMIN_API_KEY", "test-admin-secret-key-2026");
    try {
      // Invalid skip transition rejected cleanly for admin too (PLACED -> DELIVERED directly blocked)
      const invalidJumpRes = await transitionStatusHandler(
        jsonReq(
          `http://localhost/api/orders/${order.id}/status`,
          "POST",
          { status: "DELIVERED" },
          undefined,
          { "x-admin-key": "test-admin-secret-key-2026" }
        ),
        { params: Promise.resolve({ id: order.id }) }
      );
      expect(invalidJumpRes.status).toBe(409);
      expect((await invalidJumpRes.json()).error.code).toBe(
        "INVALID_STATUS_TRANSITION"
      );

      // Valid authorized admin step-by-step lifecycle: CONFIRMED -> PREPARING -> READY_FOR_PICKUP -> OUT_FOR_DELIVERY -> DELIVERED
      for (const nextStatus of [
        "CONFIRMED",
        "PREPARING",
        "READY_FOR_PICKUP",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
      ] as const) {
        const trRes = await transitionStatusHandler(
          jsonReq(
            `http://localhost/api/orders/${order.id}/status`,
            "POST",
            { status: nextStatus },
            undefined,
            { "x-admin-key": "test-admin-secret-key-2026" }
          ),
          { params: Promise.resolve({ id: order.id }) }
        );
        expect(trRes.status).toBe(200);
        expect((await trRes.json()).data.order.status).toBe(nextStatus);
      }

      // Live SSE reader received pushed update frame without reload!
      const nextChunk = await reader.read();
      const nextText = new TextDecoder().decode(nextChunk.value);
      expect(nextText).toContain("event: order_status");
      abortController.abort();

      // Backward transition after DELIVERED rejected
      const backwardRes = await transitionStatusHandler(
        jsonReq(
          `http://localhost/api/orders/${order.id}/status`,
          "POST",
          { status: "PREPARING" },
          undefined,
          { "x-admin-key": "test-admin-secret-key-2026" }
        ),
        { params: Promise.resolve({ id: order.id }) }
      );
      expect(backwardRes.status).toBe(409);
    } finally {
      vi.unstubAllEnvs();
    }

    // Friend received all deduplicated notifications
    const friendNotifRes = await notificationsHandler(
      jsonReq("http://localhost/api/notifications", "GET", undefined, friend.token)
    );
    expect(friendNotifRes.status).toBe(200);
    const friendNotifData = (await friendNotifRes.json()).data;
    expect(friendNotifData.unreadCount).toBe(6);
    expect(
      friendNotifData.notifications.some((n: { message: string }) =>
        n.message.includes("Your group order has been confirmed.")
      )
    ).toBe(true);
    expect(
      friendNotifData.notifications.some((n: { message: string }) =>
        n.message.includes("Your food is being prepared.")
      )
    ).toBe(true);
    expect(
      friendNotifData.notifications.some((n: { message: string }) =>
        n.message.includes("Your order is ready.")
      )
    ).toBe(true);
    expect(
      friendNotifData.notifications.some((n: { message: string }) =>
        n.message.includes("Your order has been delivered.")
      )
    ).toBe(true);

    // Duplicate notification trigger prevented by unique eventKey
    await prisma.$transaction(async (tx) => {
      await notifyGroupParticipantsForOrderInTx(tx, order.id, "DELIVERED");
    });
    const afterDupCount = await prisma.notification.count({
      where: { userId: friend.userId, orderId: order.id, orderStatus: "DELIVERED" },
    });
    expect(afterDupCount).toBe(1);

    // Outsider cannot view or mark friend's notifications read
    const outsiderNotifs = (
      await (
        await notificationsHandler(
          jsonReq("http://localhost/api/notifications", "GET", undefined, outsider.token)
        )
      ).json()
    ).data;
    expect(outsiderNotifs.notifications).toHaveLength(0);

    const markForeignRes = await markNotificationsReadHandler(
      jsonReq(
        "http://localhost/api/notifications/read",
        "POST",
        { notificationIds: [friendNotifData.notifications[0].id] },
        outsider.token
      )
    );
    expect(markForeignRes.status).toBe(403);

    // Friend marks read -> unreadCount drops cleanly
    const markOneRes = await markNotificationsReadHandler(
      jsonReq(
        "http://localhost/api/notifications/read",
        "POST",
        { notificationIds: [friendNotifData.notifications[0].id] },
        friend.token
      )
    );
    expect((await markOneRes.json()).data.unreadCount).toBe(5);
  });

  it("2. Ratings & Feedback: delivered-only gate, duplicate prevention, averages, ownership, deletion & Taste Profile priority", async () => {
    const customer = await signupUser("Rater One", "veg", 3);
    const otherUser = await signupUser("Other Rater", "veg");

    // Place order #1 (stay PLACED / undelivered)
    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: vegDish1.id, quantity: 1 },
        customer.token
      )
    );
    const p1 = (
      await (
        await previewOrderHandler(
          jsonReq("http://localhost/api/orders/preview", "POST", {}, customer.token)
        )
      ).json()
    ).data.preview;
    const undeliveredOrder = (
      await (
        await placeOrderHandler(
          jsonReq(
            "http://localhost/api/orders",
            "POST",
            { confirmationId: p1.confirmationId },
            customer.token
          )
        )
      ).json()
    ).data.order;
    createdOrderIds.push(undeliveredOrder.id);

    // Undelivered order cannot be rated
    const undelivDishRes = await postDishReviewHandler(
      jsonReq(
        "http://localhost/api/reviews/dishes",
        "POST",
        { orderId: undeliveredOrder.id, dishId: vegDish1.id, rating: 5 },
        customer.token
      )
    );
    expect(undelivDishRes.status).toBe(409);
    const undelivRestRes = await postRestaurantReviewHandler(
      jsonReq(
        "http://localhost/api/reviews/restaurants",
        "POST",
        {
          orderId: undeliveredOrder.id,
          overallRating: 5,
          foodQuality: 5,
          packaging: 5,
          deliveryExperience: 5,
        },
        customer.token
      )
    );
    expect(undelivRestRes.status).toBe(409);

    // Advance order to DELIVERED cleanly
    await simulateStatusHandler(
      jsonReq(
        `http://localhost/api/orders/${undeliveredOrder.id}/simulate`,
        "POST",
        { targetStatus: "DELIVERED" },
        customer.token
      ),
      { params: Promise.resolve({ id: undeliveredOrder.id }) }
    );

    // Rate delivered dish & sanitize HTML tags in review text
    const dishRevRes = await postDishReviewHandler(
      jsonReq(
        "http://localhost/api/reviews/dishes",
        "POST",
        {
          orderId: undeliveredOrder.id,
          dishId: vegDish1.id,
          rating: 5,
          reviewText: "<script>alert(1)</script>Delicious meal!",
        },
        customer.token
      )
    );
    expect(dishRevRes.status).toBe(201);
    const dishRev = (await dishRevRes.json()).data.review;
    expect(dishRev.reviewText).toBe("alert(1)Delicious meal!");

    // Duplicate dish rating blocked
    const dupDishRevRes = await postDishReviewHandler(
      jsonReq(
        "http://localhost/api/reviews/dishes",
        "POST",
        { orderId: undeliveredOrder.id, dishId: vegDish1.id, rating: 4 },
        customer.token
      )
    );
    expect(dupDishRevRes.status).toBe(409);

    // Restaurant rating created
    const restRevRes = await postRestaurantReviewHandler(
      jsonReq(
        "http://localhost/api/reviews/restaurants",
        "POST",
        {
          orderId: undeliveredOrder.id,
          overallRating: 4,
          foodQuality: 5,
          packaging: 4,
          deliveryExperience: 4,
          comment: "Hot and fresh",
        },
        customer.token
      )
    );
    expect(restRevRes.status).toBe(201);
    const restRev = (await restRevRes.json()).data.review;

    // Unauthorized edit/delete rejected (403)
    expect(
      (
        await patchDishReviewHandler(
          jsonReq(
            `http://localhost/api/reviews/dishes/${dishRev.id}`,
            "PATCH",
            { rating: 1 },
            otherUser.token
          ),
          { params: Promise.resolve({ id: dishRev.id }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await deleteRestaurantReviewHandler(
          jsonReq(
            `http://localhost/api/reviews/restaurants/${restRev.id}`,
            "DELETE",
            undefined,
            otherUser.token
          ),
          { params: Promise.resolve({ id: restRev.id }) }
        )
      ).status
    ).toBe(403);

    // Real DB averages match
    const dishAgg = (
      await (
        await getDishReviewsHandler(
          jsonReq(
            `http://localhost/api/reviews/dishes?dishId=${vegDish1.id}`,
            "GET"
          )
        )
      ).json()
    ).data;
    expect(dishAgg.reviewCount).toBeGreaterThanOrEqual(1);
    expect(dishAgg.averageRating).toBeGreaterThan(0);

    const restAgg = (
      await (
        await getRestaurantReviewsHandler(
          jsonReq(
            `http://localhost/api/reviews/restaurants?restaurantId=${restId}`,
            "GET"
          )
        )
      ).json()
    ).data;
    expect(restAgg.reviewCount).toBeGreaterThanOrEqual(1);

    // Taste Profile includes verified high rating AND honors explicit DishFeedback/maxSpiceLevel overrides
    const tpBefore = (
      await (
        await tasteProfileHandler(
          jsonReq("http://localhost/api/taste-profile", "GET", undefined, customer.token)
        )
      ).json()
    ).data.tasteProfile;
    expect(
      tpBefore.likedDishes.some((d: { dishId: string }) => d.dishId === vegDish1.id)
    ).toBe(true);
    expect(
      tpBefore.recommendations.every(
        (r: { spiceLevel: number }) => r.spiceLevel <= 3
      )
    ).toBe(true);

    // Explicit DISLIKE in DishFeedback overrides 5-star review
    await dishFeedbackHandler(
      jsonReq(
        "http://localhost/api/taste-profile/feedback",
        "POST",
        { dishId: vegDish1.id, action: "DISLIKE" },
        customer.token
      )
    );
    const tpAfterOverride = (
      await (
        await tasteProfileHandler(
          jsonReq("http://localhost/api/taste-profile", "GET", undefined, customer.token)
        )
      ).json()
    ).data.tasteProfile;
    expect(
      tpAfterOverride.dislikedDishes.some(
        (d: { dishId: string }) => d.dishId === vegDish1.id
      )
    ).toBe(true);

    // Owner updates and deletes reviews cleanly
    const patchMine = await patchRestaurantReviewHandler(
      jsonReq(
        `http://localhost/api/reviews/restaurants/${restRev.id}`,
        "PATCH",
        { overallRating: 5 },
        customer.token
      ),
      { params: Promise.resolve({ id: restRev.id }) }
    );
    expect((await patchMine.json()).data.review.overallRating).toBe(5);

    const delDish = await deleteDishReviewHandler(
      jsonReq(
        `http://localhost/api/reviews/dishes/${dishRev.id}`,
        "DELETE",
        undefined,
        customer.token
      ),
      { params: Promise.resolve({ id: dishRev.id }) }
    );
    expect(delDish.status).toBe(200);
    const delRest = await deleteRestaurantReviewHandler(
      jsonReq(
        `http://localhost/api/reviews/restaurants/${restRev.id}`,
        "DELETE",
        undefined,
        customer.token
      ),
      { params: Promise.resolve({ id: restRev.id }) }
    );
    expect(delRest.status).toBe(200);
  });

  it("3. PDF Receipts: single & group receipts, immutable historical prices, totals/discounts/payments, access control & long multi-page orders", async () => {
    const organizer = await signupUser("Receipt Org", "veg");
    const friend = await signupUser("Receipt Friend", "nonveg");
    const outsider = await signupUser("Receipt Outsider", "veg");

    // A. Single-user order receipt & historical price preservation
    await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: vegDish1.id, quantity: 2 },
        organizer.token
      )
    );
    const singlePrev = (
      await (
        await previewOrderHandler(
          jsonReq("http://localhost/api/orders/preview", "POST", {}, organizer.token)
        )
      ).json()
    ).data.preview;
    const singleOrder = (
      await (
        await placeOrderHandler(
          jsonReq(
            "http://localhost/api/orders",
            "POST",
            { confirmationId: singlePrev.confirmationId },
            organizer.token
          )
        )
      ).json()
    ).data.order;
    createdOrderIds.push(singleOrder.id);

    // Mutate catalog price in DB AFTER order placement -> receipt MUST preserve original unitPrice
    await prisma.dish.update({
      where: { id: vegDish1.id },
      data: { price: originalDish1Price + 500 },
    });

    const singlePdfRes = await orderReceiptHandler(
      jsonReq(
        `http://localhost/api/orders/${singleOrder.id}/receipt`,
        "GET",
        undefined,
        organizer.token
      ),
      { params: Promise.resolve({ id: singleOrder.id }) }
    );
    expect(singlePdfRes.status).toBe(200);
    expect(singlePdfRes.headers.get("content-type")).toBe("application/pdf");
    const singleBuf = Buffer.from(await singlePdfRes.arrayBuffer());
    expect(singleBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const { receiptData: singleMeta } = await generateOrderReceiptPdf(
      organizer.userId,
      singleOrder.id
    );
    expect(singleMeta.items[0].unitPriceInr).toBe(originalDish1Price);
    expect(singleMeta.finalTotalPaise).toBe(singleOrder.total * 100);

    // Unauthorized access blocked (403)
    const unauthPdf = await orderReceiptHandler(
      jsonReq(
        `http://localhost/api/orders/${singleOrder.id}/receipt`,
        "GET",
        undefined,
        outsider.token
      ),
      { params: Promise.resolve({ id: singleOrder.id }) }
    );
    expect(unauthPdf.status).toBe(403);

    // Restore original dish price before group order test
    await prisma.dish.update({
      where: { id: vegDish1.id },
      data: { price: originalDish1Price },
    });

    // B. Group order receipt with discount, split shares & payments
    const gRes = await createGroupHandler(
      jsonReq(
        "http://localhost/api/groups",
        "POST",
        {
          title: "Long Receipt Celebration Group",
          restaurantId: restId,
          splitMode: "ITEM_BASED",
          discountPaise: 2500,
        },
        organizer.token
      )
    );
    const groupObj = (await gRes.json()).data.group;
    const groupId = groupObj.id as string;
    createdGroupIds.push(groupId);
    const orgPid = groupObj.myParticipantId as string;

    const joinRes = await joinGroupHandler(
      jsonReq(
        "http://localhost/api/groups/join",
        "POST",
        { inviteCode: groupObj.inviteCode, dietPreference: "nonveg" },
        friend.token
      )
    );
    const friendPid = (await joinRes.json()).data.group.myParticipantId as string;

    await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: orgPid, dishId: vegDish2.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: friendPid, dishId: nonVegDish.id, quantity: 1 },
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    await demoPayHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/payments`,
        "POST",
        { participantId: friendPid, outcome: "PAID" },
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );

    const { receiptData: grpMeta } = await generateGroupReceiptPdf(
      friend.userId,
      groupId
    );
    expect(grpMeta.discountPaise).toBe(2500);
    expect(grpMeta.groupSection?.participants).toHaveLength(2);
    const sumShares = grpMeta.groupSection!.participants.reduce(
      (s, p) => s + p.payablePaise,
      0
    );
    expect(sumShares).toBe(grpMeta.finalTotalPaise);
    expect(grpMeta.groupSection!.totalPaidPaise).toBeGreaterThan(0);

    const grpHttpPdf = await groupReceiptHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/receipt`,
        "GET",
        undefined,
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(grpHttpPdf.status).toBe(200);
    const grpBuf = Buffer.from(await grpHttpPdf.arrayBuffer());
    expect(grpBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Unauthorized outsider rejected from group receipt (403)
    const outsiderGrpPdf = await groupReceiptHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/receipt`,
        "GET",
        undefined,
        outsider.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(outsiderGrpPdf.status).toBe(403);

    // C. Long restaurant name + 28 dishes pagination renders cleanly without truncating PDF structure
    const longBuf = renderReceiptPdfBuffer({
      title: "Group Order Receipt",
      orderNumber: "TWG-LONGPAGE01",
      orderDate: new Date().toISOString(),
      orderStatus: "DELIVERED",
      restaurantName:
        "The Grand Royal Coastal Biryani & Heritage Tandoor Kitchen Express — Indiranagar Flagship Branch",
      restaurantAddress: "100 Feet Road, Indiranagar, Bengaluru, Karnataka",
      customerName: "Kallepalli Vignesh",
      deliveryAddress: "42 Church Street, Bengaluru",
      items: Array.from({ length: 28 }, (_, idx) => ({
        dishId: `D_${idx}`,
        name: `Special Heritage Hyderabadi Dum Biryani Platter Course #${idx + 1}`,
        quantity: 1 + (idx % 3),
        unitPriceInr: 210 + idx * 5,
        lineTotalInr: (210 + idx * 5) * (1 + (idx % 3)),
      })),
      subtotalPaise: 1200000,
      taxesPaise: 60000,
      deliveryFeePaise: 0,
      discountPaise: 5000,
      finalTotalPaise: 1255000,
      paymentStatus: "PAID",
      paymentReference: "PAY-OK-LONG1",
      groupSection: {
        groupOrderId: "grp_long",
        groupTitle: "Annual Banquet",
        splitMode: "ITEM_BASED",
        totalPaidPaise: 1255000,
        totalPendingPaise: 0,
        participants: Array.from({ length: 12 }, (_, idx) => ({
          name: `Member ${idx + 1}`,
          dietPreference: idx % 2 === 0 ? "veg" : "nonveg",
          items: [
            {
              dishName: `Signature Dish ${idx + 1}`,
              quantity: 1,
              unitPriceInr: 300,
              lineSubtotalInr: 300,
            },
          ],
          itemSubtotalPaise: 30000,
          taxSharePaise: 1500,
          deliverySharePaise: 0,
          discountSharePaise: 0,
          payablePaise: 31500,
          paymentStatus: "PAID",
          paymentReference: `PAY-OK-${idx + 1}`,
        })),
      },
    });
    expect(longBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(longBuf.toString("ascii")).toContain("%%EOF");
    expect(longBuf.byteLength).toBeGreaterThan(2500);
  });

  it("4. Group Discount Consistency: Zero, Partial, Max-Clamped & Double-Application Guard", async () => {
    for (const testCase of [
      { label: "zero discount", requestedDiscountPaise: 0 },
      { label: "partial discount", requestedDiscountPaise: 5000 },
      { label: "max clamped discount", requestedDiscountPaise: 400000 },
    ] as const) {
      const org = await signupUser(`Org ${testCase.label}`, "veg");
      const friend = await signupUser(`Friend ${testCase.label}`, "nonveg");

      const gRes = await createGroupHandler(
        jsonReq(
          "http://localhost/api/groups",
          "POST",
          {
            title: `Group ${testCase.label}`,
            restaurantId: restId,
            splitMode: "ITEM_BASED",
          },
          org.token
        )
      );
      const group = (await gRes.json()).data.group;
      createdGroupIds.push(group.id);

      const jRes = await joinGroupHandler(
        jsonReq(
          "http://localhost/api/groups/join",
          "POST",
          { inviteCode: group.inviteCode, dietPreference: "nonveg" },
          friend.token
        )
      );
      const friendPid = (await jRes.json()).data.group.myParticipantId as string;

      await addGroupItemHandler(
        jsonReq(
          `http://localhost/api/groups/${group.id}/items`,
          "POST",
          { participantId: group.myParticipantId, dishId: vegDish1.id, quantity: 1 },
          org.token
        ),
        { params: Promise.resolve({ id: group.id }) }
      );
      await addGroupItemHandler(
        jsonReq(
          `http://localhost/api/groups/${group.id}/items`,
          "POST",
          { participantId: friendPid, dishId: nonVegDish.id, quantity: 1 },
          friend.token
        ),
        { params: Promise.resolve({ id: group.id }) }
      );

      const splitPatchRes = await updateSplitHandler(
        jsonReq(
          `http://localhost/api/groups/${group.id}`,
          "PATCH",
          {
            splitMode: "ITEM_BASED",
            discountPaise: testCase.requestedDiscountPaise,
          },
          org.token
        ),
        { params: Promise.resolve({ id: group.id }) }
      );
      expect(splitPatchRes.status).toBe(200);
      const updatedGroup = (await splitPatchRes.json()).data.group;

      const finRes = await finalizeGroupHandler(
        jsonReq(`http://localhost/api/groups/${group.id}/finalize`, "POST", {}, org.token),
        { params: Promise.resolve({ id: group.id }) }
      );
      expect(finRes.status).toBe(200);

      const prevJson = (
        await (
          await previewOrderHandler(
            jsonReq("http://localhost/api/orders/preview", "POST", {}, org.token)
          )
        ).json()
      ).data.preview;

      // Preview total matches exact discounted split total
      expect(prevJson.totalPaise).toBe(updatedGroup.split.finalTotalPaise);
      expect(prevJson.discountPaise).toBe(updatedGroup.split.discountPaise);
      const preDiscountPaise =
        (prevJson.subtotal + prevJson.taxes + prevJson.deliveryFee) * 100;
      const expectedDiscountPaise = Math.min(
        testCase.requestedDiscountPaise,
        preDiscountPaise
      );
      expect(prevJson.discountPaise).toBe(expectedDiscountPaise);
      expect(prevJson.totalPaise).toBe(preDiscountPaise - expectedDiscountPaise);

      const placeRes = await placeOrderHandler(
        jsonReq(
          "http://localhost/api/orders",
          "POST",
          { confirmationId: prevJson.confirmationId },
          org.token
        )
      );
      expect(placeRes.status).toBe(201);
      const placed = (await placeRes.json()).data.order;
      createdOrderIds.push(placed.id);

      // Placed Order, participant split sum, and PDF receipt match to the exact paisa
      expect(placed.totalPaise).toBe(updatedGroup.split.finalTotalPaise);
      expect(placed.discountPaise).toBe(expectedDiscountPaise);
      const sumSharesPaise = updatedGroup.split.participants.reduce(
        (acc: number, p: { payablePaise: number }) => acc + p.payablePaise,
        0
      );
      expect(sumSharesPaise).toBe(placed.totalPaise);

      const [orderReceipt, groupReceipt] = await Promise.all([
        generateOrderReceiptPdf(org.userId, placed.id),
        generateGroupReceiptPdf(friend.userId, group.id),
      ]);
      expect(orderReceipt.receiptData.discountPaise).toBe(expectedDiscountPaise);
      expect(orderReceipt.receiptData.finalTotalPaise).toBe(placed.totalPaise);
      expect(groupReceipt.receiptData.discountPaise).toBe(expectedDiscountPaise);
      expect(groupReceipt.receiptData.finalTotalPaise).toBe(placed.totalPaise);

      // Double-application guard: finalized group cannot be finalized again or re-used
      const dupFinalizeRes = await finalizeGroupHandler(
        jsonReq(`http://localhost/api/groups/${group.id}/finalize`, "POST", {}, org.token),
        { params: Promise.resolve({ id: group.id }) }
      );
      expect(dupFinalizeRes.status).toBe(409);
    }
  });
});
