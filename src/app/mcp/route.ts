import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createTwiggyMcpServer } from "@twiggy/mcp";
import { verifyAccessToken, loadAuthenticatedUserById } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { createAuthenticatedMcpHandlers } from "@/mcp/handlers";

export const dynamic = "force-dynamic";

interface McpSessionEntry {
  userId: string;
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  lastSeenAt: number;
}

const SESSION_IDLE_TTL_MS = 30 * 60 * 1000;

const globalForMcp = globalThis as unknown as {
  mcpSessions?: Map<string, McpSessionEntry>;
};

function getSessionStore(): Map<string, McpSessionEntry> {
  if (!globalForMcp.mcpSessions) {
    globalForMcp.mcpSessions = new Map<string, McpSessionEntry>();
  }
  return globalForMcp.mcpSessions;
}

function pruneExpiredSessions(store: Map<string, McpSessionEntry>) {
  const cutoff = Date.now() - SESSION_IDLE_TTL_MS;
  for (const [sessionId, entry] of store.entries()) {
    if (entry.lastSeenAt < cutoff) {
      store.delete(sessionId);
      entry.transport.close().catch(() => {});
      entry.server.close().catch(() => {});
    }
  }
}

function jsonRpcError(
  httpStatus: number,
  code: number,
  message: string
): NextResponse {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: { code, message },
      id: null,
    },
    { status: httpStatus }
  );
}

/**
 * Extracts and verifies the strict Authorization: Bearer <TOKEN> header.
 * Never logs bearer tokens.
 */
async function authenticateMcpRequest(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    throw new DomainError(
      "UNAUTHORIZED",
      "Authorization: Bearer TOKEN header is required",
      401
    );
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new DomainError(
      "UNAUTHORIZED",
      "Authorization: Bearer TOKEN header is empty",
      401
    );
  }
  const claims = await verifyAccessToken(token);
  return loadAuthenticatedUserById(claims.sub);
}

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    const user = await authenticateMcpRequest(request);
    userId = user.id;
  } catch (error) {
    const message =
      error instanceof DomainError
        ? error.message
        : "Authentication failed";
    return jsonRpcError(401, -32001, message);
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return jsonRpcError(400, -32700, "Parse error: invalid JSON payload");
  }

  if (
    parsedBody === null ||
    (typeof parsedBody !== "object" && !Array.isArray(parsedBody))
  ) {
    return jsonRpcError(400, -32600, "Invalid Request: expected JSON-RPC object");
  }

  const sessions = getSessionStore();
  pruneExpiredSessions(sessions);

  const sessionId = request.headers.get("mcp-session-id");

  if (sessionId) {
    const existing = sessions.get(sessionId);
    if (!existing) {
      return jsonRpcError(404, -32000, "Session not found or expired");
    }
    if (existing.userId !== userId) {
      return jsonRpcError(
        403,
        -32003,
        "Forbidden: MCP session belongs to a different user"
      );
    }
    existing.lastSeenAt = Date.now();
    return existing.transport.handleRequest(request, { parsedBody });
  }

  const isInit = Array.isArray(parsedBody)
    ? parsedBody.some((msg) => isInitializeRequest(msg))
    : isInitializeRequest(parsedBody);

  if (!isInit) {
    return jsonRpcError(
      400,
      -32000,
      "Bad Request: Mcp-Session-Id header is required for non-initialize requests"
    );
  }

  const server = createTwiggyMcpServer(createAuthenticatedMcpHandlers(userId));
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
    enableJsonResponse: true,
    onsessioninitialized: (sid) => {
      sessions.set(sid, {
        userId,
        server,
        transport,
        lastSeenAt: Date.now(),
      });
    },
    onsessionclosed: (sid) => {
      sessions.delete(sid);
      server.close().catch(() => {});
    },
  });

  transport.onclose = () => {
    const sid = transport.sessionId;
    if (sid) sessions.delete(sid);
    server.close().catch(() => {});
  };

  request.signal.addEventListener("abort", () => {
    // Disconnected request stream handled safely without leaking state
  });

  await server.connect(transport);
  return transport.handleRequest(request, { parsedBody });
}

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    const user = await authenticateMcpRequest(request);
    userId = user.id;
  } catch (error) {
    const message =
      error instanceof DomainError
        ? error.message
        : "Authentication failed";
    return jsonRpcError(401, -32001, message);
  }

  const sessions = getSessionStore();
  pruneExpiredSessions(sessions);

  const sessionId = request.headers.get("mcp-session-id");
  if (!sessionId) {
    return jsonRpcError(
      400,
      -32000,
      "Bad Request: Mcp-Session-Id header is required for GET stream"
    );
  }

  const existing = sessions.get(sessionId);
  if (!existing) {
    return jsonRpcError(404, -32000, "Session not found or expired");
  }
  if (existing.userId !== userId) {
    return jsonRpcError(
      403,
      -32003,
      "Forbidden: MCP session belongs to a different user"
    );
  }

  existing.lastSeenAt = Date.now();
  return existing.transport.handleRequest(request);
}

export async function DELETE(request: NextRequest) {
  let userId: string;
  try {
    const user = await authenticateMcpRequest(request);
    userId = user.id;
  } catch (error) {
    const message =
      error instanceof DomainError
        ? error.message
        : "Authentication failed";
    return jsonRpcError(401, -32001, message);
  }

  const sessions = getSessionStore();
  pruneExpiredSessions(sessions);

  const sessionId = request.headers.get("mcp-session-id");
  if (!sessionId) {
    return jsonRpcError(
      400,
      -32000,
      "Bad Request: Mcp-Session-Id header is required for DELETE"
    );
  }

  const existing = sessions.get(sessionId);
  if (!existing) {
    return jsonRpcError(404, -32000, "Session not found or expired");
  }
  if (existing.userId !== userId) {
    return jsonRpcError(
      403,
      -32003,
      "Forbidden: MCP session belongs to a different user"
    );
  }

  return existing.transport.handleRequest(request);
}
