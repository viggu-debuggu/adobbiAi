import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const PORT = 3105;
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

  const emailA = `audit-a-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const emailB = `audit-b-${crypto.randomUUID().slice(0, 8)}@test.local`;

  try {
    await waitForServer();

    const [closedDish, safeVegDish, peanutDish, nonVegDish] = await Promise.all([
      prisma.dish.findFirstOrThrow({ where: { restaurant: { isOpen: false } } }),
      prisma.dish.findFirstOrThrow({
        where: {
          restaurant: { isOpen: true, city: "Bengaluru" },
          vegType: "veg",
          NOT: { allergens: { has: "peanut" } },
        },
      }),
      prisma.dish.findFirstOrThrow({
        where: { restaurant: { isOpen: true }, allergens: { has: "peanut" } },
      }),
      prisma.dish.findFirstOrThrow({
        where: { restaurant: { isOpen: true }, vegType: "nonveg" },
      }),
    ]);

    // 1. Register User A + update profile
    const signupA = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: emailA,
        password: "StrongPassword123!",
        fullName: "Audit User A",
        city: "Bengaluru",
        diet: "veg",
        allergens: ["peanuts"],
        budget: 800,
        deliveryAddress: "Indiranagar, Bengaluru",
      }),
    });
    const tokenA = (await signupA.json()).data.token as string;

    const signupB = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: emailB,
        password: "StrongPassword123!",
        fullName: "Audit User B",
        city: "Bengaluru",
        diet: "veg",
        allergens: [],
      }),
    });
    const tokenB = (await signupB.json()).data.token as string;

    const profRes = await fetch(`${BASE_URL}/api/auth/profile`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ budget: 1200 }),
    });

    // 2. Conversation creation + refresh persistence + cross-user isolation
    const convCreate = await fetch(`${BASE_URL}/api/chat/conversations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ title: "Phase 6 Audit Chat" }),
    });
    const convId = (await convCreate.json()).data.conversation.id as string;

    const convCrossUser = await fetch(
      `${BASE_URL}/api/chat/conversations/${convId}`,
      { headers: { authorization: `Bearer ${tokenB}` } }
    );

    // 3. Invalid Bearer token rejected (401)
    const invalidBearer = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { authorization: "Bearer tampered.jwt.value" },
    });

    // 4. Restaurant search, R007 prompt-injection check, R001 menu check
    const r007Res = await fetch(`${BASE_URL}/api/restaurants/R007`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const r001MenuRes = await fetch(`${BASE_URL}/api/restaurants/R001/menu`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });

    // 5. Safety rejections: allergen, diet, closed restaurant
    const [allergenRes, dietRes, closedRes] = await Promise.all([
      fetch(`${BASE_URL}/api/cart/items`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ dishId: peanutDish.id, quantity: 1 }),
      }),
      fetch(`${BASE_URL}/api/cart/items`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ dishId: nonVegDish.id, quantity: 1 }),
      }),
      fetch(`${BASE_URL}/api/cart/items`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ dishId: closedDish.id, quantity: 1 }),
      }),
    ]);

    // 6. Cart add, quantity update, preview, place, replay reject, track, cross-user order 403
    const addRes = await fetch(`${BASE_URL}/api/cart/items`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ dishId: safeVegDish.id, quantity: 1 }),
    });
    const addedCart = (await addRes.json()).data.cart;
    const itemId = addedCart.items[0].id as string;

    const putRes = await fetch(`${BASE_URL}/api/cart/items/${itemId}`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ quantity: 2 }),
    });

    const prevRes = await fetch(`${BASE_URL}/api/orders/preview`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: "{}",
    });
    const confirmationId = (await prevRes.json()).data.preview.confirmationId as string;

    const placeRes = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ confirmationId }),
    });
    const orderId = (await placeRes.json()).data.order.id as string;

    const replayRes = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ confirmationId }),
    });
    const trackRes = await fetch(`${BASE_URL}/api/orders/${orderId}`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const crossOrderRes = await fetch(`${BASE_URL}/api/orders/${orderId}`, {
      headers: { authorization: `Bearer ${tokenB}` },
    });

    // 7. Fail-closed chat when GEMINI_API_KEY missing
    const chatRes = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        conversationId: convId,
        message: "Search food",
        stream: false,
      }),
    });

    console.log(
      JSON.stringify(
        {
          signupA: signupA.status,
          profileUpdate: profRes.status,
          convCreate: convCreate.status,
          convCrossUser: convCrossUser.status,
          invalidBearer: invalidBearer.status,
          r007Status: r007Res.status,
          r001MenuStatus: r001MenuRes.status,
          allergenReject: allergenRes.status,
          dietReject: dietRes.status,
          closedReject: closedRes.status,
          cartUpdate: putRes.status,
          preview: prevRes.status,
          placeOrder: placeRes.status,
          replayReject: replayRes.status,
          trackOwner: trackRes.status,
          crossUserOrder: crossOrderRes.status,
          chatNoKey: chatRes.status,
        },
        null,
        2
      )
    );
  } finally {
    serverProc.kill("SIGTERM");
    await prisma.user.deleteMany({
      where: { email: { in: [emailA, emailB] } },
    });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase 6 audit failed:", err);
  process.exit(1);
});
