import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const PORT = 3104;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const prisma = new PrismaClient();

async function waitForServer(timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Booting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out waiting for Next.js server");
}

async function main() {
  const serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  const testEmail = `ui-${crypto.randomUUID().slice(0, 8)}@test.local`;

  try {
    await waitForServer();

    // 1. Live SSR page check (verifies rendered HTML and absence of secrets)
    const homeRes = await fetch(`${BASE_URL}/`);
    const homeHtml = await homeRes.text();
    console.log("1. GET / =>", homeRes.status, {
      hasTitle: homeHtml.includes("Twiggy Genie"),
      leaksSecret: homeHtml.includes("JWT_SECRET") || homeHtml.includes("GEMINI_API_KEY"),
    });

    // 2. Signup via browser cookie flow
    const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "StrongPassword123!",
        fullName: "Priya Nair",
        city: "Bengaluru",
        diet: "veg",
        allergens: ["peanuts"],
        budget: 600,
        deliveryAddress: "Indiranagar, Bengaluru",
      }),
    });
    const setCookieHeader = signupRes.headers.get("set-cookie") ?? "";
    const sessionCookie = setCookieHeader.split(";")[0];
    console.log("2. POST /api/auth/signup =>", signupRes.status, {
      hasSessionCookie: sessionCookie.startsWith("twiggy_session="),
    });

    // 3. Session hydration via GET /api/auth/me (cookie only)
    const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { cookie: sessionCookie },
    });
    const meBody = await meRes.json();
    console.log("3. GET /api/auth/me (cookie) =>", meRes.status, {
      email: meBody.data.user.email,
      diet: meBody.data.user.diet,
      allergens: meBody.data.user.allergens,
    });

    // 4. Create & refresh persisted conversation (cookie only)
    const convCreateRes = await fetch(`${BASE_URL}/api/chat/conversations`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify({ title: "Evening Dosa" }),
    });
    const convId = (await convCreateRes.json()).data.conversation.id as string;
    const convGetRes = await fetch(
      `${BASE_URL}/api/chat/conversations/${convId}`,
      { headers: { cookie: sessionCookie } }
    );
    console.log("4. Conversation persist check =>", convCreateRes.status, convGetRes.status, {
      convId,
    });

    // 5. Real cart add + update + backend preview sync (cookie only)
    const safeDish = await prisma.dish.findFirstOrThrow({
      where: {
        restaurant: { isOpen: true, city: "Bengaluru" },
        vegType: "veg",
        NOT: { allergens: { has: "peanut" } },
      },
    });
    const cartAddRes = await fetch(`${BASE_URL}/api/cart/items`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify({ dishId: safeDish.id, quantity: 1 }),
    });
    const previewRes = await fetch(`${BASE_URL}/api/orders/preview`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: "{}",
    });
    const previewBody = await previewRes.json();
    console.log("5. Cart & Preview sync =>", cartAddRes.status, previewRes.status, {
      total: previewBody.data.preview.total,
      etaMinutes: previewBody.data.preview.etaMinutes,
    });

    // 6. Chat route error handling when GEMINI_API_KEY absent
    const chatRes = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: sessionCookie },
      body: JSON.stringify({
        conversationId: convId,
        message: "Confirm order",
        stream: true,
      }),
    });
    console.log("6. POST /api/chat (cookie, no GEMINI_API_KEY) =>", chatRes.status, await chatRes.json());

    // 7. Logout clears cookie session
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: "POST",
      headers: { cookie: sessionCookie },
    });
    console.log("7. POST /api/auth/logout =>", logoutRes.status, await logoutRes.json());
  } finally {
    serverProc.kill("SIGTERM");
    await prisma.user.deleteMany({ where: { email: testEmail } });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase 5 live UI verification failed:", err);
  process.exit(1);
});
