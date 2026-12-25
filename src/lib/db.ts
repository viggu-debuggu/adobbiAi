import { PrismaClient } from "@prisma/client";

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
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

globalForPrisma.prisma = prisma;
