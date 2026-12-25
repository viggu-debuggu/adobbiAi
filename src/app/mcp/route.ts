import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createTwiggyMcpServer } from "@twiggy/mcp";
import { loadAuthenticatedUserById, verifyAccessToken } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { createAuthenticatedMcpHandlers } from "@/mcp/handlers";
import {
  closePersistentMcpSession,
  createPersistentMcpSession,
  evictWarmMcpTransportIfMatches,
  maybePruneExpiredMcpSessions,
  resolveMcpTransportForSession,
  setWarmMcpTransport,
  verifyAndTouchMcpSession,
} from "@/mcp/session-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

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
 * Never logs or persists bearer tokens.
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

function extractInitializeMeta(parsedBody: unknown): {
  protocolVersion: string;
  clientName: string | null;
  clientVersion: string | null;
  capabilitiesJson: unknown;
} {
  const initMsg = Array.isArray(parsedBody)
    ? parsedBody.find((msg) => isInitializeRequest(msg))
    : isInitializeRequest(parsedBody)
      ? parsedBody
      : null;

  const params =
    initMsg &&
    typeof initMsg === "object" &&
    "params" in initMsg &&
    initMsg.params &&
    typeof initMsg.params === "object"
      ? (initMsg.params as Record<string, unknown>)
      : {};

  const clientInfo =
    params.clientInfo && typeof params.clientInfo === "object"
      ? (params.clientInfo as Record<string, unknown>)
      : {};

  return {
    protocolVersion:
      typeof params.protocolVersion === "string" && params.protocolVersion.trim()
        ? params.protocolVersion
        : "2025-03-26",
    clientName: typeof clientInfo.name === "string" ? clientInfo.name : null,
    clientVersion:
      typeof clientInfo.version === "string" ? clientInfo.version : null,
    capabilitiesJson:
      params.capabilities && typeof params.capabilities === "object"
        ? params.capabilities
        : {},
  };
}

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    const user = await authenticateMcpRequest(request);
    userId = user.id;
  } catch (error) {
    const message =
      error instanceof DomainError ? error.message : "Authentication failed";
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
    return jsonRpcError(
      400,
      -32600,
      "Invalid Request: expected JSON-RPC object"
    );
  }

  await maybePruneExpiredMcpSessions();

  const sessionId = request.headers.get("mcp-session-id");

  if (sessionId) {
    const check = await verifyAndTouchMcpSession(sessionId, userId, {
      touch: true,
    });
    if (!check.ok) {
      return jsonRpcError(check.status, check.code, check.message);
    }

    const { transport } = await resolveMcpTransportForSession(check.session);
    return transport.handleRequest(request, { parsedBody });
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

  const initMeta = extractInitializeMeta(parsedBody);
  const server = createTwiggyMcpServer(createAuthenticatedMcpHandlers(userId));
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
    enableJsonResponse: true,
    onsessioninitialized: async (sid) => {
      await createPersistentMcpSession({
        id: sid,
        userId,
        ...initMeta,
      });
      setWarmMcpTransport(sid, {
        userId,
        server,
        transport,
        cachedAt: Date.now(),
      });
    },
    onsessionclosed: async (sid) => {
      await closePersistentMcpSession(sid, userId);
    },
  });

  transport.onclose = () => {
    const sid = transport.sessionId;
    if (sid) {
      evictWarmMcpTransportIfMatches(sid, transport);
    }
    server.close().catch(() => {});
  };

  request.signal.addEventListener("abort", () => {
    // Disconnected request stream handled safely without deleting persistent DB session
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
      error instanceof DomainError ? error.message : "Authentication failed";
    return jsonRpcError(401, -32001, message);
  }

  await maybePruneExpiredMcpSessions();

  const sessionId = request.headers.get("mcp-session-id");
  if (!sessionId) {
    return jsonRpcError(
      400,
      -32000,
      "Bad Request: Mcp-Session-Id header is required for GET stream"
    );
  }

  const check = await verifyAndTouchMcpSession(sessionId, userId, {
    touch: true,
  });
  if (!check.ok) {
    return jsonRpcError(check.status, check.code, check.message);
  }

  const { transport } = await resolveMcpTransportForSession(check.session);
  return transport.handleRequest(request);
}

export async function DELETE(request: NextRequest) {
  let userId: string;
  try {
    const user = await authenticateMcpRequest(request);
    userId = user.id;
  } catch (error) {
    const message =
      error instanceof DomainError ? error.message : "Authentication failed";
    return jsonRpcError(401, -32001, message);
  }

  await maybePruneExpiredMcpSessions();

  const sessionId = request.headers.get("mcp-session-id");
  if (!sessionId) {
    return jsonRpcError(
      400,
      -32000,
      "Bad Request: Mcp-Session-Id header is required for DELETE"
    );
  }

  const check = await verifyAndTouchMcpSession(sessionId, userId, {
    touch: false,
  });
  if (!check.ok) {
    return jsonRpcError(check.status, check.code, check.message);
  }

  const { transport } = await resolveMcpTransportForSession(check.session);
  return transport.handleRequest(request);
}
