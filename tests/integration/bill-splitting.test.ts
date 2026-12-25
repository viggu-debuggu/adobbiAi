import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as signupHandler } from "@/app/api/auth/signup/route";
import { GET as getCartHandler } from "@/app/api/cart/route";
import { POST as createGroupHandler } from "@/app/api/groups/route";
import {
  GET as getGroupDetailHandler,
  PATCH as patchGroupHandler,
} from "@/app/api/groups/[id]/route";
import { POST as addGroupParticipantHandler } from "@/app/api/groups/[id]/participants/route";
import {
  DELETE as deleteGroupParticipantHandler,
  PATCH as patchGroupParticipantHandler,
} from "@/app/api/groups/[id]/participants/[participantId]/route";
import { POST as addGroupItemHandler } from "@/app/api/groups/[id]/items/route";
import {
  DELETE as deleteGroupItemHandler,
  PATCH as patchGroupItemHandler,
} from "@/app/api/groups/[id]/items/[itemId]/route";
import { POST as finalizeGroupHandler } from "@/app/api/groups/[id]/finalize/route";
import { calculateGroupBillSplit } from "@/lib/bill-splitter";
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

function assertExactReconciliation(split: {
  reconcilesExact: boolean;
  reconciledSumPaise: number;
  finalTotalPaise: number;
  participants: Array<{ payablePaise: number }>;
}) {
  expect(split.reconcilesExact).toBe(true);
  expect(split.reconciledSumPaise).toBe(split.finalTotalPaise);
  const sum = split.participants.reduce((acc, p) => acc + p.payablePaise, 0);
  expect(sum).toBe(split.finalTotalPaise);
}

