import { PrismaClient } from "@prisma/client";

function resolveDatabaseUrl(): string | undefined {
  const raw = process.env.DATA_DATABASE_URL_POOLED || process.env.DATABASE_URL;
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (!u.searchParams.has("connection_limit")) u.searchParams.set("connection_limit", "20");
    if (!u.searchParams.has("pool_timeout")) u.searchParams.set("pool_timeout", "30");
    return u.toString();
  } catch {
    return raw;
  }
}


const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Reuses a single PrismaClient instance across warm serverless invocations
 * and local dev reloads. Production hosts should pair this with a pooled
 * PostgreSQL connection string (e.g., Neon pooler or PgBouncer).
 */
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(resolveDatabaseUrl() ? { datasources: { db: { url: resolveDatabaseUrl() } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    transactionOptions: { maxWait: 10000, timeout: 20000 },
  });

globalForPrisma.prisma = prisma;
