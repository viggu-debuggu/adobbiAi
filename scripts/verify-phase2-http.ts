import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const PORT = 3101;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const prisma = new PrismaClient();

async function waitForServer(timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out waiting for Next.js server");
}

async function main() {
  const serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  const createdUserIds: string[] = [];

  try {
    await waitForServer();

    const [closedDish, safeHydVegDish, peanutDish] = await Promise.all([
      prisma.dish.findFirst({
        where: { restaurant: { isOpen: false } },
      }),
      prisma.dish.findFirst({
        where: {
          restaurant: { isOpen: true, city: "Hyderabad" },
          vegType: "veg",
          NOT: { allergens: { has: "peanut" } },
        },
      }),
      prisma.dish.findFirst({
        where: {
          restaurant: { isOpen: true },
          allergens: { has: "peanut" },
        },
      }),
    ]);

    if (!closedDish || !safeHydVegDish || !peanutDish) {
      throw new Error("Missing expected DB fixtures");
    }

    // A. POST /api/eval/token
    const evalRes = await fetch(`${BASE_URL}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanuts"],
        city: "Hyderabad",
        budget: 500,
      }),
    });
    const evalBody = await evalRes.json();
    console.log("A. POST /api/eval/token =>", evalRes.status, {
      hasToken: typeof evalBody.token === "string",
    });

    const tokenA = evalBody.token as string;

    const mcpAuthRes = await fetch(`${BASE_URL}/mcp`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    console.log("   GET /mcp (Bearer) =>", mcpAuthRes.status, await mcpAuthRes.json());

    // B. GET /api/auth/me
    const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const meBody = await meRes.json();
    createdUserIds.push(meBody.data.user.id);
    console.log("B. GET /api/auth/me =>", meRes.status, {
      id: meBody.data.user.id,
      diet: meBody.data.user.diet,
      allergens: meBody.data.user.allergens,
      city: meBody.data.user.city,
    });

    // C. GET /api/restaurants
    const restRes = await fetch(
      `${BASE_URL}/api/restaurants?city=Hyderabad&open_only=true&limit=2`,
      { headers: { authorization: `Bearer ${tokenA}` } }
    );
    const restBody = await restRes.json();
    console.log("C. GET /api/restaurants =>", restRes.status, {
      count: restBody.data.count,
      first: {
        id: restBody.data.restaurants[0]?.id,
        name: restBody.data.restaurants[0]?.name,
        estimatedEtaMinutes: restBody.data.restaurants[0]?.estimatedEtaMinutes,
      },
    });

    // D. POST /api/cart/items + GET /api/cart
    const addSafeRes = await fetch(`${BASE_URL}/api/cart/items`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ dishId: safeHydVegDish.id, quantity: 1 }),
    });
    const cartGetRes = await fetch(`${BASE_URL}/api/cart`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const cartBody = await cartGetRes.json();
    console.log("D. GET /api/cart =>", addSafeRes.status, cartGetRes.status, {
      restaurantId: cartBody.data.cart.restaurant?.id,
      itemCount: cartBody.data.cart.itemCount,
      subtotal: cartBody.data.cart.subtotal,
      taxes: cartBody.data.cart.taxes,
      deliveryFee: cartBody.data.cart.deliveryFee,
      total: cartBody.data.cart.total,
      etaMinutes: cartBody.data.cart.etaMinutes,
    });

    const itemIdA = cartBody.data.cart.items[0].id as string;

    // E. Unsafe dish rejected
    const unsafeRes = await fetch(`${BASE_URL}/api/cart/items`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        dishId: peanutDish.id,
        quantity: 1,
        replaceCart: true,
      }),
    });
    console.log("E. Unsafe dish rejected =>", unsafeRes.status, await unsafeRes.json());

    // F. Another user's cart isolation & forbidden cross-user item access
    const evalResB = await fetch(`${BASE_URL}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: [],
        city: "Hyderabad",
      }),
    });
    const tokenB = (await evalResB.json()).token as string;
    const meB = await (
      await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { authorization: `Bearer ${tokenB}` },
      })
    ).json();
    createdUserIds.push(meB.data.user.id);

    const cartB = await (
      await fetch(`${BASE_URL}/api/cart`, {
        headers: { authorization: `Bearer ${tokenB}` },
      })
    ).json();
    const hijackRes = await fetch(`${BASE_URL}/api/cart/items/${itemIdA}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${tokenB}` },
    });
    console.log("F. Cross-user cart isolation =>", {
      userBCartItems: cartB.data.cart.items.length,
      crossUserDeleteStatus: hijackRes.status,
      crossUserDeleteBody: await hijackRes.json(),
    });

    // G. Closed restaurant rejected
    const closedRes = await fetch(`${BASE_URL}/api/cart/items`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenB}`,
      },
      body: JSON.stringify({ dishId: closedDish.id, quantity: 1 }),
    });
    console.log("G. Closed restaurant rejected =>", closedRes.status, await closedRes.json());
  } finally {
    serverProc.kill("SIGTERM");
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
