-- Group Ordering: invitation links, independent participant dietary preferences, demo payment tracking, and finalized group cart link

CREATE TYPE "GroupPaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

ALTER TABLE "carts" ADD COLUMN "groupOrderId" TEXT;
CREATE INDEX "carts_groupOrderId_idx" ON "carts"("groupOrderId");

ALTER TABLE "group_orders"
  ADD COLUMN "inviteCode" TEXT,
  ADD COLUMN "allowCrossDiet" BOOLEAN NOT NULL DEFAULT true;

UPDATE "group_orders"
SET "inviteCode" = 'GRP-' || UPPER(SUBSTRING(MD5("id") FROM 1 FOR 10))
WHERE "inviteCode" IS NULL;

ALTER TABLE "group_orders" ALTER COLUMN "inviteCode" SET NOT NULL;
CREATE UNIQUE INDEX "group_orders_inviteCode_key" ON "group_orders"("inviteCode");

ALTER TABLE "group_participants"
  ADD COLUMN "dietPreference" "DietPreference",
  ADD COLUMN "paymentStatus" "GroupPaymentStatus" NOT NULL DEFAULT 'PENDING';

CREATE TABLE "group_payments" (
  "id" TEXT NOT NULL,
  "groupOrderId" TEXT NOT NULL,
  "participantId" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "status" "GroupPaymentStatus" NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'DEMO_PROVIDER',
  "transactionRef" TEXT NOT NULL,
  "isDemo" BOOLEAN NOT NULL DEFAULT true,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "group_payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "group_payments_transactionRef_key" ON "group_payments"("transactionRef");
CREATE INDEX "group_payments_groupOrderId_status_idx" ON "group_payments"("groupOrderId", "status");
CREATE INDEX "group_payments_participantId_createdAt_idx" ON "group_payments"("participantId", "createdAt");

ALTER TABLE "group_payments"
  ADD CONSTRAINT "group_payments_groupOrderId_fkey"
  FOREIGN KEY ("groupOrderId") REFERENCES "group_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "group_payments"
  ADD CONSTRAINT "group_payments_participantId_fkey"
  FOREIGN KEY ("participantId") REFERENCES "group_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
