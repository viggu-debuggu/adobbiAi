import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createTwiggyMcpServer, TwiggyMcpHandlers } from "./server";

export async function startStdioMcpServer(handlers: TwiggyMcpHandlers) {
  const server = createTwiggyMcpServer(handlers);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

const unconfiguredHandler = async () => {
  throw new Error(
    "MCP Commerce handlers require an authenticated runtime binding (configured in Phase 4)."
  );
};

if (
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("stdio.ts")
) {
  startStdioMcpServer({
    search_restaurants: unconfiguredHandler,
    get_menu: unconfiguredHandler,
    add_to_cart: unconfiguredHandler,
    view_cart: unconfiguredHandler,
    preview_order: unconfiguredHandler,
    place_order: unconfiguredHandler,
    track_order: unconfiguredHandler,
    cancel_order: unconfiguredHandler,
  }).catch((err) => {
    console.error("Failed to start Twiggy MCP stdio server:", err);
    process.exit(1);
  });
}
