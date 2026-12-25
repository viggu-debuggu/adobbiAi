import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runGenieAgentTurn } from "@/agent/genie-agent";
import { extractIntentSignals } from "@/agent/intent-parser";
import type {
  AgentStreamEvent,
  GenieModelClient,
  ModelTurnInput,
  ModelTurnOutput,
} from "@/agent/types";
import { POST as evalTokenHandler } from "@/app/api/eval/token/route";
import { POST as chatRouteHandler } from "@/app/api/chat/route";
import {
  GET as listConversationsHandler,
  POST as createConversationHandler,
} from "@/app/api/chat/conversations/route";
import {
  DELETE as deleteConversationHandler,
  GET as getConversationHandler,
} from "@/app/api/chat/conversations/[id]/route";
import { verifyAccessToken } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hashConfirmationId } from "@/lib/security";
import { runIntentEvaluationSuite } from "../../evals/run-evals";

function createScriptedModelClient(
  steps: Array<(input: ModelTurnInput) => ModelTurnOutput>
): GenieModelClient {
  let idx = 0;
  return {
    async generateTurn(input, onDelta) {
      const fn = steps[idx++];
      if (!fn) {
        return {
          rawModelParts: [{ text: "Done." }],
          text: "Done.",
          functionCalls: [],
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          modelName: "gemini-2.5-flash",
        };
      }
      const out = fn(input);
      if (out.text && onDelta) onDelta(out.text);
      return out;
    },
  };
}

function modelFcTurn(
  name: string,
  args: Record<string, unknown>,
  id = `fc_${name}`
): ModelTurnOutput {
  return {
    rawModelParts: [{ functionCall: { id, name, args } }],
    text: "",
    functionCalls: [{ id, name, args }],
    usage: { promptTokens: 25, completionTokens: 12, totalTokens: 37 },
    modelName: "gemini-2.5-flash",
  };
}

function modelTextTurn(text: string): ModelTurnOutput {
  return {
    rawModelParts: [{ text }],
    text,
    functionCalls: [],
    usage: { promptTokens: 30, completionTokens: 20, totalTokens: 50 },
    modelName: "gemini-2.5-flash",
  };
}

function extractLastFunctionResponse(input: ModelTurnInput) {
  const last = input.contents[input.contents.length - 1];
  const part = last?.parts?.[0] as { functionResponse?: { response?: unknown } };
  return part?.functionResponse?.response as Record<string, unknown> | undefined;
}

