-- CreateTable
CREATE TABLE "mcp_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "protocolVersion" TEXT NOT NULL DEFAULT '2025-03-26',
    "clientName" TEXT,
    "clientVersion" TEXT,
    "capabilitiesJson" JSONB,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mcp_sessions_userId_closedAt_idx" ON "mcp_sessions"("userId", "closedAt");

-- CreateIndex
CREATE INDEX "mcp_sessions_expiresAt_idx" ON "mcp_sessions"("expiresAt");

-- AddForeignKey
ALTER TABLE "mcp_sessions" ADD CONSTRAINT "mcp_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
