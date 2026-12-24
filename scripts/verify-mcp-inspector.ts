import { execFile, spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import { PrismaClient } from "@prisma/client";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");
const inspectorBin = path.resolve(
  process.cwd(),
  "node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js"
);

const PORT = 3102;
const BASE_URL = `http://localhost:${PORT}`;
const MCP_URL = `${BASE_URL}/mcp`;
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

async function runInspector(
  args: string[],
  token?: string
): Promise<{ stdout: string; stderr: string }> {
  const cliArgs = [
    inspectorBin,
    "--cli",
    MCP_URL,
    "--transport",
    "http",
    ...(token ? ["--header", `Authorization: Bearer ${token}`] : []),
    "-q",
    ...args,
  ];
  return execFileAsync(process.execPath, cliArgs, {
    maxBuffer: 4 * 1024 * 1024,
  });
}

function extractToolPayload(inspectorStdout: string) {
  const parsed = JSON.parse(inspectorStdout);
  const textBlock = parsed.content?.find(
    (c: { type: string; text?: string }) => c.type === "text"
  );
  return textBlock?.text ? JSON.parse(textBlock.text) : parsed;
}

async function main() {
  const serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  let createdUserId: string | null = null;

  try {
    await waitForServer();

    // 1. Verify unauthenticated Inspector request is rejected
    let unauthFailed = false;
    try {
      await runInspector(["--method", "tools/list"]);
    } catch (err) {
      unauthFailed = true;
      const errMsg = err instanceof Error ? err.message : String(err);
      console.log("0. Unauthenticated MCP Inspector rejected:", errMsg.split("\n")[0]);
    }
    if (!unauthFailed) {
      throw new Error("Expected unauthenticated MCP Inspector call to fail");
    }

    // 2. Obtain real evaluation token
    const evalRes = await fetch(`${BASE_URL}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanuts"],
        city: "Hyderabad",
        budget: 1200,
      }),
    });
    const evalJson = await evalRes.json();
    const token = evalJson.token as string;
    const meJson = await (
      await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).json();
    createdUserId = meJson.data.user.id;

    // 3. Discover tools via MCP Inspector
    const listRes = await runInspector(["--method", "tools/list"], token);
    const listJson = JSON.parse(listRes.stdout);
    const toolNames = (listJson.tools as Array<{ name: string }>).map((t) => t.name);
    console.log("1. Inspector tools/list =>", toolNames);

    // 4. Execute #1 search_restaurants
    const searchArgs = { city: "Hyderabad", vegetarian: true, open_only: true, limit: 2 };
    const searchRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "search_restaurants",
        "--tool-args-json",
        JSON.stringify(searchArgs),
      ],
      token
    );
    const searchPayload = extractToolPayload(searchRes.stdout);
    const chosenRestaurantId = searchPayload.restaurants[0].restaurant_id as string;
    console.log("2. Inspector search_restaurants =>", {
      count: searchPayload.count,
      first: searchPayload.restaurants[0].restaurant_id,
    });

    // 5. Execute #2 get_menu
    const menuArgs = { restaurant_id: chosenRestaurantId, respect_profile: true };
    const menuRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "get_menu",
        "--tool-args-json",
        JSON.stringify(menuArgs),
      ],
      token
    );
    const menuPayload = extractToolPayload(menuRes.stdout);
    const chosenDishId = menuPayload.dishes[0].dish_id as string;
    console.log("3. Inspector get_menu =>", {
      restaurant: menuPayload.restaurant.restaurant_id,
      safeDishesReturned: menuPayload.dishes.length,
      firstDish: {
        dish_id: chosenDishId,
        name: menuPayload.dishes[0].name,
        price: menuPayload.dishes[0].price,
      },
    });

    // 6. Execute #3 add_to_cart
    const addArgs = { dish_id: chosenDishId, quantity: 1 };
    const addRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "add_to_cart",
        "--tool-args-json",
        JSON.stringify(addArgs),
      ],
      token
    );
    const addPayload = extractToolPayload(addRes.stdout);
    console.log("4. Inspector add_to_cart =>", {
      item_count: addPayload.item_count,
      final_amount: addPayload.final_amount,
    });

    // 7. Execute #4 view_cart
    const viewRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "view_cart",
        "--tool-args-json",
        "{}",
      ],
      token
    );
    const viewPayload = extractToolPayload(viewRes.stdout);
    console.log("5. Inspector view_cart =>", {
      restaurant: viewPayload.restaurant?.id,
      subtotal: viewPayload.subtotal,
      taxes: viewPayload.taxes,
      delivery_charges: viewPayload.delivery_charges,
      final_amount: viewPayload.final_amount,
    });

    // 8. Execute #5 preview_order
    const previewRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "preview_order",
        "--tool-args-json",
        "{}",
      ],
      token
    );
    const previewPayload = extractToolPayload(previewRes.stdout);
    console.log("6. Inspector preview_order =>", {
      confirmation_id: previewPayload.confirmation_id,
      final_amount: previewPayload.final_amount,
      expires_at: previewPayload.expires_at,
    });

    // 9. Execute #6 place_order
    const placeRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "place_order",
        "--tool-args-json",
        JSON.stringify({ confirmation_id: previewPayload.confirmation_id }),
      ],
      token
    );
    const placePayload = extractToolPayload(placeRes.stdout);
    console.log("7. Inspector place_order =>", {
      order_id: placePayload.order_id,
      order_number: placePayload.order_number,
      status: placePayload.status,
      final_amount: placePayload.final_amount,
    });

    // 10. Execute #7 track_order
    const trackRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "track_order",
        "--tool-args-json",
        JSON.stringify({ order_id: placePayload.order_id }),
      ],
      token
    );
    const trackPayload = extractToolPayload(trackRes.stdout);
    console.log("8. Inspector track_order =>", {
      order_id: trackPayload.order_id,
      status: trackPayload.status,
      historyCount: trackPayload.status_history.length,
    });

    // 11. Execute #8 cancel_order
    const cancelRes = await runInspector(
      [
        "--method",
        "tools/call",
        "--tool-name",
        "cancel_order",
        "--tool-args-json",
        JSON.stringify({
          order_id: placePayload.order_id,
          reason: "MCP Inspector verification",
        }),
      ],
      token
    );
    const cancelPayload = extractToolPayload(cancelRes.stdout);
    console.log("9. Inspector cancel_order =>", {
      order_id: cancelPayload.order_id,
      status: cancelPayload.status,
      cancelled_at: cancelPayload.cancelled_at,
    });
  } finally {
    serverProc.kill("SIGTERM");
    if (createdUserId) {
      await prisma.user.deleteMany({ where: { id: createdUserId } });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  const safeMsg = (err instanceof Error ? err.message : String(err)).replace(
    /Bearer\s+\S+/gi,
    "Bearer [REDACTED]"
  );
  console.error("MCP Inspector verification failed:", safeMsg);
  process.exit(1);
});
