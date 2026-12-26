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
    transactionOptions: { maxWait: 10000, timeout: 20000 },
  });

globalForPrisma.prisma = prisma;
