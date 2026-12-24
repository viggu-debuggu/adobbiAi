import { Prisma } from "@prisma/client";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createTwiggyMcpServer } from "@twiggy/mcp";
import { prisma } from "@/lib/db";
import { createAuthenticatedMcpHandlers } from "@/mcp/handlers";

const DEFAULT_SESSION_IDLE_TTL_MINUTES = 30;
const PRUNE_INTERVAL_MS = 30_000;
const MAX_WARM_SESSIONS = 250;
const CLOSED_RETENTION_MS = 5 * 60 * 1000;

export interface WarmMcpSessionEntry {
  userId: string;
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  cachedAt: number;
}

export interface PersistentMcpSessionRecord {
  id: string;
  userId: string;
  protocolVersion: string;
  clientName: string | null;
  clientVersion: string | null;
  capabilitiesJson: unknown;
  lastSeenAt: Date;
  expiresAt: Date;
  closedAt: Date | null;
}

const globalForMcpWarm = globalThis as unknown as {
  mcpWarmSessions?: Map<string, WarmMcpSessionEntry>;
  mcpLastPruneAt?: number;
};

function getWarmStore(): Map<string, WarmMcpSessionEntry> {
  if (!globalForMcpWarm.mcpWarmSessions) {
    globalForMcpWarm.mcpWarmSessions = new Map<string, WarmMcpSessionEntry>();
  }
  return globalForMcpWarm.mcpWarmSessions;
}

export function getMcpSessionIdleTtlMs(): number {
  const raw = process.env.MCP_SESSION_TTL_MINUTES;
  if (raw !== undefined) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed * 60 * 1000);
    }
  }
  return DEFAULT_SESSION_IDLE_TTL_MINUTES * 60 * 1000;
}

function evictWarmEntry(sessionId: string) {
  const store = getWarmStore();
  const entry = store.get(sessionId);
  if (!entry) return;
  store.delete(sessionId);
  entry.transport.close().catch(() => {});
  entry.server.close().catch(() => {});
}

export function setWarmMcpTransport(
  sessionId: string,
  entry: WarmMcpSessionEntry
) {
  const store = getWarmStore();
  if (store.size >= MAX_WARM_SESSIONS && !store.has(sessionId)) {
    // Evict oldest warm entry locally without deleting its persistent DB session
    const oldestKey = store.keys().next().value;
    if (oldestKey) {
      evictWarmEntry(oldestKey);
    }
  }
  store.set(sessionId, entry);
}

/**
 * Clears ONLY process-local warm transport objects (simulating a cold worker or
 * separate instance receiving the next HTTP request) without touching PostgreSQL.
 */
export function clearWarmMcpSessionCache() {
  const store = getWarmStore();
  for (const [sessionId] of store.entries()) {
    evictWarmEntry(sessionId);
  }
}

export function getWarmMcpCacheSize(): number {
  return getWarmStore().size;
}

export function evictWarmMcpTransportIfMatches(
  sessionId: string,
  transport: WebStandardStreamableHTTPServerTransport
) {
  const store = getWarmStore();
  if (store.get(sessionId)?.transport === transport) {
    store.delete(sessionId);
  }
}

/**
 * Deletes expired sessions and stale closed tombstones from PostgreSQL and closes
 * any matching local warm transports.
 */
export async function pruneExpiredMcpSessions(now = new Date()): Promise<number> {
  const closedCutoff = new Date(now.getTime() - CLOSED_RETENTION_MS);

  const expiredRows = await prisma.mcpSession.findMany({
    where: {
      OR: [{ expiresAt: { lte: now } }, { closedAt: { lte: closedCutoff } }],
    },
    select: { id: true },
  });

  for (const row of expiredRows) {
    evictWarmEntry(row.id);
  }

  if (expiredRows.length === 0) {
    return 0;
  }

  const deleted = await prisma.mcpSession.deleteMany({
    where: {
      OR: [{ expiresAt: { lte: now } }, { closedAt: { lte: closedCutoff } }],
    },
  });

  return deleted.count;
}

export async function maybePruneExpiredMcpSessions(): Promise<void> {
  const nowMs = Date.now();
  if (
    globalForMcpWarm.mcpLastPruneAt &&
    nowMs - globalForMcpWarm.mcpLastPruneAt < PRUNE_INTERVAL_MS
  ) {
    return;
  }
  globalForMcpWarm.mcpLastPruneAt = nowMs;
  await pruneExpiredMcpSessions(new Date(nowMs)).catch(() => {});
}