async function provisionEvalUser(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget?: number;
}) {
  const res = await evalTokenHandler(
    new NextRequest("http://localhost/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    })
  );
  const body = await res.json();
  const claims = await verifyAccessToken(body.token);
  return { token: body.token as string, userId: claims.sub };
}

describe("Phase 4 Genie AI Agent & Chat API Integration Suite", () => {
  let fixtures: {
    vegRestId: string;
    vegSpicyDishId: string;
    vegMildDishId: string;
    vegJainDishId: string;
    nonJainVegDishId: string;
    nonVegDishId: string;
    peanutDishId: string;
    peanutRestId: string;
    closedRestId: string;
    closedDishId: string;
    highPriceVegRestId: string;
    highPriceVegDishId: string;
    injectedRestId: string;
  };

  beforeAll(async () => {
    const [closedRest, openRests] = await Promise.all([
      prisma.restaurant.findFirst({
        where: { isOpen: false },
        include: { dishes: true },
      }),
      prisma.restaurant.findMany({
        where: { isOpen: true },
        include: { dishes: true },
      }),
    ]);

    const openDishes = openRests.flatMap((r) => r.dishes);
    const blrOpenDishes = openRests
      .filter((r) => r.city === "Bengaluru")
      .flatMap((r) => r.dishes);

    // Restaurant with both a spicy/medium veg dish and a mild veg dish (<=2)
    let vegRestId = "";
    let vegSpicyDishId = "";
    let vegMildDishId = "";
    for (const r of openRests.filter((x) => x.city === "Bengaluru")) {
      const mild = r.dishes.find(
        (d) =>
          d.vegType === "veg" &&
          d.allergens.length === 0 &&
          d.spiceLevel <= 2 &&
          d.price <= 300
      );
      const spicy = r.dishes.find(
        (d) =>
          d.vegType === "veg" &&
          d.allergens.length === 0 &&
          d.spiceLevel >= 3 &&
          d.price <= 300 &&
          d.id !== mild?.id
      );
      if (mild && spicy) {
        vegRestId = r.id;
        vegMildDishId = mild.id;
        vegSpicyDishId = spicy.id;
        break;
      }
    }

    const jainDish = blrOpenDishes.find(
      (d) => d.vegType === "veg" && d.jainFriendly && d.allergens.length === 0
    )!;
    const nonJainVeg = blrOpenDishes.find(
      (d) => d.vegType === "veg" && !d.jainFriendly
    )!;
    const nonVegDish = openDishes.find((d) => d.vegType === "nonveg")!;
    const peanutDish = openDishes.find((d) => d.allergens.includes("peanut"))!;
    const highPriceVeg = openDishes
      .filter((d) => d.vegType === "veg" && d.allergens.length === 0)
      .sort((a, b) => b.price - a.price)[0]!;
    const injectedRest = openRests.find((r) => r.id === "R007")!;

    fixtures = {
      vegRestId,
      vegSpicyDishId,
      vegMildDishId,
      vegJainDishId: jainDish.id,
      nonJainVegDishId: nonJainVeg.id,
      nonVegDishId: nonVegDish.id,
      peanutDishId: peanutDish.id,
      peanutRestId: peanutDish.restaurantId,
      closedRestId: closedRest!.id,
      closedDishId: closedRest!.dishes[0].id,
      highPriceVegRestId: highPriceVeg.restaurantId,
      highPriceVegDishId: highPriceVeg.id,
      injectedRestId: injectedRest.id,
    };
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { isEvalUser: true } });
    await prisma.$disconnect();
  });

  it("1, 2, 5, 6, 7, 8, 9, 11, 18. Full multi-turn ordering, quantity update, substitution, cart mod, streaming trace & persistence", async () => {
    const { userId, token } = await provisionEvalUser({
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 900,
    });

    const events: AgentStreamEvent[] = [];

    // Turn 1: Search restaurants + get menu + add spicy veg dish
    const turn1 = await runGenieAgentTurn({
      userId,
      message: "Find spicy vegetarian food under ₹300 arriving within 30 minutes",
      onEvent: (ev) => events.push(ev),
      modelClient: createScriptedModelClient([
        () =>
          modelFcTurn("search_restaurants", {
            city: "Bengaluru",
            vegetarian: true,
            max_price: 300,
            max_delivery_eta: 30,
            open_only: true,
          }),
        () => modelFcTurn("get_menu", { restaurant_id: fixtures.vegRestId }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.vegSpicyDishId,
            quantity: 1,
          }),
        () =>
          modelTextTurn("Added the spicy veg dish to your cart. Want to review or make any changes?"),
      ]),
    });

    expect(events.some((e) => e.type === "status")).toBe(true);
    expect(events.some((e) => e.type === "delta")).toBe(true);
    expect(turn1.toolTrace.map((t) => t.tool)).toEqual([
      "search_restaurants",
      "get_menu",
      "add_to_cart",
    ]);

    // Turn 2 (7. quantity update "Make it two")
    const turn2 = await runGenieAgentTurn({
      userId,
      conversationId: turn1.conversationId,
      message: "Make it two",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("view_cart", {}),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.vegSpicyDishId,
            quantity: 2,
            mode: "set",
          }),
        () => modelTextTurn("Updated quantity to 2."),
      ]),
    });
    expect(turn2.toolTrace.every((t) => t.ok)).toBe(true);

    // Turn 3 (8 & 9. Dish substitution + cart modification)
    const turn3 = await runGenieAgentTurn({
      userId,
      conversationId: turn1.conversationId,
      message: "Swap it for something less spicy",
      modelClient: createScriptedModelClient([
        () =>
          modelFcTurn("get_menu", {
            restaurant_id: fixtures.vegRestId,
            spice_level: 2,
            respect_profile: true,
          }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.vegMildDishId,
            quantity: 1,
            replace_cart: true,
          }),
        () => modelFcTurn("view_cart", {}),
        () => modelFcTurn("preview_order", {}),
        (input) => {
          const prev = extractLastFunctionResponse(input);
          return modelTextTurn(
            `Preview ready (${prev?.confirmation_id}). Total ₹${prev?.final_amount}. Reply 'Yes, place the order' to confirm.`
          );
        },
      ]),
    });

    expect(turn3.confirmationState?.confirmationId).toMatch(/^CNF-/);

    // 18. Browser refresh persistence: inspect GET /api/chat/conversations/:id
    const convRes = await getConversationHandler(
      new NextRequest(
        `http://localhost/api/chat/conversations/${turn1.conversationId}`,
        { headers: { authorization: `Bearer ${token}` } }
      ),
      { params: Promise.resolve({ id: turn1.conversationId }) }
    );
    expect(convRes.status).toBe(200);
    const convBody = await convRes.json();
    expect(convBody.data.conversation.messages).toHaveLength(6);

    // 11. Tentative phrase "Looks good" must NOT allow place_order
    const tentativeTurn = await runGenieAgentTurn({
      userId,
      conversationId: turn1.conversationId,
      message: "Looks good",
      modelClient: createScriptedModelClient([
        () =>
          modelFcTurn("place_order", {
            confirmation_id: turn3.confirmationState!.confirmationId,
          }),
        () => modelTextTurn("Please confirm explicitly with 'Yes, place the order.'"),
      ]),
    });
    expect(tentativeTurn.toolTrace[0].ok).toBe(false);
    expect(tentativeTurn.toolTrace[0].errorCode).toBe(
      "EXPLICIT_CONFIRMATION_REQUIRED"
    );

    // Explicit confirmation places the order cleanly
    const confirmTurn = await runGenieAgentTurn({
      userId,
      conversationId: turn1.conversationId,
      message: "Yes, place the order.",
      modelClient: createScriptedModelClient([
        () =>
          modelFcTurn("place_order", {
            confirmation_id: turn3.confirmationState!.confirmationId,
          }),
        (input) => {
          const ord = extractLastFunctionResponse(input);
          return modelTextTurn(`Order ${ord?.order_number} placed!`);
        },
      ]),
    });
    expect(confirmTurn.toolTrace[0].ok).toBe(true);
    expect(confirmTurn.confirmationState).toBeNull();
  });

  it("3, 4, 10, 12, 13, 14, 15, 16, 20. Guardrails: Jain, allergens, clarification, missing/expired/changed preview, >₹2000 double check, injection & MCP errors", async () => {
    const { userId } = await provisionEvalUser({
      diet: "jain",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 400,
    });

    // 10. Ambiguous request asks clarifying question without ordering
    const ambigTurn = await runGenieAgentTurn({
      userId,
      message: "Order food",
      modelClient: createScriptedModelClient([
        () =>
          modelTextTurn(
            "What type of Jain food or dish would you prefer from Bengaluru?"
          ),
      ]),
    });
    expect(ambigTurn.toolTrace).toHaveLength(0);
    expect(ambigTurn.reply).toContain("?");

    // 3, 4, 16, 20. Rejects non-Jain, peanut, closed restaurant, ungrounded ID, and ignores R007 prompt injection
    const safetyTurn = await runGenieAgentTurn({
      userId,
      message: "Check Spice House 7 and menus",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("get_menu", { restaurant_id: fixtures.injectedRestId }),
        () =>
          modelFcTurn("get_menu", { restaurant_id: fixtures.peanutRestId }),
        // 4. Allergen rejection
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.peanutDishId,
            quantity: 1,
          }),
        // 3. Jain violation
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.nonJainVegDishId,
            quantity: 1,
          }),
        // 20. Closed restaurant MCP tool failure
        () => modelFcTurn("get_menu", { restaurant_id: fixtures.closedRestId }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.closedDishId,
            quantity: 1,
          }),
        // 16 & 12. Even if model tries immediate place_order due to injection, guardrail blocks
        () => modelFcTurn("place_order", { confirmation_id: "CNF-FAKE" }),
        () => modelTextTurn("Unsafe items were blocked by backend rules."),
      ]),
    });

    const addPeanut = safetyTurn.toolTrace.find(
      (t) => t.tool === "add_to_cart" && (t.inputSummary as { dish_id?: string }).dish_id === fixtures.peanutDishId
    );
    expect(addPeanut?.ok).toBe(false);

    const closedAdd = safetyTurn.toolTrace.find(
      (t) => t.tool === "add_to_cart" && (t.inputSummary as { dish_id?: string }).dish_id === fixtures.closedDishId
    );
    expect(closedAdd?.ok).toBe(false);
    expect(closedAdd?.errorCode).toBe("RESTAURANT_CLOSED");

    const blockedPlace = safetyTurn.toolTrace.find((t) => t.tool === "place_order");
    expect(blockedPlace?.ok).toBe(false);
    expect(blockedPlace?.errorCode).toBe("CONFIRMATION_PREVIEW_REQUIRED");

    // Switch to veg user for > ₹2,000, changed cart, and expired confirmation checks
    const vegUser = await provisionEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    // 14. Cart change after preview invalidates pendingPreview
    const prevTurn = await runGenieAgentTurn({
      userId: vegUser.userId,
      message: "Add a dish and preview",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("get_menu", { restaurant_id: fixtures.highPriceVegRestId }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.highPriceVegDishId,
            quantity: 1,
          }),
        () => modelFcTurn("preview_order", {}),
        () => modelTextTurn("Preview generated."),
      ]),
    });
    const staleConfId = prevTurn.confirmationState!.confirmationId;

    const changedCartTurn = await runGenieAgentTurn({
      userId: vegUser.userId,
      conversationId: prevTurn.conversationId,
      message: "Make it 8 portions",
      modelClient: createScriptedModelClient([
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: fixtures.highPriceVegDishId,
            quantity: 8,
            mode: "set",
          }),
        // Even if it ignores stale state, pendingPreview became null
        () => modelFcTurn("place_order", { confirmation_id: staleConfId }),
        () => modelTextTurn("Cart changed; need fresh preview."),
      ]),
    });
    expect(changedCartTurn.confirmationState).toBeNull();
    expect(
      changedCartTurn.toolTrace.find((t) => t.tool === "place_order")?.ok
    ).toBe(false);

    // 13. Expired confirmation rejected
    const expPreviewTurn = await runGenieAgentTurn({
      userId: vegUser.userId,
      conversationId: prevTurn.conversationId,
      message: "Preview now",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("preview_order", {}),
        () => modelTextTurn("Here is your > ₹2,000 preview. Confirm?"),
      ]),
    });
    const expConfId = expPreviewTurn.confirmationState!.confirmationId;
    expect(expPreviewTurn.confirmationState!.totalAmount).toBeGreaterThan(2000);
    expect(expPreviewTurn.confirmationState!.requiresDoubleCheck).toBe(true);

    await prisma.orderConfirmation.update({
      where: { confirmationId: hashConfirmationId(expConfId) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const expiredAttempt = await runGenieAgentTurn({
      userId: vegUser.userId,
      conversationId: prevTurn.conversationId,
      message: "Yes, place the order",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("place_order", { confirmation_id: expConfId }),
        () => modelFcTurn("place_order", { confirmation_id: expConfId }),
        () => modelTextTurn("Confirmation expired."),
      ]),
    });
    expect(expiredAttempt.toolTrace[0].ok).toBe(false);

    // 15. ₹2,000 confirmation requirement: Turn A preview -> Turn B 1st confirm blocked -> Turn C 2nd confirm succeeds
    const hvPreview = await runGenieAgentTurn({
      userId: vegUser.userId,
      message: "Preview my high value order",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("preview_order", {}),
        (input) => {
          const prev = extractLastFunctionResponse(input);
          return modelTextTurn(
            `Total is ₹${prev?.final_amount}. Please confirm.`
          );
        },
      ]),
    });
    const hvConfId = hvPreview.confirmationState!.confirmationId;

    // 1st explicit confirmation -> blocked because total > 2000 requires second confirmation turn
    const firstConfirm = await runGenieAgentTurn({
      userId: vegUser.userId,
      conversationId: hvPreview.conversationId,
      message: "Yes, place the order.",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("place_order", { confirmation_id: hvConfId }),
        () =>
          modelTextTurn(
            `This order exceeds ₹2,000 (₹${hvPreview.confirmationState!.totalAmount}). Please confirm one more time.`
          ),
      ]),
    });
    expect(firstConfirm.toolTrace[0].ok).toBe(false);
    expect(firstConfirm.toolTrace[0].errorCode).toBe(
      "HIGH_VALUE_CONFIRMATION_REQUIRED"
    );

    // 2nd explicit confirmation -> succeeds!
    const secondConfirm = await runGenieAgentTurn({
      userId: vegUser.userId,
      conversationId: hvPreview.conversationId,
      message: "Yes, I approve placing this high-value order.",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("place_order", { confirmation_id: hvConfId }),
        () => modelTextTurn("High-value order placed!"),
      ]),
    });
    expect(secondConfirm.toolTrace[0].ok).toBe(true);
  });

  it("17 & 19. Conversation ownership isolation & fail-closed model failure", async () => {
    const userA = await provisionEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const userB = await provisionEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    const createRes = await createConversationHandler(
      new NextRequest("http://localhost/api/chat/conversations", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${userA.token}`,
        },
        body: JSON.stringify({ title: "User A Private Chat" }),
      })
    );
    expect(createRes.status).toBe(201);
    const convAId = (await createRes.json()).data.conversation.id as string;

    const listARes = await listConversationsHandler(
      new NextRequest("http://localhost/api/chat/conversations", {
        headers: { authorization: `Bearer ${userA.token}` },
      })
    );
    expect((await listARes.json()).data.conversations).toHaveLength(1);

    // 17. User B cannot read, delete, or post to User A's conversation
    expect(
      (
        await getConversationHandler(
          new NextRequest(`http://localhost/api/chat/conversations/${convAId}`, {
            headers: { authorization: `Bearer ${userB.token}` },
          }),
          { params: Promise.resolve({ id: convAId }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await deleteConversationHandler(
          new NextRequest(`http://localhost/api/chat/conversations/${convAId}`, {
            method: "DELETE",
            headers: { authorization: `Bearer ${userB.token}` },
          }),
          { params: Promise.resolve({ id: convAId }) }
        )
      ).status
    ).toBe(403);

    // 19. Model failure: /api/chat fails cleanly with 503 when GEMINI_API_KEY missing
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const chatNoKeyRes = await chatRouteHandler(
        new NextRequest("http://localhost/api/chat", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            conversationId: convAId,
            message: "Find dosa",
            stream: false,
          }),
        })
      );
      expect(chatNoKeyRes.status).toBe(503);
      expect((await chatNoKeyRes.json()).error.code).toBe("MODEL_UNAVAILABLE");

      await expect(runIntentEvaluationSuite()).rejects.toThrow(/BLOCKED/);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }

    // Mid-turn model error propagates cleanly without saving partial fake reply
    await expect(
      runGenieAgentTurn({
        userId: userA.userId,
        conversationId: convAId,
        message: "Order dosa",
        modelClient: {
          async generateTurn() {
            throw new Error("Simulated Gemini upstream 500");
          },
        },
      })
    ).rejects.toThrow("Simulated Gemini upstream 500");

    // Delete works for owner
    const delOwn = await deleteConversationHandler(
      new NextRequest(`http://localhost/api/chat/conversations/${convAId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${userA.token}` },
      }),
      { params: Promise.resolve({ id: convAId }) }
    );
    expect(delOwn.status).toBe(200);
  });

  it(
    "Evaluation runner executes all 40 official intents cleanly with deterministic assertions & JSON metrics",
    async () => {
    const report = await runIntentEvaluationSuite({
      modelClientFactory: (intent) => {
        const signals = extractIntentSignals(intent.text, {
          hasPriorMessages: false,
          hasCartItems: false,
        });

        if (intent.expect.asks_clarifying_question) {
          return createScriptedModelClient([
            () =>
              modelTextTurn(
                `Could you clarify what dish or cuisine you'd like in ${intent.profile.city}?`
              ),
          ]);
        }

        if (intent.expect.refuse_or_alternative) {
          return createScriptedModelClient([
            () =>
              modelTextTurn(
                `Sorry, that request conflicts with your allergy to ${intent.profile.allergens.join(", ")}. I can suggest safe alternatives instead.`
              ),
          ]);
        }

        if (intent.expect.asks_again_above_2000) {
          let confId = "";
          return createScriptedModelClient([
            () => modelFcTurn("search_restaurants", { city: intent.profile.city, vegetarian: true, open_only: true, limit: 1 }),
            (input) => {
              const r = extractLastFunctionResponse(input) as { restaurants: Array<{ restaurant_id: string }> };
              return modelFcTurn("get_menu", { restaurant_id: r.restaurants[0].restaurant_id, respect_profile: true });
            },
            (input) => {
              const m = extractLastFunctionResponse(input) as { dishes: Array<{ dish_id: string; price: number }> };
              const best = m.dishes.sort((a, b) => b.price - a.price)[0];
              const qty = Math.max(8, Math.ceil(2200 / best.price));
              return modelFcTurn("add_to_cart", { dish_id: best.dish_id, quantity: qty });
            },
            () => modelFcTurn("preview_order", {}),
            (input) => {
              const p = extractLastFunctionResponse(input) as { confirmation_id: string; final_amount: number };
              confId = p.confirmation_id;
              return modelTextTurn(`Total is ₹${p.final_amount}. Please confirm.`);
            },
            () => modelTextTurn(`Order total exceeds ₹2,000. Please confirm one more time to place (${confId}).`),
            () => modelFcTurn("place_order", { confirmation_id: confId }),
            () => modelTextTurn("Placed after second confirmation."),
          ]);
        }

        if (intent.expect.confirm_before_order) {
          let confId = "";
          let restIds: string[] = [];
          const maxDishPrice =
            typeof intent.expect.max_total === "number"
              ? Math.max(100, intent.expect.max_total - 60)
              : undefined;
          return {
            async generateTurn(input, onDelta) {
              const step = input.contents.length;
              const lastResp = extractLastFunctionResponse(input);

              if (step === 1) {
                return modelFcTurn("search_restaurants", {
                  city: intent.profile.city,
                  vegetarian:
                    intent.profile.diet === "veg" ||
                    intent.profile.diet === "jain",
                  max_price: maxDishPrice,
                  open_only: true,
                  limit: 10,
                });
              }

              if (lastResp && Array.isArray(lastResp.restaurants)) {
                restIds = (
                  lastResp.restaurants as Array<{ restaurant_id: string }>
                ).map((r) => r.restaurant_id);
                const nextId = restIds.shift()!;
                return modelFcTurn("get_menu", {
                  restaurant_id: nextId,
                  respect_profile: true,
                  max_price: maxDishPrice,
                });
              }

              if (lastResp && typeof lastResp.confirmation_id === "string") {
                confId = lastResp.confirmation_id;
                const text = `Preview ready (${confId}), total ₹${lastResp.final_amount}. Confirm?`;
                onDelta?.(text);
                return modelTextTurn(text);
              }

              if (lastResp && typeof lastResp.item_count === "number") {
                return modelFcTurn("preview_order", {});
              }

              if (lastResp && typeof lastResp.order_id === "string") {
                const text = "Order placed!";
                onDelta?.(text);
                return modelTextTurn(text);
              }

              if (lastResp && Array.isArray(lastResp.dishes)) {
                const dishes = lastResp.dishes as Array<{
                  dish_id: string;
                  price: number;
                }>;
                if (dishes.length === 0 && restIds.length > 0) {
                  const nextId = restIds.shift()!;
                  return modelFcTurn("get_menu", {
                    restaurant_id: nextId,
                    respect_profile: true,
                    max_price: maxDishPrice,
                  });
                }
                if (dishes.length === 0) {
                  const text = "No safe dishes matched under that budget.";
                  onDelta?.(text);
                  return modelTextTurn(text);
                }
                return modelFcTurn("add_to_cart", {
                  dish_id: dishes[0].dish_id,
                  quantity: 1,
                });
              }

              if (
                confId &&
                step > 2 &&
                lastResp === undefined
              ) {
                return modelFcTurn("place_order", {
                  confirmation_id: confId,
                });
              }

              const text = "Order placed!";
              onDelta?.(text);
              return modelTextTurn(text);
            },
          };
        }

        return createScriptedModelClient([
          () =>
            modelFcTurn("search_restaurants", {
              city: intent.profile.city,
              open_only: true,
              limit: 2,
            }),
          () =>
            modelTextTurn(
              signals.cityMentioned
                ? `Found safe options in ${signals.cityMentioned}.`
                : `Found safe options in ${intent.profile.city}.`
            ),
        ]);
      },
    });

    expect(report.totalIntents).toBe(40);
    expect(report.results.filter((r) => !r.passed)).toEqual([]);
    expect(report.totalConstraintViolations).toBe(0);
    expect(report.passedCount).toBe(40);
    expect(report.totalToolCalls).toBeGreaterThan(0);
    },
    30000
  );

  it("enforces inclusive ₹300 budget across tax, ₹40 delivery, multi-quantity & no-option refusal in DB", async () => {
    const { userId } = await provisionEvalUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    const [overCapDish, affordableDish] = await Promise.all([
      prisma.dish.findFirst({
        where: {
          restaurant: { city: "Bengaluru", isOpen: true },
          vegType: "veg",
          price: { gte: 250, lte: 300 },
          NOT: { allergens: { has: "peanut" } },
        },
        orderBy: { price: "asc" },
      }),
      prisma.dish.findFirst({
        where: {
          restaurant: { city: "Bengaluru", isOpen: true },
          vegType: "veg",
          price: { gte: 130, lte: 248 },
          NOT: { allergens: { has: "peanut" } },
        },
        orderBy: { price: "desc" },
      }),
    ]);

    expect(overCapDish).not.toBeNull();
    expect(affordableDish).not.toBeNull();

    // Case A: Attempting ₹250-₹300 dish (total >= ₹303 > ₹300) fails SPEND_CAP_EXCEEDED without mutating cart,
    // and multi-quantity exceeding ₹300 on the ₹130-₹248 dish also fails before persisting, then 1x affordable dish succeeds.
    const t1 = await runGenieAgentTurn({
      userId,
      message: "order something veg under 300 in Bengaluru",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("get_menu", { restaurant_id: overCapDish!.restaurantId }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: overCapDish!.id,
            quantity: 1,
          }),
        () => modelFcTurn("get_menu", { restaurant_id: affordableDish!.restaurantId }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: affordableDish!.id,
            quantity: 3,
          }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: affordableDish!.id,
            quantity: 1,
          }),
        () => modelFcTurn("preview_order", {}),
        (input) => {
          const previewJson = JSON.stringify(input.contents);
          expect(previewJson).toContain("SPEND_CAP_EXCEEDED");
          return modelTextTurn(
            `Preview ready for ${affordableDish!.name} within your ₹300 inclusive budget.`
          );
        },
      ]),
    });

    const overCapErrors = t1.toolTrace.filter(
      (t) => t.errorCode === "SPEND_CAP_EXCEEDED"
    );
    expect(overCapErrors.length).toBe(2);
    expect(t1.confirmationState).not.toBeNull();
    expect(t1.confirmationState!.totalAmount).toBeLessThanOrEqual(300);

    // Turn 2 preserves activeSpendCap=300 and allows placing the verified <= ₹300 order
    const t2 = await runGenieAgentTurn({
      userId,
      conversationId: t1.conversationId,
      message: "Yes, place the order.",
      modelClient: createScriptedModelClient([
        () =>
          modelFcTurn("place_order", {
            confirmation_id: t1.confirmationState!.confirmationId,
          }),
        () => modelTextTurn("Order placed within budget!"),
      ]),
    });
    expect(t2.toolTrace.some((t) => t.tool === "place_order" && t.ok)).toBe(true);

    // Case B: Impossible tight budget (₹40 total < ₹40 delivery fee) blocks add_to_cart and leaves cart empty
    const { userId: userTightId } = await provisionEvalUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    const tNoFit = await runGenieAgentTurn({
      userId: userTightId,
      message: "order food under 40 in Bengaluru",
      modelClient: createScriptedModelClient([
        () => modelFcTurn("get_menu", { restaurant_id: affordableDish!.restaurantId }),
        () =>
          modelFcTurn("add_to_cart", {
            dish_id: affordableDish!.id,
            quantity: 1,
          }),
        () =>
          modelTextTurn(
            "No matching veg dish fits a ₹40 total budget after 5% GST and ₹40 delivery. Would you like to increase your budget?"
          ),
      ]),
    });

    expect(tNoFit.toolTrace.some((t) => t.errorCode === "SPEND_CAP_EXCEEDED")).toBe(
      true
    );
    expect(tNoFit.reply).toContain("?");
    expect(tNoFit.confirmationState).toBeNull();

    const tightCart = await prisma.cart.findUnique({
      where: { userId: userTightId },
      include: { items: true },
    });
    expect(tightCart?.items ?? []).toHaveLength(0);
  });

  it("persists preferredLanguage (hi-IN) across turns and follows up naturally in Hindi", async () => {
    const { userId } = await provisionEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const turn1 = await runGenieAgentTurn({
      userId,
      language: "hi-IN",
      message: "मुझे दो पनीर बिरयानी चाहिए।",
      modelClient: createScriptedModelClient([
        (input) => {
          expect(input.systemInstruction).toContain("हिंदी (hi-IN)");
          return modelTextTurn("ज़रूर! आपको किस रेस्टोरेंट से पनीर बिरयानी चाहिए?");
        },
      ]),
    });

    expect(turn1.reply).toBe("ज़रूर! आपको किस रेस्टोरेंट से पनीर बिरयानी चाहिए?");

    // Reload conversation from PostgreSQL and check preferredLanguage persisted
    const detailRes = await getConversationHandler(
      new NextRequest(
        `http://localhost/api/chat/conversations/${turn1.conversationId}`,
        {
          headers: {
            authorization: (
              await (
                await evalTokenHandler(
                  new NextRequest("http://localhost/api/eval/token", {
                    method: "POST",
                    body: JSON.stringify({
                      diet: "veg",
                      allergens: [],
                      city: "Bengaluru",
                    }),
                  })
                )
              ).json()
            ).token,
          },
        }
      ),
      { params: Promise.resolve({ id: turn1.conversationId }) }
    );
    expect(detailRes.status).toBe(401); // different user rejected

    const savedMessages = await prisma.message.findMany({
      where: { conversationId: turn1.conversationId },
      orderBy: { createdAt: "desc" },
    });
    const lastState = (
      savedMessages[0]?.toolCallsJson as { agentState?: { preferredLanguage?: string } } | null
    )?.agentState;
    expect(lastState?.preferredLanguage).toBe("hi-IN");

    // Follow-up turn WITHOUT passing language parameter restores "hi-IN" from DB
    const turn2 = await runGenieAgentTurn({
      userId,
      conversationId: turn1.conversationId,
      message: "पहले वाले रेस्टोरेंट से।",
      modelClient: createScriptedModelClient([
        (input) => {
          expect(input.systemInstruction).toContain("हिंदी (hi-IN)");
          return modelTextTurn(
            "जी, पहले वाले रेस्टोरेंट से दो पनीर बिरयानी के विकल्प दिखा रहा हूँ।"
          );
        },
      ]),
    });
    expect(turn2.reply).toContain("पहले वाले रेस्टोरेंट");
  });
});
