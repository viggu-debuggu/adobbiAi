// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TwiggyGenieApp } from "@/components/TwiggyGenieApp";
import { DishNutritionDetails } from "@/components/NutritionDashboard";
import { NutritionModal } from "@/components/NutritionModal";
import { OrderTrackerModal } from "@/components/OrderTrackerModal";
import { SplitBillModal } from "@/components/SplitBillModal";
import { TasteProfileModal } from "@/components/TasteProfileModal";
import { DishThumbnail } from "@/components/DishThumbnail";
import { ToolActivityTimeline } from "@/components/ToolActivityTimeline";

const mockUser = {
  id: "u1",
  email: "asha@example.com",
  isEvalUser: false,
  fullName: "Asha Rao",
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
  budgetLimit: 500,
  deliveryAddress: "12 MG Road, Bengaluru",
};

const emptyCart = {
  cartId: "cart1",
  restaurant: null,
  items: [],
  subtotal: 0,
  taxes: 0,
  deliveryFee: 0,
  total: 0,
  itemCount: 0,
  etaMinutes: null,
};

const populatedCart = {
  cartId: "cart1",
  restaurant: {
    id: "R001",
    name: "Chaat Hub 1",
    city: "Bengaluru",
    cuisine: "South Indian",
    isOpen: true,
    openHours: "10:00-23:00",
  },
  items: [
    {
      id: "ci1",
      dishId: "D0001",
      name: "Masala Dosa",
      vegType: "veg" as const,
      jainFriendly: true,
      allergens: [],
      unitPrice: 180,
      quantity: 2,
      lineTotal: 360,
      prepMinutes: 15,
    },
  ],
  subtotal: 360,
  taxes: 18,
  deliveryFee: 40,
  total: 418,
  itemCount: 2,
  etaMinutes: 24,
};

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function sseRes(frames: Array<{ event: string; data: unknown }>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const f of frames) {
        controller.enqueue(
          encoder.encode(`event: ${f.event}\ndata: ${JSON.stringify(f.data)}\n\n`)
        );
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("Phase 5 Genie AI Web Application UI Suite", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("supports login, conversation creation, switching, SSE streaming, tool timeline & logout", async () => {
    let authed = false;
    let convs = [
      {
        id: "conv_1",
        title: "Lunch Search",
        messageCount: 2,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url === "/api/auth/me") {
        return authed
          ? jsonRes({ ok: true, data: { user: mockUser } })
          : jsonRes(
              { ok: false, error: { code: "UNAUTHORIZED", message: "No session" } },
              401
            );
      }
      if (url === "/api/auth/login" && method === "POST") {
        authed = true;
        return jsonRes({ ok: true, data: { user: mockUser, token: "cookie" } });
      }
      if (url === "/api/auth/logout" && method === "POST") {
        authed = false;
        return jsonRes({ ok: true, data: { loggedOut: true } });
      }
      if (url === "/api/chat/conversations" && method === "GET") {
        return jsonRes({ ok: true, data: { conversations: convs } });
      }
      if (url === "/api/chat/conversations" && method === "POST") {
        const created = {
          id: "conv_new",
          title: "New Order Chat",
          messageCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        convs = [created, ...convs];
        return jsonRes({ ok: true, data: { conversation: created } }, 201);
      }
      if (url === "/api/chat/conversations/conv_1" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            conversation: {
              id: "conv_1",
              title: "Lunch Search",
              messages: [
                {
                  id: "m1",
                  role: "user",
                  content: "Find veg dosa",
                  createdAt: new Date().toISOString(),
                },
                {
                  id: "m2",
                  role: "assistant",
                  content: "Chaat Hub 1 has Masala Dosa for ₹180.",
                  toolCallsJson: {
                    toolTrace: [
                      {
                        tool: "search_restaurants",
                        statusLabel: "Searching restaurants...",
                        inputSummary: {},
                        ok: true,
                        resultSummary: { count: 3 },
                        durationMs: 25,
                      },
                    ],
                    agentState: { pendingPreview: null },
                  },
                  createdAt: new Date().toISOString(),
                },
              ],
            },
          },
        });
      }
      if (url === "/api/cart" && method === "GET") {
        return jsonRes({ ok: true, data: { cart: emptyCart } });
      }
      if (url === "/api/orders" && method === "GET") {
        return jsonRes({ ok: true, data: { orders: [] } });
      }
      if (url === "/api/chat" && method === "POST") {
        return sseRes([
          {
            event: "status",
            data: { type: "status", message: "Searching restaurants..." },
          },
          {
            event: "tool_call",
            data: {
              type: "tool_call",
              tool: "search_restaurants",
              input: { city: "Bengaluru" },
            },
          },
          {
            event: "tool_result",
            data: {
              type: "tool_result",
              tool: "search_restaurants",
              ok: true,
              result: { count: 4 },
            },
          },
          {
            event: "delta",
            data: { type: "delta", text: "Found 4 safe Bengaluru restaurants." },
          },
          {
            event: "done",
            data: {
              type: "done",
              conversationId: "conv_new",
              reply: "Found 4 safe Bengaluru restaurants.",
              toolTrace: [
                {
                  tool: "search_restaurants",
                  statusLabel: "Searching restaurants...",
                  inputSummary: { city: "Bengaluru" },
                  ok: true,
                  resultSummary: { count: 4 },
                  durationMs: 32,
                },
              ],
              confirmationState: null,
              usage: {
                model: "gemini-2.5-flash",
                promptTokens: 20,
                completionTokens: 10,
                totalTokens: 30,
                estimatedCostUsd: 0,
              },
              latencyMs: 40,
            },
          },
        ]);
      }
      return jsonRes({ ok: false, error: { code: "NOT_FOUND", message: url } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<TwiggyGenieApp />);

    // 1. Login screen renders and signs in
    const emailInput = await screen.findByLabelText("Email");
    fireEvent.change(emailInput, { target: { value: "asha@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(screen.getByText(/Hi Asha Rao/i)).toBeTruthy();
    });

    // 3. Switch to existing conversation "Lunch Search"
    fireEvent.click(screen.getByText("Lunch Search"));
    await waitFor(() => {
      expect(
        screen.getByText("Chaat Hub 1 has Masala Dosa for ₹180.")
      ).toBeTruthy();
      expect(screen.getByText("Searching restaurants")).toBeTruthy();
    });

    // 2. Create new chat and stream message + tool activity
    fireEvent.click(screen.getByRole("button", { name: /New chat/i }));
    await waitFor(() => {
      expect(screen.getByText(/Hi Asha Rao/i)).toBeTruthy();
    });

    const composer = screen.getByLabelText("Message Genie");
    fireEvent.change(composer, { target: { value: "Find spicy veg food" } });
    fireEvent.click(screen.getByRole("button", { name: "भेजें" }));

    await waitFor(() => {
      expect(
        screen.getByText("Found 4 safe Bengaluru restaurants.")
      ).toBeTruthy();
      expect(screen.getByText(/4 restaurants found/i)).toBeTruthy();
    });

    // Mobile drawer toggles
    fireEvent.click(screen.getByLabelText("Open conversations menu"));
    expect(
      screen.getByRole("dialog", { name: "Conversation navigation drawer" })
    ).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close navigation menu"));

    fireEvent.click(screen.getByLabelText("Open cart drawer"));
    expect(
      screen.getByRole("dialog", { name: "Shopping cart drawer" })
    ).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close cart drawer"));

    // 1. Logout returns to auth screen
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => {
      expect(screen.getByLabelText("Email")).toBeTruthy();
    });
  });

  it("handles cart updates, preview confirmation UX (>₹2,000 notice), refresh persistence & API errors", async () => {
    window.history.replaceState({}, "", "/?c=conv_persisted");

    let currentCart = { ...populatedCart };
    let chatCallCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url === "/api/auth/me") {
        return jsonRes({ ok: true, data: { user: mockUser } });
      }
      if (url === "/api/chat/conversations") {
        return jsonRes({
          ok: true,
          data: {
            conversations: [
              {
                id: "conv_persisted",
                title: "Biryani Party",
                messageCount: 2,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          },
        });
      }
      if (url === "/api/chat/conversations/conv_persisted") {
        return jsonRes({
          ok: true,
          data: {
            conversation: {
              id: "conv_persisted",
              title: "Biryani Party",
              messages: [
                {
                  id: "pm1",
                  role: "user",
                  content: "Order 10 paneer biryanis",
                  createdAt: new Date().toISOString(),
                },
                {
                  id: "pm2",
                  role: "assistant",
                  content: "Total is ₹2,500. Please confirm explicitly.",
                  toolCallsJson: {
                    toolTrace: [],
                    agentState: {
                      pendingPreview: {
                        confirmationId: "CNF-HV123",
                        totalAmount: 2500,
                        requiresDoubleCheck: true,
                        highValuePrompted: true,
                        highValueConfirmed: false,
                        confirmationTurnCount: 0,
                        createdAtTurnIndex: 1,
                        expiresAt: new Date(Date.now() + 300000).toISOString(),
                      },
                    },
                  },
                  createdAt: new Date().toISOString(),
                },
              ],
            },
          },
        });
      }
      if (url === "/api/cart" && method === "GET") {
        return jsonRes({ ok: true, data: { cart: currentCart } });
      }
      if (url === "/api/cart/items/ci1" && method === "PUT") {
        currentCart = {
          ...currentCart,
          items: [{ ...currentCart.items[0], quantity: 3, lineTotal: 540 }],
          subtotal: 540,
          taxes: 27,
          deliveryFee: 0,
          total: 567,
          itemCount: 3,
        };
        return jsonRes({ ok: true, data: { cart: currentCart } });
      }
      if (url === "/api/orders/preview" && method === "POST") {
        return jsonRes({
          ok: true,
          data: {
            preview: {
              confirmationId: "CNF-PREVIEW",
              expiresAt: new Date(Date.now() + 300000).toISOString(),
              restaurant: { id: "R001", name: "Chaat Hub 1", city: "Bengaluru" },
              items: [
                {
                  dishId: "D0001",
                  name: "Masala Dosa",
                  unitPrice: 180,
                  quantity: 3,
                  lineTotal: 540,
                },
              ],
              subtotal: 540,
              taxes: 27,
              deliveryFee: 0,
              total: 567,
              etaMinutes: 24,
              deliveryAddress: "12 MG Road, Bengaluru",
              requiresDoubleCheck: false,
              withinBudget: false,
              budgetWarning: "Order total ₹567 exceeds configured budget ₹500.",
            },
          },
        });
      }
      if (url === "/api/orders" && method === "GET") {
        return jsonRes({ ok: true, data: { orders: [] } });
      }
      if (url === "/api/chat" && method === "POST") {
        chatCallCount++;
        return jsonRes(
          {
            ok: false,
            error: {
              code: "MODEL_UNAVAILABLE",
              message: "GEMINI_API_KEY is not configured.",
            },
          },
          503
        );
      }
      return jsonRes({ ok: false, error: { code: "NOT_FOUND", message: url } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<TwiggyGenieApp />);

    // Refresh persistence restored conversation messages + high-value confirmation notice
    await waitFor(() => {
      expect(
        screen.getByText("Total is ₹2,500. Please confirm explicitly.")
      ).toBeTruthy();
      expect(screen.getAllByText(/Orders above ₹2,000 require/i).length).toBeGreaterThan(
        0
      );
    });

    // Cart updates increment item and reflect backend totals
    fireEvent.click(screen.getByLabelText("Increase quantity of Masala Dosa"));
    await waitFor(() => {
      expect(screen.getByText("₹567")).toBeTruthy();
    });

    // Preview order button shows backend preview without auto-placing
    fireEvent.click(screen.getByRole("button", { name: "Preview order" }));
    await waitFor(() => {
      expect(screen.getByLabelText("Order preview summary")).toBeTruthy();
      expect(
        screen.getByText("Order total ₹567 exceeds configured budget ₹500.")
      ).toBeTruthy();
    });

    // API error handling + Retry button when /api/chat returns 503
    fireEvent.change(screen.getByLabelText("Message Genie"), {
      target: { value: "Confirm order" },
    });
    fireEvent.click(screen.getByRole("button", { name: "भेजें" }));

    await waitFor(() => {
      expect(screen.getByText("GEMINI_API_KEY is not configured.")).toBeTruthy();
    });
    expect(chatCallCount).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(chatCallCount).toBe(2);
    });
  });

  it("renders dish thumbnails, formatted markdown, live order status tracker with map/simulator, and cancels eligible orders", async () => {
    let orderState = {
      id: "ord_1",
      orderNumber: "TWG-ABC123456789",
      status: "PLACED",
      restaurant: {
        id: "R034",
        name: "Chaat Darbar 34",
        city: "Hyderabad",
        cuisine: "South Indian",
        lat: 17.412,
        lng: 78.445,
      },
      deliveryCoordinates: {
        lat: 17.385,
        lng: 78.4867,
        distanceKm: 5.34,
        usedFallback: true,
      },
      items: [
        {
          id: "oi_1",
          dishId: "D0826",
          name: "Mysore Masala Dosa",
          unitPrice: 184,
          quantity: 1,
          lineTotal: 184,
          nutritionSnapshot: {
            available: true,
            isVerified: true,
            isEstimated: false,
            verificationStatus: "VERIFIED",
            label: "Verified (FSSAI Lab)",
            calories: 340,
            proteinG: 9,
            carbsG: 52,
            fatG: 11,
            saturatedFatG: 3,
            fiberG: 4,
            sugarG: 2,
            sodiumMg: 460,
            servingSize: "1 dosa",
            measurementUnit: "per serving",
            ingredients: ["rice", "lentils"],
            source: "FSSAI Lab",
          },
        },
      ],
      nutritionSummary: {
        completeness: "COMPLETE",
        isComplete: true,
        hasEstimatedValues: false,
        statusLabel: "Complete verified nutrition totals",
        coveredDishCount: 1,
        totalDishCount: 1,
        coveredItemCount: 1,
        totalItemCount: 1,
        missingDishes: [],
        totals: {
          calories: 340,
          proteinG: 9,
          carbsG: 52,
          fatG: 11,
          saturatedFatG: 3,
          fiberG: 4,
          sugarG: 2,
          sodiumMg: 460,
        },
        disclaimer: "Calculated per serving x quantity.",
      },
      subtotal: 184,
      taxes: 9,
      deliveryFee: 40,
      total: 233,
      etaMinutes: 28,
      deliveryAddress: "RAMALYAM STREET",
      cancelledAt: null as string | null,
      createdAt: new Date().toISOString(),
      statusHistory: [
        {
          id: "h1",
          status: "PLACED",
          note: "Order placed after confirmation verification",
          changedBy: "user",
          createdAt: new Date().toISOString(),
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url === "/api/auth/me" && method === "GET") {
        return jsonRes({ ok: true, data: { user: mockUser } });
      }
      if (url === "/api/chat/conversations" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            conversations: [
              {
                id: "conv_md",
                title: "Order Check",
                messageCount: 1,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          },
        });
      }
      if (url === "/api/chat/conversations/conv_md" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            conversation: {
              id: "conv_md",
              title: "Order Check",
              messages: [
                {
                  id: "m1",
                  role: "assistant",
                  content:
                    "## Summary\n**Restaurant:** Chaat Darbar 34\n- Mysore Masala Dosa — ₹184\n[Menu Info](https://example.com/menu) and [Bad Link](javascript:alert(1))",
                  createdAt: new Date().toISOString(),
                },
              ],
            },
          },
        });
      }
      if (url === "/api/cart" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            cart: {
              ...populatedCart,
              nutritionSummary: orderState.nutritionSummary,
            },
          },
        });
      }
      if (url === "/api/orders" && method === "GET") {
        return jsonRes({ ok: true, data: { orders: [orderState] } });
      }
      if (url === "/api/orders/ord_1" && method === "GET") {
        return jsonRes({ ok: true, data: { order: orderState } });
      }
      if (url === "/api/orders/ord_1/simulate" && method === "POST") {
        orderState = {
          ...orderState,
          status: "ACCEPTED",
          statusHistory: [
            ...orderState.statusHistory,
            {
              id: "h2",
              status: "ACCEPTED",
              note: "Deterministic simulation transition to ACCEPTED",
              changedBy: "simulator",
              createdAt: new Date().toISOString(),
            },
          ],
        };
        return jsonRes({ ok: true, data: { order: orderState } });
      }
      if (url === "/api/orders/ord_1/cancel" && method === "POST") {
        orderState = {
          ...orderState,
          status: "CANCELLED",
          cancelledAt: new Date().toISOString(),
          statusHistory: [
            ...orderState.statusHistory,
            {
              id: "h3",
              status: "CANCELLED",
              note: "Cancelled by customer",
              changedBy: "user",
              createdAt: new Date().toISOString(),
            },
          ],
        };
        return jsonRes({ ok: true, data: { order: orderState } });
      }
      return jsonRes({ ok: false, error: { code: "NOT_FOUND", message: url } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState({}, "", "/?c=conv_md");

    render(<TwiggyGenieApp />);

    // 1. Cart thumbnail + Cart Nutrition Summary + separated Current Checkout Status & Placed Orders + safe markdown links
    await waitFor(() => {
      const imgs = screen.getAllByRole("img", { name: "Masala Dosa" });
      expect(imgs.length).toBeGreaterThanOrEqual(1);
      expect(imgs[0].getAttribute("src")).toBe("/images/dishes/masala-dosa.jpg");
      expect(screen.getByLabelText("Cart Nutrition Summary")).toBeTruthy();
      expect(screen.getByText("340 kcal")).toBeTruthy();
      expect(screen.getByText("Current Checkout Status")).toBeTruthy();
      expect(screen.getByLabelText("Placed orders history")).toBeTruthy();
      expect(screen.getByText("TWG-ABC123456789")).toBeTruthy();
      expect(screen.getByText("Summary")).toBeTruthy();
      expect(screen.getByText("Restaurant:")).toBeTruthy();
      const safeLink = screen.getByRole("link", { name: "Menu Info" });
      expect(safeLink.getAttribute("href")).toBe("https://example.com/menu");
      expect(screen.queryByRole("link", { name: "Bad Link" })).toBeNull();
    });

    // 2. Track & Map opens OrderTrackerModal with frozen Nutrition Snapshot, honest coordinates, Google Maps link, and simulator
    fireEvent.click(screen.getByRole("button", { name: "Track & Map" }));
    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "Order tracker for TWG-ABC123456789" })
      ).toBeTruthy();
      expect(
        screen.getByLabelText("Order Nutrition Snapshot (Frozen at Checkout)")
      ).toBeTruthy();
      expect(screen.getByText(/~5.34 km distance/i)).toBeTruthy();
      expect(screen.getByText("17.4120, 78.4450")).toBeTruthy();
      const gmapLink = screen.getByRole("link", { name: /Open in Google Maps/i });
      expect(gmapLink.getAttribute("href")).toContain(
        "https://www.google.com/maps/dir/?api=1&origin=17.412,78.445"
      );
      expect(gmapLink.getAttribute("href")).toContain("RAMALYAM%20STREET");
    });

    // Toggle OpenStreetMap iframe view
    fireEvent.click(screen.getByRole("button", { name: "OpenStreetMap View" }));
    expect(
      screen.getByTitle("Restaurant map for TWG-ABC123456789").getAttribute("src")
    ).toContain("openstreetmap.org/export/embed.html");

    // Advance simulator PLACED -> ACCEPTED
    fireEvent.click(
      screen.getByRole("button", { name: "Advance Status (Simulator)" })
    );
    await waitFor(() => {
      expect(
        screen.getByText(/Deterministic simulation transition to ACCEPTED/i)
      ).toBeTruthy();
    });

    // Cancel order via confirmation dialog ("cannot be reversed") & show status notice in chat
    const modalCancelButtons = screen.getAllByRole("button", { name: "Cancel Order" });
    fireEvent.click(modalCancelButtons[modalCancelButtons.length - 1]);
    await waitFor(() => {
      expect(
        screen.getByRole("alertdialog", { name: "Confirm order cancellation" })
      ).toBeTruthy();
      expect(screen.getByText(/cannot be reversed/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Confirm Cancellation" }));
    await waitFor(() => {
      expect(screen.getByText(/Order cancelled/i)).toBeTruthy();
      expect(
        screen.getByText(/Order TWG-ABC123456789 has been cancelled\./i)
      ).toBeTruthy();
    });
  });

  it("renders Quick Reorder, Split Bill, Nutrition, Taste Profile, and Compare Dishes panels interactively", async () => {
    const sampleComparison = {
      comparedCount: 2,
      budgetCapApplied: 300,
      recommendedDishId: "D0001",
      summary: "Masala Dosa is cheaper and matches your veg profile.",
      missingQueries: [],
      dishes: [
        {
          dishId: "D0001",
          name: "Masala Dosa",
          restaurantId: "R001",
          restaurantName: "Chaat Hub 1",
          restaurantCity: "Bengaluru",
          restaurantIsOpen: true,
          cuisine: "South Indian",
          price: 180,
          estimatedOrderTotal: 229,
          prepMinutes: 15,
          spiceLevel: 3,
          rating: 4.5,
          vegType: "veg",
          jainFriendly: true,
          allergens: [],
          allergensVerified: true,
          dietCompatible: true,
          allergenSafe: true,
          withinBudget: true,
          eligibleForCart: true,
          safetyReasons: [],
          nutrition: {
            available: false,
            isVerified: false,
            label: "Nutrition information not available",
            calories: null,
            proteinG: null,
            carbsG: null,
            fatG: null,
            fiberG: null,
            sugarG: null,
            sodiumMg: null,
            servingSize: null,
            ingredients: [],
            source: null,
          },
        },
        {
          dishId: "D0002",
          name: "Rava Upma",
          restaurantId: "R001",
          restaurantName: "Chaat Hub 1",
          restaurantCity: "Bengaluru",
          restaurantIsOpen: true,
          cuisine: "South Indian",
          price: 160,
          estimatedOrderTotal: 208,
          prepMinutes: 12,
          spiceLevel: 2,
          rating: 4.2,
          vegType: "veg",
          jainFriendly: true,
          allergens: [],
          allergensVerified: true,
          dietCompatible: true,
          allergenSafe: true,
          withinBudget: true,
          eligibleForCart: true,
          safetyReasons: [],
          nutrition: {
            available: false,
            isVerified: false,
            label: "Nutrition information not available",
            calories: null,
            proteinG: null,
            carbsG: null,
            fatG: null,
            fiberG: null,
            sugarG: null,
            sodiumMg: null,
            servingSize: null,
            ingredients: [],
            source: null,
          },
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url === "/api/auth/me") return jsonRes({ ok: true, data: { user: mockUser } });
      if (url === "/api/chat/conversations") return jsonRes({ ok: true, data: { conversations: [] } });
      if (url === "/api/cart") return jsonRes({ ok: true, data: { cart: emptyCart } });
      if (url === "/api/orders") return jsonRes({ ok: true, data: { orders: [] } });
      if (url === "/api/reorder" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            reorder: {
              hasOrderHistory: true,
              analyzedOrderCount: 2,
              recurringPatternSummary: "Every Friday",
              suggestedPrompt: "You ordered Masala Dosa last Friday.",
              frequentDishes: [
                {
                  dishId: "D0001",
                  dishName: "Masala Dosa",
                  restaurantId: "R001",
                  restaurantName: "Chaat Hub 1",
                  restaurantCity: "Bengaluru",
                  cuisine: "South Indian",
                  restaurantIsOpen: true,
                  vegType: "veg",
                  jainFriendly: true,
                  spiceLevel: 3,
                  lastOrderedAt: new Date().toISOString(),
                  lastOrderId: "o1",
                  lastOrderNumber: "TWG-1",
                  lastPricePaid: 180,
                  currentPrice: 180,
                  priceChanged: false,
                  orderCount: 2,
                  totalQuantityOrdered: 2,
                  patternLabel: "2x ordered",
                  availableToOrder: true,
                  unavailableReason: null,
                  budgetWarning: null,
                  alternatives: [],
                },
              ],
              frequentRestaurants: [],
            },
          },
        });
      }
      if (url === "/api/reorder" && method === "POST") {
        return jsonRes({
          ok: true,
          data: {
            result: {
              status: "ADDED_TO_CART",
              cart: populatedCart,
              rejectedItems: [],
              priceChanges: [],
              message: "Added Masala Dosa to cart.",
            },
          },
        });
      }
      if (url === "/api/groups") {
        return jsonRes({ ok: true, data: { groups: [] } });
      }
      if (url.startsWith("/api/restaurants")) {
        return jsonRes({ ok: true, data: { restaurants: [] } });
      }
      if (url.startsWith("/api/nutrition")) {
        return jsonRes({
          ok: true,
          data: {
            nutrition: {
              totalMatchingDishes: 1,
              verifiedDishesInCatalog: 0,
              disclaimer: "Verified metrics only; not medical advice.",
              dishes: [
                {
                  dishId: "D0001",
                  name: "Masala Dosa",
                  restaurantId: "R001",
                  restaurantName: "Chaat Hub 1",
                  city: "Bengaluru",
                  cuisine: "South Indian",
                  price: 180,
                  prepMinutes: 15,
                  spiceLevel: 3,
                  vegType: "veg",
                  jainFriendly: true,
                  allergens: [],
                  nutrition: {
                    available: false,
                    isVerified: false,
                    label: "Nutrition information unavailable.",
                    calories: null,
                    proteinG: null,
                    carbsG: null,
                    fatG: null,
                    fiberG: null,
                    sugarG: null,
                    sodiumMg: null,
                    servingSize: null,
                    ingredients: [],
                    source: null,
                  },
                },
              ],
            },
          },
        });
      }
      if (url === "/api/taste-profile" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            tasteProfile: {
              userId: "u1",
              hasLearnedData: true,
              analyzedOrdersSinceReset: 2,
              tasteResetAt: null,
              preferredCuisines: [{ cuisine: "South Indian", orderCount: 2, score: 5 }],
              preferredSpiceLevel: 3,
              favoriteCategories: ["South Indian Tiffin"],
              frequentRestaurants: [],
              likedDishes: [],
              dislikedDishes: [],
              favoriteDishes: [],
              personalizedSummary: "You frequently enjoy South Indian food.",
              recommendations: [],
            },
          },
        });
      }
      if (url === "/api/dishes/compare" && method === "POST") {
        return jsonRes({ ok: true, data: { comparison: sampleComparison } });
      }
      return jsonRes({ ok: false, error: { code: "NOT_FOUND", message: url } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<TwiggyGenieApp />);

    // 1. Welcome screen renders Hindi Voice Order Agent prominently by default and supports switching to English
    await waitFor(() => {
      expect(screen.getByLabelText("Voice Order Agent")).toBeTruthy();
      expect(screen.getByText("आवाज़ से अपना ऑर्डर दें")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "English (India) – en-IN" }));
    expect(screen.getByText("Speak naturally to build your safe order")).toBeTruthy();

    // 2. Open Split Bill Modal -> shows simulated-payment disclaimer
    fireEvent.click(screen.getByRole("button", { name: "Split Bill" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Split Bill Calculator" })).toBeTruthy();
      expect(
        screen.getAllByText(/Simulated payment — no real money will be charged\./i)
          .length
      ).toBeGreaterThanOrEqual(1);
    });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // 3. Open Nutrition Modal -> displays verified-only / "Nutrition information unavailable."
    fireEvent.click(screen.getByRole("button", { name: "Nutrition" }));
    await waitFor(() => {
      expect(screen.getByText("Nutrition information unavailable.")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // 4. Open Taste Profile Modal -> displays deterministic profile summary
    fireEvent.click(screen.getByRole("button", { name: "My Taste Profile" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "My Taste Profile" })).toBeTruthy();
      expect(screen.getByText("You frequently enjoy South Indian food.")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // 5. Open Dish Comparison Modal -> submits 2 dishes & renders columns
    fireEvent.click(screen.getByRole("button", { name: "Compare Dishes" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Compare Dishes" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await waitFor(() => {
      expect(screen.getByText("Masala Dosa is cheaper and matches your veg profile.")).toBeTruthy();
    });
  });

  it("renders simplified DishNutritionDetails and NutritionModal without internal metadata, plus real DishThumbnail images & top nav order", async () => {
    const { container } = render(
      <div>
        <DishNutritionDetails
          nutrition={{
            available: true,
            isVerified: false,
            isEstimated: true,
            verificationStatus: "ESTIMATED",
            label: "Estimated (USDA FoodData Central)",
            calories: 501,
            proteinG: 10.05,
            carbsG: 76.24,
            fatG: 17.58,
            saturatedFatG: 10.13,
            fiberG: null,
            sugarG: 2.49,
            sodiumMg: 915,
            servingSize: "1 plate (280 g)",
            ingredients: ["potato", "rice batter"],
            source: "USDA FoodData Central",
            dataSource: "USDA FoodData Central",
            sourceReference: "Recipe composite #FDC-42",
            estimationMethod: "Recipe ingredient summation",
            updatedAt: "2026-12-20T00:00:00.000Z",
          }}
        />
        <DishNutritionDetails
          nutrition={{
            available: true,
            isVerified: true,
            isEstimated: false,
            verificationStatus: "VERIFIED",
            label: "Verified (Lab Analysis)",
            calories: 210,
            proteinG: 8.2,
            carbsG: 28,
            fatG: 6.5,
            saturatedFatG: 2.1,
            fiberG: 3.4,
            sugarG: 1.2,
            sodiumMg: 340,
            servingSize: "1 bowl (200 g)",
            ingredients: [],
            source: "Lab Analysis",
            dataSource: "Lab Analysis",
            sourceReference: "ISO-17025 report",
            estimationMethod: "Laboratory assay",
            updatedAt: "2026-12-21T00:00:00.000Z",
          }}
        />
      </div>
    );

    // Clear VERIFIED and ESTIMATED indicators (estimated never labeled verified)
    expect(screen.getByText("ESTIMATED")).toBeTruthy();
    expect(screen.getByText("VERIFIED")).toBeTruthy();

    // Serving Size visible above nutrient grid
    const servingEl = screen.getByText("Serving Size: 1 plate (280 g)");
    const lists = container.querySelectorAll('dl[aria-label="Nutrient values"]');
    expect(lists.length).toBe(2);
    expect(
      Boolean(
        servingEl.compareDocumentPosition(lists[0]) &
          Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);

    // Responsive two-column grid class
    expect(lists[0].className).toContain("grid-cols-2");

    // Exact 1..8 nutrient order and exact units + N/A for missing dietary fiber
    const firstTerms = Array.from(lists[0].querySelectorAll("dt")).map(
      (el) => el.textContent
    );
    expect(firstTerms).toEqual([
      "Calories (kcal)",
      "Protein (g)",
      "Carbohydrates (g)",
      "Total Fat (g)",
      "Saturated Fat (g)",
      "Dietary Fiber (g)",
      "Sugar (g)",
      "Sodium (mg)",
    ]);

    const firstValues = Array.from(lists[0].querySelectorAll("dd")).map(
      (el) => el.textContent
    );
    expect(firstValues).toEqual([
      "501 kcal",
      "10.05 g",
      "76.24 g",
      "17.58 g",
      "10.13 g",
      "N/A",
      "2.49 g",
      "915 mg",
    ]);

    // Internal nutrition metadata MUST NOT appear in visible UI
    expect(screen.queryByText(/Data Source/i)).toBeNull();
    expect(screen.queryByText(/USDA FoodData Central/i)).toBeNull();
    expect(screen.queryByText(/Recipe composite #FDC-42/i)).toBeNull();
    expect(screen.queryByText(/Recipe ingredient summation/i)).toBeNull();
    expect(screen.queryByText(/ISO-17025/i)).toBeNull();
    expect(screen.queryByText(/Laboratory assay/i)).toBeNull();

    cleanup();

    // Real dish photograph rendering + fallback on error + Restaurant menu cards
    render(
      <div>
        <DishThumbnail name="Masala Dosa (Large)" vegType="veg" />
        <DishThumbnail name="Paneer Biryani" vegType="veg" />
        <ToolActivityTimeline
          items={[
            {
              id: "menu-1",
              tool: "get_menu",
              label: "Getting menus",
              status: "success",
              summary: "2 dishes loaded from Chaat Hub 1",
              menuDishes: [
                {
                  id: "D0001",
                  name: "Masala Dosa",
                  price: 180,
                  vegType: "veg",
                  imageUrl: "/images/dishes/masala-dosa.jpg",
                },
              ],
            },
          ]}
        />
      </div>
    );

    const imgs = screen.getAllByRole("img");
    expect(imgs[0].getAttribute("src")).toBe("/images/dishes/masala-dosa.jpg");
    expect(imgs[1].getAttribute("src")).toBe("/images/dishes/fallback.jpg");
    expect(imgs[2].getAttribute("src")).toBe("/images/dishes/masala-dosa.jpg");
    expect(screen.getByLabelText("Restaurant menu cards")).toBeTruthy();

    fireEvent.error(imgs[0]);
    expect(imgs[0].getAttribute("src")).toBe("/images/dishes/fallback.jpg");

    cleanup();

    // Verify NutritionModal keeps heading, verified count, accessible Close button, real photo, & no metadata disclaimer
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonRes({
          ok: true,
          data: {
            nutrition: {
              verifiedDishesInCatalog: 12,
              disclaimer: "USDA FoodData Central internal disclaimer should stay hidden.",
              dishes: [
                {
                  dishId: "D0002",
                  name: "Idli Sambar Plate",
                  restaurantId: "R002",
                  restaurantName: "Udupi Sagar 2",
                  restaurantCity: "Bengaluru",
                  cuisine: "South Indian",
                  price: 120,
                  prepMinutes: 12,
                  spiceLevel: 2,
                  vegType: "veg",
                  jainFriendly: true,
                  allergens: [],
                  imageUrl: "/images/dishes/idli-sambar.jpg",
                  nutrition: {
                    available: true,
                    isVerified: true,
                    label: "Verified",
                    calories: 320,
                    proteinG: 9.5,
                    carbsG: 54,
                    fatG: 6.2,
                    saturatedFatG: 1.8,
                    fiberG: 4.5,
                    sugarG: 3.1,
                    sodiumMg: 480,
                    servingSize: "2 idlis + bowl",
                    ingredients: [],
                    source: "Official Food Table",
                    sourceReference: "IFCT-2017",
                    estimationMethod: "Verified table entry",
                  },
                },
              ],
            },
          },
        })
      )
    );

    render(
      <NutritionModal onClose={() => {}} onAddedToCart={() => {}} />
    );

    await waitFor(() => {
      expect(screen.getByText("Nutrition Details & Safe Filtering")).toBeTruthy();
      expect(screen.getByText("12")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Add to Cart" })).toBeTruthy();
      expect(screen.getByText("320 kcal")).toBeTruthy();
      expect(
        screen.getByRole("img", { name: "Idli Sambar Plate" }).getAttribute("src")
      ).toBe("/images/dishes/idli-sambar.jpg");
      expect(screen.queryByText(/IFCT-2017/i)).toBeNull();
      expect(screen.queryByText(/Verified table entry/i)).toBeNull();
      expect(
        screen.queryByText(/USDA FoodData Central internal disclaimer/i)
      ).toBeNull();
    });
  });

  it("renders exact 5 top navigation tabs starting with Voice Order + microphone icon and highlights active tab", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") return jsonRes({ ok: true, data: { user: mockUser } });
      if (url === "/api/chat/conversations") return jsonRes({ ok: true, data: { conversations: [] } });
      if (url === "/api/cart") return jsonRes({ ok: true, data: { cart: emptyCart } });
      if (url === "/api/orders") return jsonRes({ ok: true, data: { orders: [] } });
      if (url === "/api/reorder") return jsonRes({ ok: true, data: { reorder: null } });
      if (url === "/api/groups") return jsonRes({ ok: true, data: { groups: [] } });
      return jsonRes({ ok: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<TwiggyGenieApp />);
    const nav = await screen.findByRole("navigation", {
      name: "Smart food features",
    });
    const navButtons = Array.from(nav.querySelectorAll("button"));
    expect(navButtons.map((b) => b.textContent?.trim())).toEqual([
      "आवाज़ ऑर्डर",
      "Split Bill",
      "Nutrition",
      "My Taste Profile",
      "Compare Dishes",
    ]);
    // Voice Order tab contains microphone SVG icon and starts highlighted on empty screen
    expect(navButtons[0].querySelector("svg")).not.toBeNull();
    expect(navButtons[0].getAttribute("aria-pressed")).toBe("true");

    // Switching to English updates first tab label cleanly to "Voice Order" while preserving exact 1..5 order
    fireEvent.click(screen.getByRole("button", { name: "English (India) – en-IN" }));
    expect(navButtons.map((b) => b.textContent?.trim())).toEqual([
      "Voice Order",
      "Split Bill",
      "Nutrition",
      "My Taste Profile",
      "Compare Dishes",
    ]);

    // Clicking Nutrition highlights Nutrition tab and de-highlights Voice Order
    fireEvent.click(navButtons[2]);
    await waitFor(() => {
      expect(navButtons[2].getAttribute("aria-pressed")).toBe("true");
      expect(navButtons[0].getAttribute("aria-pressed")).toBe("false");
    });
  });

  it("supports NutritionModal quick filters, Swap confirmation UX, and Today's Nutrition Tracker goals & manual meal logs", async () => {
    const trackerPayload = {
      localDate: "2026-12-25",
      timeZone: "Asia/Kolkata",
      completedOrderCount: 1,
      manualMealCount: 1,
      consumed: {
        calories: 920,
        proteinG: 48,
        carbsG: 90,
        fatG: 32,
        saturatedFatG: 8,
        fiberG: 11,
        sugarG: 10,
        sodiumMg: 780,
      },
      goals: {
        dailyCalorieGoal: 2000,
        dailyProteinGoal: 100,
        dailyCarbsGoal: null,
        dailyFatGoal: null,
        dailyFiberGoal: null,
        dailySodiumGoal: null,
        timezone: "Asia/Kolkata",
      },
      progress: {
        calories: { consumed: 920, goal: 2000, remaining: 1080, exceededBy: 0, progressPct: 46 },
        proteinG: { consumed: 48, goal: 100, remaining: 52, exceededBy: 0, progressPct: 48 },
        carbsG: { consumed: 90, goal: null, remaining: null, exceededBy: null, progressPct: null },
        fatG: { consumed: 32, goal: null, remaining: null, exceededBy: null, progressPct: null },
        fiberG: { consumed: 11, goal: null, remaining: null, exceededBy: null, progressPct: null },
        sodiumMg: { consumed: 780, goal: null, remaining: null, exceededBy: null, progressPct: null },
      },
      entries: [
        {
          id: "ord_t1",
          sourceType: "TWIGGY_ORDER",
          title: "Curry House 5 (TWG-001)",
          subtitle: "1× Paneer Butter Masala",
          mealType: null,
          timestamp: "2026-12-25T07:00:00.000Z",
          calories: 620,
          proteinG: 22,
          carbsG: 50,
          fatG: 24,
          fiberG: 6,
          sugarG: 6,
          sodiumMg: 580,
        },
        {
          id: "log_m1",
          sourceType: "MANUAL",
          title: "Boiled Eggs & Toast",
          subtitle: "Logged manually · 1 plate",
          mealType: "breakfast",
          timestamp: "2026-12-25T03:00:00.000Z",
          calories: 300,
          proteinG: 26,
          carbsG: 40,
          fatG: 8,
          fiberG: 5,
          sugarG: 4,
          sodiumMg: 200,
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.startsWith("/api/nutrition/today")) {
        return jsonRes({ ok: true, data: { tracker: trackerPayload } });
      }
      if (url.startsWith("/api/nutrition/logs") && method === "POST") {
        return jsonRes({ ok: true, data: { log: { id: "log_new" } } }, 201);
      }
      if (url.startsWith("/api/nutrition")) {
        return jsonRes({
          ok: true,
          data: {
            nutrition: {
              verifiedDishesInCatalog: 0,
              estimatedDishesInCatalog: 3000,
              disclaimer: "Estimated",
              dishes: [
                {
                  dishId: "D0088",
                  name: "Grilled Chicken Bowl (Regular)",
                  restaurantId: "R012",
                  restaurantName: "Protein Kitchen 12",
                  restaurantCity: "Bengaluru",
                  cuisine: "Healthy",
                  price: 290,
                  prepMinutes: 18,
                  spiceLevel: 1,
                  vegType: "nonveg",
                  jainFriendly: false,
                  allergens: [],
                  imageUrl: "/images/dishes/grilled-chicken-bowl.jpg",
                  nutrition: {
                    available: true,
                    isVerified: false,
                    isEstimated: true,
                    label: "Estimated",
                    calories: 440,
                    proteinG: 46,
                    carbsG: 24,
                    fatG: 14,
                    saturatedFatG: 3,
                    fiberG: 5,
                    sugarG: 3,
                    sodiumMg: 480,
                    servingSize: "1 bowl (280g)",
                    ingredients: [],
                    source: "USDA",
                  },
                },
              ],
            },
          },
        });
      }
      if (url === "/api/cart/modify" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.action === "preview") {
          return jsonRes({
            ok: true,
            data: {
              preview: {
                requiresConfirmation: true,
                actionType: "replace_item",
                sourceItem: {
                  cartItemId: "ci1",
                  dishId: "D0001",
                  name: "Masala Dosa",
                  quantity: 1,
                  unitPrice: 180,
                  lineTotal: 180,
                  imageUrl: "/images/dishes/masala-dosa.jpg",
                },
                targetDish: {
                  dishId: "D0088",
                  name: "Grilled Chicken Bowl (Regular)",
                  restaurantId: "R012",
                  restaurantName: "Protein Kitchen 12",
                  restaurantCity: "Bengaluru",
                  unitPrice: 290,
                  quantity: 1,
                  lineTotal: 290,
                  imageUrl: "/images/dishes/grilled-chicken-bowl.jpg",
                  nutrition: {
                    available: true,
                    isVerified: false,
                    label: "Estimated",
                    calories: 440,
                    proteinG: 46,
                    carbsG: 24,
                    fatG: 14,
                    fiberG: 5,
                    sugarG: 3,
                    sodiumMg: 480,
                    servingSize: "1 bowl (280g)",
                    ingredients: [],
                    source: null,
                  },
                },
                restaurantChanged: true,
                requiresRestaurantSwitchConfirmation: true,
                pricing: { previousTotal: 229, newTotal: 345, priceDelta: 116 },
                nutritionDelta: { caloriesDelta: 100, proteinDelta: 38, carbsDelta: -20, fatDelta: 6 },
                summaryMessage: "Replace Masala Dosa with Grilled Chicken Bowl at Protein Kitchen 12?",
              },
            },
          });
        }
        return jsonRes({
          ok: true,
          data: {
            cart: { ...populatedCart, items: [] },
            modification: { targetDish: { name: "Grilled Chicken Bowl (Regular)" } },
          },
        });
      }
      return jsonRes({ ok: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onAdded = vi.fn();
    render(
      <NutritionModal
        cart={populatedCart}
        onClose={() => {}}
        onAddedToCart={onAdded}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Grilled Chicken Bowl (Regular)")).toBeTruthy();
      expect(screen.getByText("46 g")).toBeTruthy();
    });

    // Click Swap -> shows explicit replacement confirmation banner before mutating cart
    fireEvent.click(screen.getByRole("button", { name: "Swap" }));
    await waitFor(() => {
      expect(screen.getByRole("region", { name: "Replacement confirmation" })).toBeTruthy();
      expect(screen.getByText(/\+₹116/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Confirm Replacement" }));
    await waitFor(() => {
      expect(onAdded).toHaveBeenCalled();
    });

    // Switch to Today's Tracker tab -> displays Goals, Consumed, Remaining, Twiggy Order & Manual Entry
    fireEvent.click(screen.getByRole("tab", { name: "Today's Tracker" }));
    await waitFor(() => {
      expect(screen.getByText("920 kcal / 2000 kcal")).toBeTruthy();
      expect(screen.getByText("Remaining: 1080 kcal")).toBeTruthy();
      expect(screen.getByText("Twiggy Order")).toBeTruthy();
      expect(screen.getByText("Manual Entry")).toBeTruthy();
      expect(screen.getByText("Boiled Eggs & Toast")).toBeTruthy();
    });
  });

  it("supports SplitBillModal invite joining, mixed Veg + Non-Veg participant diets, unified cart photos/nutrition, and Demo Payment flow", async () => {
    const sampleGroup = {
      id: "grp_demo_1",
      inviteCode: "GRP-ABC123",
      invitePath: "/?group=grp_demo_1&invite=GRP-ABC123",
      title: "Team Mixed Lunch",
      organizerId: "u_org",
      isOrganizer: false,
      myParticipantId: "p_friend",
      allowCrossDiet: true,
      status: "OPEN",
      splitMode: "ITEM_BASED",
      discountPaise: 0,
      restaurant: {
        id: "R001",
        name: "Biryani House 1",
        city: "Bengaluru",
        cuisine: "Hyderabadi",
        isOpen: true,
      },
      paymentSummary: {
        totalOrderPaise: 62000,
        totalPaidPaise: 0,
        totalPendingPaise: 62000,
        failedParticipantCount: 0,
        allPaid: false,
        demoOnly: true,
      },
      split: {
        splitMode: "ITEM_BASED",
        paymentCollected: false,
        allocationExplanation: "Item-based split",
        activeParticipantCount: 2,
        totalParticipantCount: 2,
        subtotalPaise: 59000,
        taxesPaise: 3000,
        deliveryFeePaise: 0,
        discountPaise: 0,
        finalTotalPaise: 62000,
        reconciledSumPaise: 62000,
        reconcilesExact: true,
        validationMessage: null,
        participants: [
          {
            participantId: "p_org",
            userId: "u_org",
            name: "Aria",
            isOrganizer: true,
            isParticipating: true,
            isActive: true,
            dietPreference: "veg",
            paymentStatus: "PENDING",
            paidPaise: 0,
            pendingPaise: 26300,
            latestPayment: null,
            items: [
              {
                itemId: "gi_1",
                dishId: "D_VEG",
                dishName: "Paneer Biryani",
                restaurantId: "R001",
                restaurantName: "Biryani House 1",
                vegType: "veg",
                jainFriendly: false,
                allergens: [],
                imageUrl: "/dishes/paneer-biryani.jpg",
                nutrition: {
                  available: true,
                  isVerified: false,
                  verificationStatus: "ESTIMATED",
                  label: "Estimated",
                  calories: 480,
                  proteinG: 16,
                  carbsG: 56,
                  fatG: 18,
                  fiberG: 4,
                  sugarG: 3,
                  sodiumMg: 620,
                  servingSize: "1 bowl",
                  ingredients: [],
                  source: null,
                },
                unitPriceInr: 250,
                unitPricePaise: 25000,
                quantity: 1,
                lineSubtotalPaise: 25000,
              },
            ],
            itemSubtotalPaise: 25000,
            chargedSubtotalPaise: 25000,
            taxSharePaise: 1300,
            deliverySharePaise: 0,
            discountSharePaise: 0,
            payablePaise: 26300,
            payableInrFormatted: "₹263",
          },
          {
            participantId: "p_friend",
            userId: "u1",
            name: "Kabir",
            isOrganizer: false,
            isParticipating: true,
            isActive: true,
            dietPreference: "nonveg",
            paymentStatus: "PENDING",
            paidPaise: 0,
            pendingPaise: 35700,
            latestPayment: null,
            items: [
              {
                itemId: "gi_2",
                dishId: "D_NV",
                dishName: "Chicken Biryani",
                restaurantId: "R001",
                restaurantName: "Biryani House 1",
                vegType: "nonveg",
                jainFriendly: false,
                allergens: [],
                imageUrl: "/dishes/chicken-biryani.jpg",
                nutrition: {
                  available: true,
                  isVerified: false,
                  verificationStatus: "ESTIMATED",
                  label: "Estimated",
                  calories: 560,
                  proteinG: 28,
                  carbsG: 54,
                  fatG: 22,
                  fiberG: 3,
                  sugarG: 2,
                  sodiumMg: 710,
                  servingSize: "1 bowl",
                  ingredients: [],
                  source: null,
                },
                unitPriceInr: 340,
                unitPricePaise: 34000,
                quantity: 1,
                lineSubtotalPaise: 34000,
              },
            ],
            itemSubtotalPaise: 34000,
            chargedSubtotalPaise: 34000,
            taxSharePaise: 1700,
            deliverySharePaise: 0,
            discountSharePaise: 0,
            payablePaise: 35700,
            payableInrFormatted: "₹357",
          },
        ],
      },
    };

    const paidGroup = {
      ...sampleGroup,
      paymentSummary: {
        ...sampleGroup.paymentSummary,
        totalPaidPaise: 35700,
        totalPendingPaise: 26300,
      },
      split: {
        ...sampleGroup.split,
        participants: sampleGroup.split.participants.map((p) =>
          p.participantId === "p_friend"
            ? {
                ...p,
                paymentStatus: "PAID",
                paidPaise: 35700,
                pendingPaise: 0,
                latestPayment: {
                  id: "pay_1",
                  status: "PAID",
                  amountPaise: 35700,
                  provider: "DEMO_PROVIDER",
                  transactionRef: "PAY-OK-1234",
                  isDemo: true,
                  note: "Payment recorded successfully",
                  createdAt: "2026-12-25T04:00:00.000Z",
                },
              }
            : p
        ),
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url === "/api/groups/join" && method === "POST") {
        return jsonRes({ ok: true, data: { group: sampleGroup } });
      }
      if (url === "/api/groups" && method === "GET") {
        return jsonRes({ ok: true, data: { groups: [sampleGroup] } });
      }
      if (url.startsWith("/api/restaurants/R001/menu")) {
        return jsonRes({
          ok: true,
          data: {
            restaurant: { id: "R001", name: "Biryani House 1" },
            dishes: [
              { id: "D_NV", name: "Chicken Biryani", price: 340, vegType: "nonveg" },
            ],
          },
        });
      }
      if (url === "/api/groups/grp_demo_1/payments" && method === "POST") {
        return jsonRes({
          ok: true,
          data: {
            group: paidGroup,
            payment: {
              provider: "DEMO_PROVIDER",
              transactionRef: "PAY-OK-1234",
              isDemo: true,
              status: "PAID",
              amountPaise: 35700,
              note: "Payment recorded successfully",
            },
          },
        });
      }
      return jsonRes({ ok: true, data: { restaurants: [] } });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SplitBillModal
        userCity="Bengaluru"
        currentUserId="u1"
        userDiet="nonveg"
        initialInviteCode="GRP-ABC123"
        onClose={() => {}}
        onCartFinalized={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Join Group" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Copy Invite Link" })).toBeTruthy();
      expect(screen.getByText(/Unified Group Cart/i)).toBeTruthy();
      expect(screen.getAllByText(/1× Chicken Biryani/i).length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText(/1× Paneer Biryani/i).length).toBeGreaterThanOrEqual(2);
      expect(screen.queryByRole("button", { name: "Simulate Fail" })).toBeNull();
      expect(screen.getByRole("button", { name: "Pay ₹357" })).toBeTruthy();
      expect(
        screen.getAllByText(
          /Simulated payment — no real money will be charged\./i
        ).length
      ).toBeGreaterThanOrEqual(1);
    });

    // Participant triggers Pay -> updates to Paid & ref shown without any DEMO wording
    fireEvent.click(screen.getByRole("button", { name: "Pay ₹357" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Paid" })).toBeTruthy();
      expect(screen.getAllByText(/PAY-OK-1234/).length).toBeGreaterThanOrEqual(2);
      expect(screen.queryByText(/\bDEMO\b/i)).toBeNull();
    });
  });

  it("assigns dishes to the selected participant (Raji Non-Veg vs Organizer Veg), refreshes menu diet filter, and supports collapsible summaries", async () => {
    const emptyOrgGroup = {
      id: "grp_assign_1",
      inviteCode: "GRP-XYZ999",
      invitePath: "/?group=grp_assign_1&invite=GRP-XYZ999",
      title: "Team Lunch",
      organizerId: "u_org",
      isOrganizer: true,
      myParticipantId: "p_org",
      allowCrossDiet: true,
      status: "OPEN",
      splitMode: "ITEM_BASED",
      discountPaise: 0,
      restaurant: {
        id: "R001",
        name: "Biryani House 1",
        city: "Bengaluru",
        cuisine: "Hyderabadi",
        isOpen: true,
      },
      paymentSummary: {
        totalOrderPaise: 0,
        totalPaidPaise: 0,
        totalPendingPaise: 0,
        failedParticipantCount: 0,
        allPaid: false,
        demoOnly: true,
      },
      split: {
        splitMode: "ITEM_BASED",
        paymentCollected: false,
        allocationExplanation: "Item-based split",
        activeParticipantCount: 2,
        totalParticipantCount: 2,
        subtotalPaise: 0,
        taxesPaise: 0,
        deliveryFeePaise: 0,
        discountPaise: 0,
        finalTotalPaise: 0,
        reconciledSumPaise: 0,
        reconcilesExact: true,
        validationMessage: null,
        participants: [
          {
            participantId: "p_org",
            userId: "u_org",
            name: "KALLEPALLI VIGNESH",
            isOrganizer: true,
            isParticipating: true,
            isActive: true,
            dietPreference: "veg",
            allergens: [],
            paymentStatus: "PENDING",
            paidPaise: 0,
            pendingPaise: 0,
            latestPayment: null,
            items: [],
            itemSubtotalPaise: 0,
            chargedSubtotalPaise: 0,
            taxSharePaise: 0,
            deliverySharePaise: 0,
            discountSharePaise: 0,
            payablePaise: 0,
            payableInrFormatted: "₹0",
          },
          {
            participantId: "p_raji",
            userId: null,
            name: "Raji",
            isOrganizer: false,
            isParticipating: true,
            isActive: true,
            dietPreference: "nonveg",
            allergens: [],
            paymentStatus: "PENDING",
            paidPaise: 0,
            pendingPaise: 0,
            latestPayment: null,
            items: [],
            itemSubtotalPaise: 0,
            chargedSubtotalPaise: 0,
            taxSharePaise: 0,
            deliverySharePaise: 0,
            discountSharePaise: 0,
            payablePaise: 0,
            payableInrFormatted: "₹0",
          },
        ],
      },
    };

    const withRajiItem = {
      ...emptyOrgGroup,
      split: {
        ...emptyOrgGroup.split,
        subtotalPaise: 28000,
        taxesPaise: 1400,
        deliveryFeePaise: 4000,
        finalTotalPaise: 33400,
        reconciledSumPaise: 33400,
        participants: emptyOrgGroup.split.participants.map((p) =>
          p.participantId === "p_raji"
            ? {
                ...p,
                items: [
                  {
                    itemId: "gi_raji_1",
                    dishId: "D_CHICKEN",
                    dishName: "Chicken Biryani",
                    restaurantId: "R001",
                    restaurantName: "Biryani House 1",
                    vegType: "nonveg",
                    imageUrl: "/dishes/chicken-biryani.jpg",
                    unitPriceInr: 280,
                    unitPricePaise: 28000,
                    quantity: 1,
                    lineSubtotalPaise: 28000,
                  },
                ],
                itemSubtotalPaise: 28000,
                chargedSubtotalPaise: 28000,
                payablePaise: 33400,
                payableInrFormatted: "₹334",
              }
            : p
        ),
      },
    };

    const postedBodies: Array<{ participantId?: string; dishId: string; quantity: number }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url === "/api/groups" && method === "GET") {
        return jsonRes({ ok: true, data: { groups: [emptyOrgGroup] } });
      }
      if (url === "/api/restaurants/R001/menu?vegetarian=true") {
        return jsonRes({
          ok: true,
          data: {
            restaurant: { id: "R001", name: "Biryani House 1" },
            dishes: [
              { id: "D_PANEER", name: "Paneer Biryani", price: 220, vegType: "veg" },
            ],
          },
        });
      }
      if (url === "/api/restaurants/R001/menu") {
        return jsonRes({
          ok: true,
          data: {
            restaurant: { id: "R001", name: "Biryani House 1" },
            dishes: [
              { id: "D_CHICKEN", name: "Chicken Biryani", price: 280, vegType: "nonveg" },
              { id: "D_PANEER", name: "Paneer Biryani", price: 220, vegType: "veg" },
            ],
          },
        });
      }
      if (url === "/api/groups/grp_assign_1/items" && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        postedBodies.push(parsed);
        return jsonRes({ ok: true, data: { group: withRajiItem } }, 201);
      }
      return jsonRes({ ok: true, data: { restaurants: [] } });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SplitBillModal
        userCity="Bengaluru"
        currentUserId="u_org"
        userDiet="veg"
        onClose={() => {}}
        onCartFinalized={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("adding-food-for").textContent).toContain(
        "Adding food for: KALLEPALLI VIGNESH (Veg)"
      );
    });

    // Switch selected participant to Raji (Non-Veg) -> dish list updates to include Chicken Biryani
    fireEvent.change(screen.getByRole("combobox", { name: "Participant" }), {
      target: { value: "p_raji" },
    });
    await waitFor(() => {
      expect(screen.getByTestId("adding-food-for").textContent).toContain(
        "Adding food for: Raji (Non-Veg)"
      );
      expect(
        screen.getByRole("option", { name: /Chicken Biryani/i })
      ).toBeTruthy();
    });

    fireEvent.change(screen.getByRole("combobox", { name: "Dish" }), {
      target: { value: "D_CHICKEN" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Item" }));

    await waitFor(() => {
      expect(postedBodies).toEqual([
        { participantId: "p_raji", dishId: "D_CHICKEN", quantity: 1 },
      ]);
      expect(
        screen.getByText("Chicken Biryani added to Raji's group order.")
      ).toBeTruthy();
      expect(screen.getAllByText(/1× Chicken Biryani/i).length).toBeGreaterThanOrEqual(2);
    });

    // Collapse & Expand Raji's participant section
    const toggleBtn = screen.getByRole("button", {
      name: "Toggle items for Raji",
    });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");

    // No email invitation input exists
    expect(screen.queryByPlaceholderText(/email/i)).toBeNull();
  });

  it("adds a friend with an optional dish inline in one step without email input", async () => {
    const baseGroup = {
      id: "grp_inline_1",
      inviteCode: "GRP-INL1",
      invitePath: "/?group=grp_inline_1&invite=GRP-INL1",
      title: "Inline Friend Feast",
      organizerId: "u_org",
      isOrganizer: true,
      myParticipantId: "p_org",
      allowCrossDiet: true,
      status: "OPEN",
      splitMode: "ITEM_BASED",
      discountPaise: 0,
      restaurant: {
        id: "R001",
        name: "Biryani House 1",
        city: "Bengaluru",
        cuisine: "Hyderabadi",
        isOpen: true,
      },
      paymentSummary: {
        totalOrderPaise: 0,
        totalPaidPaise: 0,
        totalPendingPaise: 0,
        failedParticipantCount: 0,
        allPaid: false,
        demoOnly: true,
      },
      split: {
        splitMode: "ITEM_BASED",
        paymentCollected: false,
        allocationExplanation: "Item-based split",
        activeParticipantCount: 1,
        totalParticipantCount: 1,
        subtotalPaise: 0,
        taxesPaise: 0,
        deliveryFeePaise: 0,
        discountPaise: 0,
        finalTotalPaise: 0,
        reconciledSumPaise: 0,
        reconcilesExact: true,
        validationMessage: null,
        participants: [
          {
            participantId: "p_org",
            userId: "u_org",
            name: "KALLEPALLI VIGNESH",
            isOrganizer: true,
            isParticipating: true,
            isActive: true,
            dietPreference: "veg",
            allergens: [],
            paymentStatus: "PENDING",
            paidPaise: 0,
            pendingPaise: 0,
            latestPayment: null,
            items: [],
            itemSubtotalPaise: 0,
            chargedSubtotalPaise: 0,
            taxSharePaise: 0,
            deliverySharePaise: 0,
            discountSharePaise: 0,
            payablePaise: 0,
            payableInrFormatted: "₹0",
          },
        ],
      },
    };

    const withRajiEmpty = {
      ...baseGroup,
      split: {
        ...baseGroup.split,
        activeParticipantCount: 2,
        totalParticipantCount: 2,
        participants: [
          ...baseGroup.split.participants,
          {
            participantId: "p_raji_new",
            userId: null,
            name: "Raji",
            isOrganizer: false,
            isParticipating: true,
            isActive: true,
            dietPreference: "nonveg",
            allergens: [],
            paymentStatus: "PENDING",
            paidPaise: 0,
            pendingPaise: 0,
            latestPayment: null,
            items: [],
            itemSubtotalPaise: 0,
            chargedSubtotalPaise: 0,
            taxSharePaise: 0,
            deliverySharePaise: 0,
            discountSharePaise: 0,
            payablePaise: 0,
            payableInrFormatted: "₹0",
          },
        ],
      },
    };

    const withRajiChicken = {
      ...withRajiEmpty,
      split: {
        ...withRajiEmpty.split,
        subtotalPaise: 28000,
        taxesPaise: 1400,
        deliveryFeePaise: 4000,
        finalTotalPaise: 33400,
        reconciledSumPaise: 33400,
        participants: withRajiEmpty.split.participants.map((p) =>
          p.participantId === "p_raji_new"
            ? {
                ...p,
                items: [
                  {
                    itemId: "gi_r1",
                    dishId: "D_CHICKEN",
                    dishName: "Chicken Biryani",
                    restaurantId: "R001",
                    restaurantName: "Biryani House 1",
                    vegType: "nonveg",
                    imageUrl: "/dishes/chicken-biryani.jpg",
                    unitPriceInr: 280,
                    unitPricePaise: 28000,
                    quantity: 1,
                    lineSubtotalPaise: 28000,
                  },
                ],
                itemSubtotalPaise: 28000,
                chargedSubtotalPaise: 28000,
                payablePaise: 33400,
                payableInrFormatted: "₹334",
              }
            : p
        ),
      },
    };

    const addPartPayloads: unknown[] = [];
    const addItemPayloads: unknown[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url === "/api/groups" && method === "GET") {
        return jsonRes({ ok: true, data: { groups: [baseGroup] } });
      }
      if (url === "/api/restaurants/R001/menu?vegetarian=true") {
        return jsonRes({
          ok: true,
          data: {
            restaurant: { id: "R001", name: "Biryani House 1" },
            dishes: [
              { id: "D_PANEER", name: "Paneer Biryani", price: 220, vegType: "veg" },
            ],
          },
        });
      }
      if (url === "/api/restaurants/R001/menu") {
        return jsonRes({
          ok: true,
          data: {
            restaurant: { id: "R001", name: "Biryani House 1" },
            dishes: [
              { id: "D_CHICKEN", name: "Chicken Biryani", price: 280, vegType: "nonveg" },
              { id: "D_PANEER", name: "Paneer Biryani", price: 220, vegType: "veg" },
            ],
          },
        });
      }
      if (url === "/api/groups/grp_inline_1/participants" && method === "POST") {
        addPartPayloads.push(JSON.parse(String(init?.body ?? "{}")));
        return jsonRes({ ok: true, data: { group: withRajiEmpty } }, 201);
      }
      if (url === "/api/groups/grp_inline_1/items" && method === "POST") {
        addItemPayloads.push(JSON.parse(String(init?.body ?? "{}")));
        return jsonRes({ ok: true, data: { group: withRajiChicken } }, 201);
      }
      return jsonRes({ ok: true, data: { restaurants: [] } });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SplitBillModal
        userCity="Bengaluru"
        currentUserId="u_org"
        userDiet="veg"
        onClose={() => {}}
        onCartFinalized={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/email/i)).toBeNull();
    });

    fireEvent.change(screen.getByPlaceholderText(/Friend name/i), {
      target: { value: "Raji" },
    });
    fireEvent.change(
      screen.getByRole("combobox", { name: "Friend dietary preference" }),
      { target: { value: "nonveg" } }
    );
    await waitFor(() => {
      const friendDishSelect = screen.getByRole("combobox", {
        name: "Friend dish",
      });
      expect(
        Array.from(friendDishSelect.querySelectorAll("option")).some((o) =>
          o.textContent?.includes("Chicken Biryani")
        )
      ).toBe(true);
    });

    fireEvent.change(screen.getByRole("combobox", { name: "Friend dish" }), {
      target: { value: "D_CHICKEN" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Friend & Dish" }));

    await waitFor(() => {
      expect(addPartPayloads).toEqual([{ name: "Raji", dietPreference: "nonveg" }]);
      expect(addItemPayloads).toEqual([
        { participantId: "p_raji_new", dishId: "D_CHICKEN", quantity: 1 },
      ]);
      expect(
        screen.getByText("Raji added and Chicken Biryani × 1 added to Raji's group order.")
      ).toBeTruthy();
    });
  });

  it("renders Notifications unread badge + NotificationsPanel mark read while keeping 5 nav tabs intact", async () => {
    let notifState: Array<{
      id: string;
      groupOrderId: string;
      orderId: string;
      orderStatus: string;
      title: string;
      message: string;
      isRead: boolean;
      readAt: string | null;
      createdAt: string;
    }> = [
      {
        id: "n1",
        groupOrderId: "g1",
        orderId: "o1",
        orderStatus: "PREPARING",
        title: "Preparing Your Food",
        message: "Team Feast: Your food is being prepared.",
        isRead: false,
        readAt: null,
        createdAt: "2026-12-25T05:00:00.000Z",
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url === "/api/auth/me") return jsonRes({ ok: true, data: { user: mockUser } });
      if (url === "/api/chat/conversations") return jsonRes({ ok: true, data: { conversations: [] } });
      if (url === "/api/cart") return jsonRes({ ok: true, data: { cart: emptyCart } });
      if (url === "/api/orders") return jsonRes({ ok: true, data: { orders: [] } });
      if (url === "/api/notifications" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            unreadCount: notifState.filter((n) => !n.isRead).length,
            notifications: notifState,
          },
        });
      }
      if (url === "/api/notifications/read" && method === "POST") {
        notifState = notifState.map((n) => ({ ...n, isRead: true, readAt: "2026-12-25T05:01:00.000Z" }));
        return jsonRes({ ok: true, data: { unreadCount: 0, notifications: notifState } });
      }
      return jsonRes({ ok: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<TwiggyGenieApp />);
    const nav = await screen.findByRole("navigation", {
      name: "Smart food features",
    });
    expect(nav.querySelectorAll("button")).toHaveLength(5);

    await waitFor(() => {
      expect(screen.getByTestId("unread-notifications-badge").textContent).toBe("1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Order Notifications" })).toBeTruthy();
      expect(screen.getByText("Team Feast: Your food is being prepared.")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => {
      expect(screen.getByText("Notifications (0 unread)")).toBeTruthy();
    });
  });

  it("renders 6-step tracking, PDF receipt download button, and verified Dish & Restaurant ratings for DELIVERED orders", async () => {
    const deliveredOrder = {
      id: "ord_deliv_1",
      orderNumber: "TWG-DELIV123",
      status: "DELIVERED",
      restaurant: {
        id: "R001",
        name: "Spice Garden",
        city: "Bengaluru",
        cuisine: "South Indian",
        lat: 12.97,
        lng: 77.59,
      },
      deliveryCoordinates: {
        lat: 12.98,
        lng: 77.6,
        distanceKm: 1.5,
        usedFallback: false,
      },
      items: [
        {
          id: "oi_1",
          dishId: "D0001",
          name: "Masala Dosa",
          unitPrice: 180,
          quantity: 1,
          lineTotal: 180,
        },
      ],
      total: 229,
      etaMinutes: 25,
      deliveryAddress: "12 MG Road, Bengaluru",
      createdAt: "2026-12-25T04:00:00.000Z",
      statusHistory: [
        { id: "h1", status: "PLACED", note: "Placed", changedBy: "user", createdAt: "2026-12-25T04:00:00.000Z" },
        { id: "h2", status: "DELIVERED", note: "Delivered", changedBy: "system", createdAt: "2026-12-25T04:25:00.000Z" },
      ],
    };

    const dishReviewsPosted: unknown[] = [];
    const restReviewsPosted: unknown[] = [];
    let receiptRequested = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url === "/api/orders/ord_deliv_1" && method === "GET") {
        return jsonRes({ ok: true, data: { order: deliveredOrder } });
      }
      if (url === "/api/orders/ord_deliv_1/reviews" && method === "GET") {
        return jsonRes({
          ok: true,
          data: {
            orderId: "ord_deliv_1",
            eligible: true,
            myDishReviews: [],
            myRestaurantReview: null,
            restaurantSummary: {
              restaurantId: "R001",
              reviewCount: 0,
              averageRating: null,
              subRatings: { foodQuality: null, packaging: null, deliveryExperience: null },
              dishAverages: [],
              reviews: [],
              recentDishReviews: [],
            },
          },
        });
      }
      if (url === "/api/reviews/restaurants" && method === "POST") {
        restReviewsPosted.push(JSON.parse(String(init?.body ?? "{}")));
        return jsonRes({ ok: true, data: { review: { id: "rr_1" } } }, 201);
      }
      if (url === "/api/reviews/dishes" && method === "POST") {
        dishReviewsPosted.push(JSON.parse(String(init?.body ?? "{}")));
        return jsonRes({ ok: true, data: { review: { id: "dr_1" } } }, 201);
      }
      if (url === "/api/orders/ord_deliv_1/receipt" && method === "GET") {
        receiptRequested = true;
        return new Response(new Blob(["%PDF-1.4 mock"], { type: "application/pdf" }), {
          status: 200,
          headers: { "content-type": "application/pdf" },
        });
      }
      return jsonRes({ ok: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <OrderTrackerModal
        order={deliveredOrder}
        onClose={() => {}}
        onOrderUpdated={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Confirmed")).toBeTruthy();
      expect(screen.getByText("Ready")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Download Receipt" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Submit Restaurant Review" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Rate Dish" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Download Receipt" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit Restaurant Review" }));

    await waitFor(() => {
      expect(receiptRequested).toBe(true);
      expect(restReviewsPosted).toHaveLength(1);
    });

    await waitFor(() => {
      expect(
        (screen.getByRole("button", { name: "Rate Dish" }) as HTMLButtonElement)
          .disabled
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: "Rate Dish" }));

    await waitFor(() => {
      expect(dishReviewsPosted).toHaveLength(1);
    });
  });

  it("updates TasteProfileModal Like, Dislike, and Undo states visibly with active notices", async () => {
    const feedbackCalls: Array<{ dishId: string; action: string }> = [];
    const baseRec = {
      dishId: "D0001",
      dishName: "Paneer Biryani",
      restaurantId: "R001",
      restaurantName: "Spice Garden",
      cuisine: "North Indian",
      price: 249,
      spiceLevel: 3,
      vegType: "veg",
      jainFriendly: false,
      imageUrl: "/images/dishes/fallback.jpg",
      matchReason: "Top-rated safe North Indian match in Bengaluru",
    };

    const buildProfile = (state: "NONE" | "LIKED" | "DISLIKED") => ({
      userId: "u1",
      hasLearnedData: state !== "NONE",
      analyzedOrdersSinceReset: 0,
      tasteResetAt: null,
      preferredCuisines: [],
      preferredSpiceLevel: null,
      favoriteCategories: [],
      frequentRestaurants: [],
      likedDishes:
        state === "LIKED"
          ? [
              {
                ...baseRec,
                sentiment: "LIKE",
                isFavorite: false,
                available: true,
              },
            ]
          : [],
      dislikedDishes:
        state === "DISLIKED"
          ? [
              {
                ...baseRec,
                sentiment: "DISLIKE",
                isFavorite: false,
                available: true,
              },
            ]
          : [],
      favoriteDishes: [],
      personalizedSummary: "Taste profile summary",
      recommendations: state === "DISLIKED" ? [] : [baseRec],
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/taste-profile" && method === "GET") {
          return jsonRes({ ok: true, data: { tasteProfile: buildProfile("NONE") } });
        }
        if (url === "/api/taste-profile/feedback" && method === "POST") {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as {
            dishId: string;
            action: string;
          };
          feedbackCalls.push(parsed);
          const nextState =
            parsed.action === "LIKE"
              ? "LIKED"
              : parsed.action === "DISLIKE"
                ? "DISLIKED"
                : "NONE";
          return jsonRes({ ok: true, data: { tasteProfile: buildProfile(nextState) } });
        }
        return jsonRes({ ok: true, data: {} });
      })
    );

    render(<TasteProfileModal onClose={() => {}} onAddedToCart={() => {}} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Like" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Like" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Liked" })).toBeTruthy();
      expect(screen.getByText(/Liked Paneer Biryani/i)).toBeTruthy();
      expect(screen.getByText("Liked Dishes (1)")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Dislike" }));
    await waitFor(() => {
      expect(screen.getByText(/Disliked Paneer Biryani/i)).toBeTruthy();
      expect(screen.getByText("Disliked Dishes (1)")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(feedbackCalls.map((c) => c.action)).toEqual([
        "LIKE",
        "DISLIKE",
        "CLEAR_SENTIMENT",
      ]);
      expect(screen.getByRole("button", { name: "Like" })).toBeTruthy();
    });
  });

  it("renders every-second live countdown and elapsed telemetry in OrderTrackerModal", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const now = new Date("2026-12-27T10:00:00.000Z");
    vi.setSystemTime(now);

    const activeOrder = {
      id: "ord_live_1",
      orderNumber: "TWG-LIVE001",
      status: "OUT_FOR_DELIVERY",
      subtotal: 249,
      taxes: 12,
      deliveryFee: 40,
      total: 301,
      etaMinutes: 20,
      deliveryAddress: "12 MG Road, Bengaluru",
      cancelledAt: null,
      createdAt: "2026-12-27T09:59:50.000Z",
      restaurant: {
        id: "R001",
        name: "Spice Garden",
        city: "Bengaluru",
        cuisine: "North Indian",
        lat: 12.9716,
        lng: 77.5946,
      },
      deliveryCoordinates: {
        lat: 12.98,
        lng: 77.6,
        distanceKm: 1.4,
        usedFallback: false,
      },
      items: [],
      statusHistory: [
        {
          id: "sh1",
          status: "PLACED",
          note: "Order placed",
          changedBy: "customer",
          createdAt: "2026-12-27T09:59:50.000Z",
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonRes({ ok: true, data: { order: activeOrder } }))
    );

    render(
      <OrderTrackerModal
        order={activeOrder}
        onClose={() => {}}
        onOrderUpdated={() => {}}
      />
    );

    expect(screen.getByLabelText("Live second-by-second delivery telemetry")).toBeTruthy();
    expect(screen.getByText("00:10")).toBeTruthy();
    expect(screen.getByText("19:50 left")).toBeTruthy();

    await vi.advanceTimersByTimeAsync(1000);
    expect(screen.getByText("00:11")).toBeTruthy();
    expect(screen.getByText("19:49 left")).toBeTruthy();

    vi.useRealTimers();
  });
});