describe("Group Order Bill Splitting Complete Suite (math + isolated test DB)", () => {
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  let openRestId = "";
  let dishA = { id: "", name: "", price: 0 };
  let dishB = { id: "", name: "", price: 0 };

  beforeAll(async () => {
    const restaurants = await prisma.restaurant.findMany({
      where: { isOpen: true, city: "Bengaluru" },
      include: { dishes: true },
    });

    for (const rest of restaurants) {
      const safeDishes = rest.dishes.filter(
        (d) => d.vegType === "veg" && d.allergens.length === 0
      );
      if (safeDishes.length >= 2) {
        openRestId = rest.id;
        dishA = { id: safeDishes[0].id, name: safeDishes[0].name, price: safeDishes[0].price };
        dishB = { id: safeDishes[1].id, name: safeDishes[1].name, price: safeDishes[1].price };
        break;
      }
    }

    if (!openRestId) {
      throw new Error("Need at least 1 Bengaluru open restaurant with >=2 veg allergen-free dishes");
    }
  });

  afterAll(async () => {
    if (createdGroupIds.length > 0) {
      await prisma.groupOrder.deleteMany({
        where: { id: { in: createdGroupIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  async function signupUser(name: string) {
    const email = `split_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const res = await signupHandler(
      jsonReq("http://localhost/api/auth/signup", "POST", {
        email,
        password: "Password123!",
        fullName: name,
        city: "Bengaluru",
        diet: "veg",
        allergens: [],
        budget: 5000,
        deliveryAddress: "12 MG Road, Bengaluru",
      })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    createdUserIds.push(json.data.user.id);
    return {
      token: json.data.token as string,
      userId: json.data.user.id as string,
      email,
    };
  }

  it("1. Divides evenly across 2, 3 (uneven ₹1,000.01), and 4 participants with organizer included", () => {
    // 4 participants, total = ₹1,000 (100000 paise) -> ₹250 each
    const fourEqual = calculateGroupBillSplit({
      splitMode: "EQUAL",
      taxPaiseOverride: 0,
      deliveryFeePaiseOverride: 0,
      participants: [
        { id: "org", name: "Organizer", isOrganizer: true, isParticipating: true },
        { id: "p2", name: "Person 2", isOrganizer: false },
        { id: "p3", name: "Person 3", isOrganizer: false },
        { id: "p4", name: "Person 4", isOrganizer: false },
      ],
      items: [
        {
          participantId: "org",
          dishId: "D1",
          dishName: "Feast",
          unitPricePaise: 100000,
          quantity: 1,
        },
      ],
    });
    expect(fourEqual.activeParticipantCount).toBe(4);
    expect(fourEqual.participants.map((p) => p.payablePaise)).toEqual([
      25000, 25000, 25000, 25000,
    ]);
    assertExactReconciliation(fourEqual);

    // 3 participants, total = ₹1,000.01 (100001 paise) -> ₹333.34, ₹333.34, ₹333.33
    const threeUneven = calculateGroupBillSplit({
      splitMode: "EQUAL",
      taxPaiseOverride: 0,
      deliveryFeePaiseOverride: 0,
      participants: [
        { id: "p1", name: "P1", isOrganizer: true },
        { id: "p2", name: "P2", isOrganizer: false },
        { id: "p3", name: "P3", isOrganizer: false },
      ],
      items: [
        {
          participantId: "p1",
          dishId: "D1",
          dishName: "Meal",
          unitPricePaise: 100001,
          quantity: 1,
        },
      ],
    });
    expect(threeUneven.participants.map((p) => p.payablePaise)).toEqual([
      33334, 33334, 33333,
    ]);
    assertExactReconciliation(threeUneven);

    // ₹201 matches checkout calculateCartTotal (₹201 + ₹10 GST + ₹40 delivery = ₹251 = 25100p)
    const twoEqualWhole = calculateGroupBillSplit({
      splitMode: "EQUAL",
      participants: [
        { id: "p1", name: "P1", isOrganizer: true },
        { id: "p2", name: "P2", isOrganizer: false },
      ],
      items: [
        {
          participantId: "p1",
          dishId: "D1",
          dishName: "Dosa",
          unitPricePaise: 20100,
          quantity: 1,
        },
      ],
    });
    expect(twoEqualWhole.finalTotalPaise).toBe(25100);
    expect(twoEqualWhole.participants.map((p) => p.payablePaise)).toEqual([
      12550, 12550,
    ]);
    assertExactReconciliation(twoEqualWhole);

    // Odd total paise with 2 participants divides remainder cleanly (+1 paisa first)
    const twoEqualOdd = calculateGroupBillSplit({
      splitMode: "EQUAL",
      taxPaiseOverride: 1005,
      deliveryFeePaiseOverride: 4000,
      participants: [
        { id: "p1", name: "P1", isOrganizer: true },
        { id: "p2", name: "P2", isOrganizer: false },
      ],
      items: [
        {
          participantId: "p1",
          dishId: "D1",
          dishName: "Dosa",
          unitPricePaise: 20100,
          quantity: 1,
        },
      ],
    });
    expect(twoEqualOdd.finalTotalPaise).toBe(25105);
    expect(twoEqualOdd.participants.map((p) => p.payablePaise)).toEqual([
      12553, 12552,
    ]);
    assertExactReconciliation(twoEqualOdd);
  });

  it("2. Supports item-based splitting (₹400/₹300/₹300), discounts without negative shares, and non-participating organizer", () => {
    // 3 friends: ₹400, ₹300, ₹300 => ₹1,000 subtotal, 5% GST = ₹50, ₹0 delivery >= ₹500 => ₹1,050 total
    const itemSplit = calculateGroupBillSplit({
      splitMode: "ITEM_BASED",
      participants: [
        { id: "org", name: "Organizer (Not Eating)", isOrganizer: true, isParticipating: false },
        { id: "a", name: "Person A", isOrganizer: false },
        { id: "b", name: "Person B", isOrganizer: false },
        { id: "c", name: "Person C", isOrganizer: false },
      ],
      items: [
        { participantId: "a", dishId: "DA", dishName: "Biryani", unitPriceInr: 400, quantity: 1 },
        { participantId: "b", dishId: "DB", dishName: "Dosa", unitPriceInr: 300, quantity: 1 },
        { participantId: "c", dishId: "DC", dishName: "Curry", unitPriceInr: 300, quantity: 1 },
      ],
    });

    expect(itemSplit.activeParticipantCount).toBe(3);
    expect(itemSplit.participants.find((p) => p.participantId === "org")?.payablePaise).toBe(0);
    // 40%, 30%, 30% of ₹50 (5000p) tax => 2000p, 1500p, 1500p
    expect(itemSplit.participants.find((p) => p.participantId === "a")?.payablePaise).toBe(42000);
    expect(itemSplit.participants.find((p) => p.participantId === "b")?.payablePaise).toBe(31500);
    expect(itemSplit.participants.find((p) => p.participantId === "c")?.payablePaise).toBe(31500);
    assertExactReconciliation(itemSplit);

    // Non-participating organizer in EQUAL split: ₹1,000 divided ONLY by 3 friends (NOT 4!)
    const equalExclOrg = calculateGroupBillSplit({
      splitMode: "EQUAL",
      taxPaiseOverride: 0,
      deliveryFeePaiseOverride: 0,
      participants: [
        { id: "org", name: "Organizer", isOrganizer: true, isParticipating: false },
        { id: "a", name: "Friend 1", isOrganizer: false },
        { id: "b", name: "Friend 2", isOrganizer: false },
        { id: "c", name: "Friend 3", isOrganizer: false },
      ],
      items: [
        { participantId: "a", dishId: "DA", dishName: "Combo", unitPricePaise: 100000, quantity: 1 },
      ],
    });
    expect(equalExclOrg.activeParticipantCount).toBe(3);
    expect(equalExclOrg.participants.map((p) => p.payablePaise)).toEqual([
      0, 33334, 33333, 33333,
    ]);
    assertExactReconciliation(equalExclOrg);

    // Heavy discount close to preDiscountTotal MUST NEVER produce negative payablePaise
    const discounted = calculateGroupBillSplit({
      splitMode: "ITEM_BASED",
      discountPaise: 51000,
      participants: [
        { id: "a", name: "A", isOrganizer: true },
        { id: "b", name: "B", isOrganizer: false },
      ],
      items: [
        { participantId: "a", dishId: "DA", dishName: "A", unitPriceInr: 400, quantity: 1 },
        { participantId: "b", dishId: "DB", dishName: "B", unitPriceInr: 50, quantity: 1 },
      ],
    });
    for (const p of discounted.participants) {
      expect(p.payablePaise).toBeGreaterThanOrEqual(0);
    }
    assertExactReconciliation(discounted);
  });

  it("3. Handles participant exclusion, participant removal, item qty edits, duplicate prevention & concurrent mutations in PostgreSQL", async () => {
    const organizer = await signupUser("Group Organizer");
    const friend1 = await signupUser("Friend One");
    const friend2 = await signupUser("Friend Two");

    // Create group with organizer excluded from split initially
    const createRes = await createGroupHandler(
      jsonReq(
        "http://localhost/api/groups",
        "POST",
        {
          title: "Dinner Split",
          restaurantId: openRestId,
          splitMode: "EQUAL",
          includeOrganizer: false,
        },
        organizer.token
      )
    );
    expect(createRes.status).toBe(201);
    const createdGroup = (await createRes.json()).data.group;
    const groupId = createdGroup.id as string;
    createdGroupIds.push(groupId);
    const orgParticipantId = createdGroup.split.participants[0].participantId as string;

    // Organizer excluded => cannot receive items while opted out
    const blockedOrgItem = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: orgParticipantId, dishId: dishA.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(blockedOrgItem.status).toBe(409);

    // Add Friend 1 & Friend 2
    const addF1Res = await addGroupParticipantHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/participants`,
        "POST",
        { name: "Friend One", email: friend1.email },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(addF1Res.status).toBe(201);

    // Duplicate participant rejected (no double allocation)
    const dupF1Res = await addGroupParticipantHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/participants`,
        "POST",
        { name: "Friend One Again", email: friend1.email },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(dupF1Res.status).toBe(409);

    const addF2Res = await addGroupParticipantHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/participants`,
        "POST",
        { name: "Friend Two", email: friend2.email },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(addF2Res.status).toBe(201);
    const gAfterAdd = (await addF2Res.json()).data.group;
    const f1Id = gAfterAdd.split.participants.find(
      (p: { name: string }) => p.name === "Friend One"
    ).participantId as string;
    const f2Id = gAfterAdd.split.participants.find(
      (p: { name: string }) => p.name === "Friend Two"
    ).participantId as string;

    // Concurrent item additions for Friend 1 on the same dish must atomically accumulate quantity = 3 (no duplicate line items)
    const [conc1, conc2] = await Promise.all([
      addGroupItemHandler(
        jsonReq(
          `http://localhost/api/groups/${groupId}/items`,
          "POST",
          { participantId: f1Id, dishId: dishA.id, quantity: 1 },
          organizer.token
        ),
        { params: Promise.resolve({ id: groupId }) }
      ),
      addGroupItemHandler(
        jsonReq(
          `http://localhost/api/groups/${groupId}/items`,
          "POST",
          { participantId: f1Id, dishId: dishA.id, quantity: 2 },
          friend1.token
        ),
        { params: Promise.resolve({ id: groupId }) }
      ),
    ]);
    expect(conc1.status).toBe(201);
    expect(conc2.status).toBe(201);

    // Add item for Friend 2
    const f2ItemRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: f2Id, dishId: dishB.id, quantity: 1 },
        friend2.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    const gWithItems = (await f2ItemRes.json()).data.group;
    const f1Split = gWithItems.split.participants.find(
      (p: { participantId: string }) => p.participantId === f1Id
    );
    expect(f1Split.items).toHaveLength(1);
    expect(f1Split.items[0].quantity).toBe(3);
    assertExactReconciliation(gWithItems.split);

    // Modify Friend 1's item quantity from 3 -> 2
    const f1ItemId = f1Split.items[0].itemId as string;
    const patchQtyRes = await patchGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items/${f1ItemId}`,
        "PATCH",
        { quantity: 2 },
        friend1.token
      ),
      { params: Promise.resolve({ id: groupId, itemId: f1ItemId }) }
    );
    expect(patchQtyRes.status).toBe(200);
    const gUpdatedQty = (await patchQtyRes.json()).data.group;
    expect(
      gUpdatedQty.split.participants.find(
        (p: { participantId: string }) => p.participantId === f1Id
      ).items[0].quantity
    ).toBe(2);
    assertExactReconciliation(gUpdatedQty.split);

    // Remove Friend 2 from group -> Friend 2's item & charge excluded cleanly, active count becomes 1
    const removeF2Res = await deleteGroupParticipantHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/participants/${f2Id}`,
        "DELETE",
        undefined,
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId, participantId: f2Id }) }
    );
    expect(removeF2Res.status).toBe(200);
    const gAfterRemove = (await removeF2Res.json()).data.group;
    expect(gAfterRemove.split.activeParticipantCount).toBe(1);
    expect(
      gAfterRemove.split.participants.some(
        (p: { participantId: string }) => p.participantId === f2Id
      )
    ).toBe(false);
    // Removed user can no longer view group
    const removedAccess = await getGroupDetailHandler(
      jsonReq(`http://localhost/api/groups/${groupId}`, "GET", undefined, friend2.token),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(removedAccess.status).toBe(403);
    assertExactReconciliation(gAfterRemove.split);

    // Re-enable organizer & apply ₹20 (2000 paise) discount in EQUAL split => divided evenly across 2 active participants
    const patchOptInRes = await patchGroupParticipantHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/participants/${orgParticipantId}`,
        "PATCH",
        { isParticipating: true },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId, participantId: orgParticipantId }) }
    );
    expect(patchOptInRes.status).toBe(200);

    const applyDiscountRes = await patchGroupHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}`,
        "PATCH",
        { splitMode: "EQUAL", discountPaise: 2000 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(applyDiscountRes.status).toBe(200);
    const gDiscount = (await applyDiscountRes.json()).data.group;
    expect(gDiscount.split.activeParticipantCount).toBe(2);
    expect(gDiscount.split.discountPaise).toBe(2000);
    assertExactReconciliation(gDiscount.split);

    // Remove item & re-add cleanly
    const delItemRes = await deleteGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items/${f1ItemId}`,
        "DELETE",
        undefined,
        friend1.token
      ),
      { params: Promise.resolve({ id: groupId, itemId: f1ItemId }) }
    );
    expect(delItemRes.status).toBe(200);

    const reAddRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: orgParticipantId, dishId: dishA.id, quantity: 2 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(reAddRes.status).toBe(201);

    // Concurrent finalization: only 1 request succeeds cleanly; second fails with 409 GROUP_LOCKED
    const [fin1, fin2] = await Promise.all([
      finalizeGroupHandler(
        jsonReq(`http://localhost/api/groups/${groupId}/finalize`, "POST", {}, organizer.token),
        { params: Promise.resolve({ id: groupId }) }
      ),
      finalizeGroupHandler(
        jsonReq(`http://localhost/api/groups/${groupId}/finalize`, "POST", {}, organizer.token),
        { params: Promise.resolve({ id: groupId }) }
      ),
    ]);
    const statuses = [fin1.status, fin2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const orgCartRes = await getCartHandler(
      jsonReq("http://localhost/api/cart", "GET", undefined, organizer.token)
    );
    const orgCartJson = await orgCartRes.json();
    expect(orgCartJson.data.cart.itemCount).toBe(2);
  });
});
