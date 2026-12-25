import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as signupHandler } from "@/app/api/auth/signup/route";
import { GET as getCartHandler } from "@/app/api/cart/route";
import { POST as addCartItemHandler } from "@/app/api/cart/items/route";
import { POST as createGroupHandler, GET as listGroupsHandler } from "@/app/api/groups/route";
import { GET as previewInviteHandler, POST as joinGroupHandler } from "@/app/api/groups/join/route";
import {
  GET as getGroupDetailHandler,
  PATCH as patchGroupHandler,
} from "@/app/api/groups/[id]/route";
import { POST as addGroupParticipantHandler } from "@/app/api/groups/[id]/participants/route";
import { POST as addGroupItemHandler } from "@/app/api/groups/[id]/items/route";
import {
  DELETE as deleteGroupItemHandler,
  PATCH as patchGroupItemHandler,
} from "@/app/api/groups/[id]/items/[itemId]/route";
import { PATCH as patchGroupParticipantHandler } from "@/app/api/groups/[id]/participants/[participantId]/route";
import { POST as demoPayHandler } from "@/app/api/groups/[id]/payments/route";
import { POST as finalizeGroupHandler } from "@/app/api/groups/[id]/finalize/route";
import { prisma } from "@/lib/db";
import { loadAuthenticatedUserById } from "@/lib/auth";
import { placeOrderForUser, previewOrderForUser } from "@/lib/commerce-service";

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

