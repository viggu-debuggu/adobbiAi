import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { EXACT_MCP_TOOL_NAMES } from "@twiggy/shared";
import { createTwiggyMcpServer } from "@twiggy/mcp";

describe("Twiggy MCP server workspace contract", () => {
  it("registers strictly the exact 8 required MCP tools", async () => {
    const noop = async () => ({});
    const server = createTwiggyMcpServer({
      search_restaurants: noop,
      get_menu: noop,
      add_to_cart: noop,
      view_cart: noop,
      preview_order: noop,
      place_order: noop,
      track_order: noop,
      cancel_order: noop,
    });

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({
      name: "twiggy-contract-test",
      version: "0.1.0",
    });

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const result = await client.listTools();
    const registeredNames = result.tools.map((t) => t.name);

    expect(registeredNames).toHaveLength(8);
    expect(registeredNames).toEqual([...EXACT_MCP_TOOL_NAMES]);

    await client.close();
    await server.close();
  });
});
