-- CreateEnum
CREATE TYPE "FeedbackSentiment" AS ENUM ('LIKE', 'DISLIKE');

-- CreateEnum
CREATE TYPE "SplitMode" AS ENUM ('ITEM_BASED', 'EQUAL');

-- CreateEnum
CREATE TYPE "GroupOrderStatus" AS ENUM ('OPEN', 'FINALIZED', 'CANCELLED');

-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "tasteResetAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "dish_feedbacks" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dishId" TEXT NOT NULL,
    "sentiment" "FeedbackSentiment",
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dish_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dish_nutritions" (
    "id" TEXT NOT NULL,
    "dishId" TEXT NOT NULL,
    "calories" INTEGER,
    "proteinG" DOUBLE PRECISION,
    "carbsG" DOUBLE PRECISION,
    "fatG" DOUBLE PRECISION,
    "fiberG" DOUBLE PRECISION,
    "sugarG" DOUBLE PRECISION,
    "sodiumMg" DOUBLE PRECISION,
    "servingSize" TEXT,
    "ingredients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dish_nutritions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_orders" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "restaurantId" TEXT,
    "splitMode" "SplitMode" NOT NULL DEFAULT 'ITEM_BASED',
    "discountPaise" INTEGER NOT NULL DEFAULT 0,
    "status" "GroupOrderStatus" NOT NULL DEFAULT 'OPEN',
    "finalizedOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_participants" (
    "id" TEXT NOT NULL,
    "groupOrderId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "isOrganizer" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_order_items" (
    "id" TEXT NOT NULL,
    "groupOrderId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "dishId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dish_feedbacks_userId_isFavorite_idx" ON "dish_feedbacks"("userId", "isFavorite");

-- CreateIndex
CREATE UNIQUE INDEX "dish_feedbacks_userId_dishId_key" ON "dish_feedbacks"("userId", "dishId");

-- CreateIndex
CREATE UNIQUE INDEX "dish_nutritions_dishId_key" ON "dish_nutritions"("dishId");

-- CreateIndex
CREATE INDEX "dish_nutritions_isVerified_idx" ON "dish_nutritions"("isVerified");

-- CreateIndex
CREATE INDEX "group_orders_organizerId_status_idx" ON "group_orders"("organizerId", "status");

-- CreateIndex
CREATE INDEX "group_participants_groupOrderId_idx" ON "group_participants"("groupOrderId");

-- CreateIndex
CREATE INDEX "group_participants_userId_idx" ON "group_participants"("userId");

-- CreateIndex
CREATE INDEX "group_order_items_groupOrderId_idx" ON "group_order_items"("groupOrderId");

-- CreateIndex
CREATE INDEX "group_order_items_participantId_idx" ON "group_order_items"("participantId");

-- AddForeignKey
ALTER TABLE "dish_feedbacks" ADD CONSTRAINT "dish_feedbacks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_feedbacks" ADD CONSTRAINT "dish_feedbacks_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dish_nutritions" ADD CONSTRAINT "dish_nutritions_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_participants" ADD CONSTRAINT "group_participants_groupOrderId_fkey" FOREIGN KEY ("groupOrderId") REFERENCES "group_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_participants" ADD CONSTRAINT "group_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_groupOrderId_fkey" FOREIGN KEY ("groupOrderId") REFERENCES "group_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "group_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