export async function createPersistentMcpSession(params: {
  id: string;
  userId: string;
  protocolVersion: string;
  clientName?: string | null;
  clientVersion?: string | null;
  capabilitiesJson?: unknown;
}): Promise<PersistentMcpSessionRecord> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + getMcpSessionIdleTtlMs());

  return prisma.mcpSession.create({
    data: {
      id: params.id,
      userId: params.userId,
      protocolVersion: params.protocolVersion,
      clientName: params.clientName ?? null,
      clientVersion: params.clientVersion ?? null,
      capabilitiesJson:
        params.capabilitiesJson !== undefined
          ? (JSON.parse(
              JSON.stringify(params.capabilitiesJson)
            ) as Prisma.InputJsonValue)
          : undefined,
      lastSeenAt: now,
      expiresAt,
    },
  });
}

export async function verifyAndTouchMcpSession(
  sessionId: string,
  userId: string,
  options: { touch?: boolean } = {}
): Promise<
  | { ok: true; session: PersistentMcpSessionRecord }
  | { ok: false; status: 403 | 404; code: number; message: string }
> {
  const now = new Date();
  const row = await prisma.mcpSession.findUnique({
    where: { id: sessionId },
  });

  if (!row || row.closedAt !== null || row.expiresAt.getTime() <= now.getTime()) {
    evictWarmEntry(sessionId);
    if (row && row.expiresAt.getTime() <= now.getTime()) {
      await prisma.mcpSession
        .deleteMany({ where: { id: sessionId } })
        .catch(() => {});
    }
    return {
      ok: false,
      status: 404,
      code: -32000,
      message: "Session not found or expired",
    };
  }

  if (row.userId !== userId) {
    return {
      ok: false,
      status: 403,
      code: -32003,
      message: "Forbidden: MCP session belongs to a different user",
    };
  }

  if (options.touch !== false) {
    const nextExpiresAt = new Date(now.getTime() + getMcpSessionIdleTtlMs());
    const updated = await prisma.mcpSession.updateMany({
      where: {
        id: sessionId,
        userId,
        closedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        lastSeenAt: now,
        expiresAt: nextExpiresAt,
      },
    });
    if (updated.count === 0) {
      evictWarmEntry(sessionId);
      return {
        ok: false,
        status: 404,
        code: -32000,
        message: "Session not found or expired",
      };
    }
    return {
      ok: true,
      session: {
        ...row,
        lastSeenAt: now,
        expiresAt: nextExpiresAt,
      },
    };
  }

  return { ok: true, session: row };
}

export async function closePersistentMcpSession(
  sessionId: string,
  userId?: string
): Promise<boolean> {
  evictWarmEntry(sessionId);
  const res = await prisma.mcpSession.updateMany({
    where: {
      id: sessionId,
      ...(userId ? { userId } : {}),
      closedAt: null,
    },
    data: {
      closedAt: new Date(),
    },
  });
  return res.count > 0;
}

/**
 * Resolves a warm transport in the current process, or cleanly rehydrates an
 * initialized official SDK Server+Transport bound to the persisted session ID.
 */
export async function resolveMcpTransportForSession(
  session: PersistentMcpSessionRecord
): Promise<{
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  rehydrated: boolean;
}> {
  const store = getWarmStore();
  const warm = store.get(session.id);
  if (warm && warm.userId === session.userId) {
    return { server: warm.server, transport: warm.transport, rehydrated: false };
  }
  if (warm) {
    evictWarmEntry(session.id);
  }

  const server = createTwiggyMcpServer(
    createAuthenticatedMcpHandlers(session.userId)
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => session.id,
    enableJsonResponse: true,
    onsessionclosed: async (sid) => {
      await closePersistentMcpSession(sid, session.userId);
    },
  });

  // Note: closing local transport evicts ONLY process memory, preserving DB state
  transport.onclose = () => {
    const current = getWarmStore().get(session.id);
    if (current?.transport === transport) {
      getWarmStore().delete(session.id);
    }
    server.close().catch(() => {});
  };

  await server.connect(transport);

  // Re-establish protocol initialization state on this worker through the public SDK API
  const initRes = await transport.handleRequest(
    new Request("http://internal.mcp.local/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "__rehydrate__",
        method: "initialize",
        params: {
          protocolVersion: session.protocolVersion || "2025-03-26",
          capabilities:
            session.capabilitiesJson &&
            typeof session.capabilitiesJson === "object"
              ? session.capabilitiesJson
              : {},
          clientInfo: {
            name: session.clientName ?? "twiggy-rehydrated-client",
            version: session.clientVersion ?? "1.0.0",
          },
        },
      }),
    })
  );

  if (!initRes.ok) {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
    throw new Error(
      `Failed to rehydrate MCP transport session ${session.id}: HTTP ${initRes.status}`
    );
  }

  setWarmMcpTransport(session.id, {
    userId: session.userId,
    server,
    transport,
    cachedAt: Date.now(),
  });

  return { server, transport, rehydrated: true };
}
