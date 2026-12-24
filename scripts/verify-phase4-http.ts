import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const PORT = 3103;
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

  const userIds: string[] = [];

  try {
    await waitForServer();

    const evalA = await fetch(`${BASE_URL}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanuts"],
        city: "Bengaluru",
        budget: 500,
      }),
    });
    const tokenA = (await evalA.json()).token as string;
    const meA = await (
      await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { authorization: `Bearer ${tokenA}` },
      })
    ).json();
    userIds.push(meA.data.user.id);

    const evalB = await fetch(`${BASE_URL}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru" }),
    });
    const tokenB = (await evalB.json()).token as string;
    const meB = await (
      await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { authorization: `Bearer ${tokenB}` },
      })
    ).json();
    userIds.push(meB.data.user.id);

    // 1. Create conversation
    const createConvRes = await fetch(`${BASE_URL}/api/chat/conversations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ title: "Phase 4 HTTP Probe" }),
    });
    const createConvBody = await createConvRes.json();
    const convId = createConvBody.data.conversation.id as string;
    console.log("1. POST /api/chat/conversations =>", createConvRes.status, {
      id: convId,
      title: createConvBody.data.conversation.title,
    });

    // 2. List & get own conversation
    const listRes = await fetch(`${BASE_URL}/api/chat/conversations`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const listBody = await listRes.json();
    console.log("2. GET /api/chat/conversations =>", listRes.status, {
      count: listBody.data.conversations.length,
    });

    // 3. Cross-user conversation ownership blocked
    const crossGet = await fetch(
      `${BASE_URL}/api/chat/conversations/${convId}`,
      { headers: { authorization: `Bearer ${tokenB}` } }
    );
    console.log(
      "3. Cross-user GET /api/chat/conversations/:id =>",
      crossGet.status,
      await crossGet.json()
    );

    // 4. POST /api/chat without GEMINI_API_KEY fails closed without fabricating
    const chatRes = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        conversationId: convId,
        message: "Find spicy vegetarian food under 300",
        stream: false,
      }),
    });
    console.log("4. POST /api/chat (no GEMINI_API_KEY) =>", chatRes.status, await chatRes.json());

    // 5. Owner deletes conversation
    const delRes = await fetch(
      `${BASE_URL}/api/chat/conversations/${convId}`,
      {
        method: "DELETE",
        headers: { authorization: `Bearer ${tokenA}` },
      }
    );
    console.log("5. DELETE /api/chat/conversations/:id =>", delRes.status, await delRes.json());
  } finally {
    serverProc.kill("SIGTERM");
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Phase 4 HTTP verification failed:", err);
  process.exit(1);
});