describe("Group Ordering, Invite Links, Independent Diets & Demo Payments", () => {
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];
  const createdOrderIds: string[] = [];

  let sharedRestId = "";
  let vegDish = { id: "", name: "", price: 0 };
  let vegDish2 = { id: "", name: "", price: 0 };
  let nonVegDish = { id: "", name: "", price: 0 };
  let peanutDish = { id: "", name: "", price: 0 };

  beforeAll(async () => {
    const restaurants = await prisma.restaurant.findMany({
      where: { isOpen: true },
      include: { dishes: true },
    });

    for (const r of restaurants) {
      const vegSafe = r.dishes.filter(
        (d) =>
          d.vegType === "veg" &&
          d.allergensVerified &&
          d.allergens.length === 0
      );
      const nonVegSafe = r.dishes.filter(
        (d) =>
          d.vegType === "nonveg" &&
          d.allergensVerified &&
          !d.allergens.includes("peanut")
      );
      const peanutItem = r.dishes.find(
        (d) => d.allergensVerified && d.allergens.includes("peanut")
      );
      if (vegSafe.length >= 2 && nonVegSafe.length >= 1) {
        sharedRestId = r.id;
        vegDish = { id: vegSafe[0].id, name: vegSafe[0].name, price: vegSafe[0].price };
        vegDish2 = { id: vegSafe[1].id, name: vegSafe[1].name, price: vegSafe[1].price };
        nonVegDish = {
          id: nonVegSafe[0].id,
          name: nonVegSafe[0].name,
          price: nonVegSafe[0].price,
        };
        if (peanutItem) {
          peanutDish = {
            id: peanutItem.id,
            name: peanutItem.name,
            price: peanutItem.price,
          };
        }
        break;
      }
    }

    if (!sharedRestId) {
      throw new Error(
        "Dataset needs at least one open restaurant carrying both veg and non-veg dishes"
      );
    }
  });

  afterAll(async () => {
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

  async function signup(params: {
    name: string;
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens?: string[];
  }) {
    const email = `grp_${crypto.randomBytes(5).toString("hex")}@example.com`;
    const res = await signupHandler(
      jsonReq("http://localhost/api/auth/signup", "POST", {
        email,
        password: "Password123!",
        fullName: params.name,
        city: "Bengaluru",
        diet: params.diet,
        allergens: params.allergens ?? [],
        budget: 8000,
        deliveryAddress: "100 Indiranagar Main Rd, Bengaluru",
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    createdUserIds.push(json.data.user.id);
    return {
      userId: json.data.user.id as string,
      token: json.data.token as string,
      email,
    };
  }

  it("supports invite-link joining, independent veg/nonveg participant carts, nutrition/images, bill splits, demo payments, and safe checkout", async () => {
    const organizer = await signup({ name: "Aria (Veg Org)", diet: "veg" });
    const friendNonVeg = await signup({
      name: "Kabir (Friend 1)",
      diet: "nonveg",
      allergens: ["peanut"],
    });
    const friendVeg = await signup({ name: "Meera (Friend 2)", diet: "veg" });
    const outsider = await signup({ name: "Outsider", diet: "nonveg" });

    // 1. Organizer creates group order and obtains shareable invite code & URL path
    const createRes = await createGroupHandler(
      jsonReq(
        "http://localhost/api/groups",
        "POST",
        {
          title: "Office Feast",
          restaurantId: sharedRestId,
          splitMode: "ITEM_BASED",
          includeOrganizer: true,
        },
        organizer.token
      )
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).data.group;
    const groupId = created.id as string;
    const inviteCode = created.inviteCode as string;
    createdGroupIds.push(groupId);
    expect(inviteCode).toMatch(/^GRP-[A-F0-9]+$/);
    expect(created.invitePath).toContain(inviteCode);

    const orgParticipantId = created.myParticipantId as string;

    // Preview invite endpoint resolves metadata
    const invPreviewRes = await previewInviteHandler(
      jsonReq(
        `http://localhost/api/groups/join?inviteCode=${encodeURIComponent(inviteCode)}`,
        "GET",
        undefined,
        friendNonVeg.token
      )
    );
    expect(invPreviewRes.status).toBe(200);

    // 2. Friend 1 (Non-Veg) and Friend 2 (Veg) join via invite link/code
    const join1Res = await joinGroupHandler(
      jsonReq(
        "http://localhost/api/groups/join",
        "POST",
        { inviteCode, dietPreference: "nonveg" },
        friendNonVeg.token
      )
    );
    expect(join1Res.status).toBe(200);
    const joined1 = (await join1Res.json()).data.group;
    const friend1Pid = joined1.myParticipantId as string;
    expect(friend1Pid).toBeTruthy();
    expect(friend1Pid).not.toBe(orgParticipantId);

    const join2Res = await joinGroupHandler(
      jsonReq(
        "http://localhost/api/groups/join",
        "POST",
        { inviteCode, dietPreference: "veg" },
        friendVeg.token
      )
    );
    expect(join2Res.status).toBe(200);
    const joined2 = (await join2Res.json()).data.group;
    const friend2Pid = joined2.myParticipantId as string;
    expect(friend2Pid).not.toBe(friend1Pid);

    // 3. Friend 1 adds non-veg dish (Chicken Biryani / nonveg dish) even though Organizer is strictly veg!
    const f1AddRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: friend1Pid, dishId: nonVegDish.id, quantity: 1 },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(f1AddRes.status).toBe(201);

    // Organizer's veg profile STILL prevents Organizer from adding non-veg dish for Organizer!
    const orgNonVegBlocked = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: orgParticipantId, dishId: nonVegDish.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(orgNonVegBlocked.status).toBe(422);

    // Participant allergen check still enforced strictly (peanut dish blocked for Friend 1)
    if (peanutDish.id) {
      const peanutBlocked = await addGroupItemHandler(
        jsonReq(
          `http://localhost/api/groups/${groupId}/items`,
          "POST",
          { participantId: friend1Pid, dishId: peanutDish.id, quantity: 1 },
          friendNonVeg.token
        ),
        { params: Promise.resolve({ id: groupId }) }
      );
      expect(peanutBlocked.status).toBe(422);
    }

    // 4 & 5 & 6 & 7. Organizer adds veg dish 1; Friend 2 adds veg dish 2
    const orgAddRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: orgParticipantId, dishId: vegDish.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(orgAddRes.status).toBe(201);

    const f2AddRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { dishId: vegDish2.id, quantity: 1 }, // omitting participantId resolves Friend 2's own participant ID
        friendVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(f2AddRes.status).toBe(201);

    // 8 & 9 & 10. Verify Organizer and Friends see all 3 participants' items + metadata, and cross-participant mutations fail
    const orgViewRes = await getGroupDetailHandler(
      jsonReq(`http://localhost/api/groups/${groupId}`, "GET", undefined, organizer.token),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(orgViewRes.status).toBe(200);
    const orgGroup = (await orgViewRes.json()).data.group;
    expect(orgGroup.split.participants).toHaveLength(3);
    for (const part of orgGroup.split.participants) {
      expect(part.items).toHaveLength(1);
      expect(part.items[0].imageUrl).toBeTruthy();
      expect(part.items[0].restaurantName).toBeTruthy();
    }
    const friend1Slice = orgGroup.split.participants.find(
      (p: { participantId: string }) => p.participantId === friend1Pid
    );
    expect(friend1Slice.dietPreference).toBe("nonveg");
    expect(friend1Slice.items[0].dishId).toBe(nonVegDish.id);

    // Permanent user profiles unchanged
    const orgPrefRow = await prisma.userPreference.findUnique({
      where: { userId: organizer.userId },
    });
    const f1PrefRow = await prisma.userPreference.findUnique({
      where: { userId: friendNonVeg.userId },
    });
    expect(orgPrefRow?.diet).toBe("veg");
    expect(f1PrefRow?.diet).toBe("nonveg");

    // Order-scoped diet switch does NOT touch user_preferences
    const orgTempSwitchRes = await patchGroupParticipantHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/participants/${friend2Pid}`,
        "PATCH",
        { dietPreference: "jain" },
        friendVeg.token
      ),
      { params: Promise.resolve({ id: groupId, participantId: friend2Pid }) }
    );
    // Only fails if vegDish2 is non-jain; either way user_preferences must remain "veg"
    expect([200, 409]).toContain(orgTempSwitchRes.status);
    const f2PrefAfter = await prisma.userPreference.findUnique({
      where: { userId: friendVeg.userId },
    });
    expect(f2PrefAfter?.diet).toBe("veg");

    // Friend 1 CANNOT add or mutate Friend 2's cart (403)
    const crossEditRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: friend2Pid, dishId: vegDish.id, quantity: 1 },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(crossEditRes.status).toBe(403);

    // Outsider cannot view group
    const outsiderRes = await getGroupDetailHandler(
      jsonReq(`http://localhost/api/groups/${groupId}`, "GET", undefined, outsider.token),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(outsiderRes.status).toBe(403);

    // Friend sees group in /api/groups list with own myParticipantId
    const f1ListRes = await listGroupsHandler(
      jsonReq("http://localhost/api/groups", "GET", undefined, friendNonVeg.token)
    );
    const f1ListJson = await f1ListRes.json();
    expect(f1ListJson.data.groups[0].myParticipantId).toBe(friend1Pid);

    // 11 & 12. Quantity update + removal reflect immediately & reconcile exact
    const f1ItemId = friend1Slice.items[0].itemId as string;
    const f1IncRes = await patchGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items/${f1ItemId}`,
        "PATCH",
        { quantity: 2 },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId, itemId: f1ItemId }) }
    );
    expect(f1IncRes.status).toBe(200);
    const afterInc = (await f1IncRes.json()).data.group;
    expect(afterInc.split.reconciledSumPaise).toBe(afterInc.split.finalTotalPaise);

    // Remove and re-add Friend 2 item
    const f2ItemId = orgGroup.split.participants.find(
      (p: { participantId: string }) => p.participantId === friend2Pid
    ).items[0].itemId as string;
    const f2DelRes = await deleteGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items/${f2ItemId}`,
        "DELETE",
        undefined,
        friendVeg.token
      ),
      { params: Promise.resolve({ id: groupId, itemId: f2ItemId }) }
    );
    expect(f2DelRes.status).toBe(200);

    const f2ReAddRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: friend2Pid, dishId: vegDish2.id, quantity: 1 },
        friendVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(f2ReAddRes.status).toBe(201);

    // 13 & 14 & 15 & 16. Toggle Equal Split and back to Item-Based Split -> exact sum always holds
    const equalRes = await patchGroupHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}`,
        "PATCH",
        { splitMode: "EQUAL" },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(equalRes.status).toBe(200);
    const equalGroup = (await equalRes.json()).data.group;
    expect(equalGroup.split.activeParticipantCount).toBe(3);
    expect(equalGroup.split.reconcilesExact).toBe(true);
    expect(equalGroup.split.reconciledSumPaise).toBe(equalGroup.split.finalTotalPaise);

    const itemModeRes = await patchGroupHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}`,
        "PATCH",
        { splitMode: "ITEM_BASED" },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(itemModeRes.status).toBe(200);
    const itemGroup = (await itemModeRes.json()).data.group;
    expect(itemGroup.split.reconciledSumPaise).toBe(itemGroup.split.finalTotalPaise);

    // 17. Demo Payment workflow: FAILED -> PAID -> Duplicate blocked -> Cross-user blocked
    const failPayRes = await demoPayHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/payments`,
        "POST",
        { participantId: friend1Pid, outcome: "FAILED" },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(failPayRes.status).toBe(200);
    expect((await failPayRes.json()).data.payment.status).toBe("FAILED");

    const okPayRes = await demoPayHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/payments`,
        "POST",
        { participantId: friend1Pid, outcome: "PAID" },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(okPayRes.status).toBe(200);
    const okPayJson = (await okPayRes.json()).data;
    expect(okPayJson.payment.isDemo).toBe(true);
    expect(okPayJson.payment.status).toBe("PAID");
    expect(okPayJson.group.paymentSummary.totalPaidPaise).toBeGreaterThan(0);
    expect(okPayJson.group.paymentSummary.totalPendingPaise).toBeGreaterThan(0);

    // Duplicate PAID blocked cleanly
    const dupPayRes = await demoPayHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/payments`,
        "POST",
        { participantId: friend1Pid, outcome: "PAID" },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(dupPayRes.status).toBe(409);

    // Friend 1 CANNOT trigger payment on Friend 2's share
    const crossPayRes = await demoPayHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/payments`,
        "POST",
        { participantId: friend2Pid, outcome: "PAID" },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(crossPayRes.status).toBe(403);

    // 19. Modifying Friend 1's cart after PAID reverts PAID -> PENDING automatically
    const bumpAfterPayRes = await patchGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items/${f1ItemId}`,
        "PATCH",
        { quantity: 3 },
        friendNonVeg.token
      ),
      { params: Promise.resolve({ id: groupId, itemId: f1ItemId }) }
    );
    expect(bumpAfterPayRes.status).toBe(200);
    const afterBump = (await bumpAfterPayRes.json()).data.group;
    const f1AfterBump = afterBump.split.participants.find(
      (p: { participantId: string }) => p.participantId === friend1Pid
    );
    expect(f1AfterBump.paymentStatus).toBe("PENDING");
    expect(f1AfterBump.pendingPaise).toBeGreaterThan(0);

    // 20. Organizer finalizes mixed veg + nonveg group into Organizer's cart with pending warning & completes explicit checkout
    const finRes = await finalizeGroupHandler(
      jsonReq(`http://localhost/api/groups/${groupId}/finalize`, "POST", {}, organizer.token),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(finRes.status).toBe(200);
    const finJson = (await finRes.json()).data;
    expect(finJson.pendingPaymentWarning).toBeTruthy();
    expect(finJson.cart.itemCount).toBe(5); // 1 veg + 3 nonveg + 1 veg2

    // Preview + Place Order works cleanly for the finalized mixed group cart
    const orgUser = await loadAuthenticatedUserById(organizer.userId);
    expect(orgUser).toBeTruthy();
    const preview = await previewOrderForUser(orgUser!);
    expect(preview.confirmationId).toBeTruthy();
    const placed = await placeOrderForUser(orgUser!, preview.confirmationId);
    createdOrderIds.push(placed.id);
    expect(placed.status).toBe("PLACED");

    // Organizer's single-user cart remains strictly veg for future personal additions!
    const personalNonVegRes = await addCartItemHandler(
      jsonReq(
        "http://localhost/api/cart/items",
        "POST",
        { dishId: nonVegDish.id, quantity: 1 },
        organizer.token
      )
    );
    expect(personalNonVegRes.status).toBe(422);
    const personalCartRes = await getCartHandler(
      jsonReq("http://localhost/api/cart", "GET", undefined, organizer.token)
    );
    expect(personalCartRes.status).toBe(200);
  });

  it("assigns dishes to the selected participant (organizer -> Raji non-veg vs organizer -> self veg) without touching organizer personal cart", async () => {
    const organizer = await signup({ name: "KALLEPALLI VIGNESH", diet: "veg" });
    const friend = await signup({ name: "Friend 2", diet: "veg" });

    // Create main group and an unrelated second group to test cross-group rejection
    const createMainRes = await createGroupHandler(
      jsonReq(
        "http://localhost/api/groups",
        "POST",
        { title: "Team Feast", restaurantId: sharedRestId, splitMode: "ITEM_BASED" },
        organizer.token
      )
    );
    expect(createMainRes.status).toBe(201);
    const mainGroup = (await createMainRes.json()).data.group;
    const groupId = mainGroup.id as string;
    const orgPid = mainGroup.myParticipantId as string;
    createdGroupIds.push(groupId);

    const otherGroupRes = await createGroupHandler(
      jsonReq("http://localhost/api/groups", "POST", { title: "Other Group" }, friend.token)
    );
    const otherGroup = (await otherGroupRes.json()).data.group;
    createdGroupIds.push(otherGroup.id);
    const otherGroupPid = otherGroup.myParticipantId as string;

    // 1. Organizer adds Raji (Non-Veg) and Friend 2 (Veg)
    const addRajiRes = await addGroupParticipantHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/participants`,
        "POST",
        { name: "Raji", dietPreference: "nonveg" },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(addRajiRes.status).toBe(201);
    const afterRaji = (await addRajiRes.json()).data.group;
    const rajiPid = afterRaji.split.participants.find(
      (p: { name: string }) => p.name === "Raji"
    ).participantId as string;

    const joinF2Res = await joinGroupHandler(
      jsonReq(
        "http://localhost/api/groups/join",
        "POST",
        { inviteCode: mainGroup.inviteCode, dietPreference: "veg" },
        friend.token
      )
    );
    expect(joinF2Res.status).toBe(200);
    const friend2Pid = (await joinF2Res.json()).data.group.myParticipantId as string;

    // 2. Organizer selects Raji and adds non-veg dish (e.g. Chicken Biryani) even though Organizer is Veg
    const addToRajiRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: rajiPid, dishId: nonVegDish.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(addToRajiRes.status).toBe(201);
    const afterAddRaji = (await addToRajiRes.json()).data.group;

    // Saved strictly under Raji's participantId, NOT organizer's participantId
    const rajiAfter1 = afterAddRaji.split.participants.find(
      (p: { participantId: string }) => p.participantId === rajiPid
    );
    const orgAfter1 = afterAddRaji.split.participants.find(
      (p: { participantId: string }) => p.participantId === orgPid
    );
    expect(rajiAfter1.items).toHaveLength(1);
    expect(rajiAfter1.items[0].dishId).toBe(nonVegDish.id);
    expect(orgAfter1.items).toHaveLength(0);

    // 3. Organizer's personal cart remains completely empty (0 items)
    const orgPersonalCart = await getCartHandler(
      jsonReq("http://localhost/api/cart", "GET", undefined, organizer.token)
    );
    expect((await orgPersonalCart.json()).data.cart.itemCount).toBe(0);

    // 4 & 5. Organizer selects self and adds veg dish (saved under orgPid); Friend 2 adds veg dish 2
    const addToOrgRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: orgPid, dishId: vegDish.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(addToOrgRes.status).toBe(201);

    const addToF2Res = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: friend2Pid, dishId: vegDish2.id, quantity: 2 },
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(addToF2Res.status).toBe(201);

    // 7. Vegetarian participant (Friend 2 & Organizer) CANNOT receive non-veg dish
    const vegBlocked = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: friend2Pid, dishId: nonVegDish.id, quantity: 1 },
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(vegBlocked.status).toBe(422);

    // 13. Unauthorized participant assignment rejected:
    // Friend 2 cannot assign an item to Raji (403) & cannot assign a participantId from another group (404)
    const crossPartRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: rajiPid, dishId: vegDish.id, quantity: 1 },
        friend.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(crossPartRes.status).toBe(403);

    const foreignPidRes = await addGroupItemHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}/items`,
        "POST",
        { participantId: otherGroupPid, dishId: vegDish.id, quantity: 1 },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(foreignPidRes.status).toBe(404);

    // 9, 10, 11. Organizer & Friend views match item-based participant splits & exact reconciliation
    const detail = (await (
      await getGroupDetailHandler(
        jsonReq(`http://localhost/api/groups/${groupId}`, "GET", undefined, organizer.token),
        { params: Promise.resolve({ id: groupId }) }
      )
    ).json()).data.group;
    expect(detail.split.participants).toHaveLength(3);
    expect(detail.split.reconcilesExact).toBe(true);
    expect(detail.split.reconciledSumPaise).toBe(detail.split.finalTotalPaise);

    // 12. Equal split includes all 3 active participants
    const eqRes = await patchGroupHandler(
      jsonReq(
        `http://localhost/api/groups/${groupId}`,
        "PATCH",
        { splitMode: "EQUAL" },
        organizer.token
      ),
      { params: Promise.resolve({ id: groupId }) }
    );
    expect(eqRes.status).toBe(200);
    const eqGroup = (await eqRes.json()).data.group;
    expect(eqGroup.split.activeParticipantCount).toBe(3);
    expect(eqGroup.split.reconcilesExact).toBe(true);
    expect(eqGroup.split.reconciledSumPaise).toBe(eqGroup.split.finalTotalPaise);
  });
});
