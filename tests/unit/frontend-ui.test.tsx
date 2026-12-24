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
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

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
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByText("GEMINI_API_KEY is not configured.")).toBeTruthy();
    });
    expect(chatCallCount).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(chatCallCount).toBe(2);
    });
  });
});
