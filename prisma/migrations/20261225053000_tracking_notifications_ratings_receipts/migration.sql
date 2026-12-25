-- Live Order Tracking statuses, Group Notifications, Verified Dish/Restaurant Reviews, and Receipt Snapshots

ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'READY_FOR_PICKUP';

ALTER TABLE "orders" ADD COLUMN "receiptSnapshotJson" JSONB;
CREATE INDEX "group_orders_finalizedOrderId_idx" ON "group_orders"("finalizedOrderId");

CREATE TABLE "notifications" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "groupOrderId" TEXT,
  "orderId" TEXT,
  "orderStatus" "OrderStatus",
  "eventKey" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "isRead" BOOLEAN NOT NULL DEFAULT false,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notifications_eventKey_key" ON "notifications"("eventKey");
CREATE INDEX "notifications_userId_isRead_createdAt_idx" ON "notifications"("userId", "isRead", "createdAt");
CREATE INDEX "notifications_groupOrderId_createdAt_idx" ON "notifications"("groupOrderId", "createdAt");
CREATE INDEX "notifications_orderId_idx" ON "notifications"("orderId");

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "dish_reviews" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "dishId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "reviewText" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "dish_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "dish_reviews_orderId_userId_dishId_key" ON "dish_reviews"("orderId", "userId", "dishId");
CREATE INDEX "dish_reviews_dishId_createdAt_idx" ON "dish_reviews"("dishId", "createdAt");
CREATE INDEX "dish_reviews_restaurantId_createdAt_idx" ON "dish_reviews"("restaurantId", "createdAt");
CREATE INDEX "dish_reviews_userId_createdAt_idx" ON "dish_reviews"("userId", "createdAt");

ALTER TABLE "dish_reviews"
  ADD CONSTRAINT "dish_reviews_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "dish_reviews"
  ADD CONSTRAINT "dish_reviews_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "dish_reviews"
  ADD CONSTRAINT "dish_reviews_dishId_fkey"
  FOREIGN KEY ("dishId") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "dish_reviews"
  ADD CONSTRAINT "dish_reviews_restaurantId_fkey"
  FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "restaurant_reviews" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "overallRating" INTEGER NOT NULL,
  "foodQuality" INTEGER NOT NULL,
  "packaging" INTEGER NOT NULL,
  "deliveryExperience" INTEGER NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "restaurant_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "restaurant_reviews_orderId_userId_key" ON "restaurant_reviews"("orderId", "userId");
CREATE INDEX "restaurant_reviews_restaurantId_createdAt_idx" ON "restaurant_reviews"("restaurantId", "createdAt");
CREATE INDEX "restaurant_reviews_userId_createdAt_idx" ON "restaurant_reviews"("userId", "createdAt");

ALTER TABLE "restaurant_reviews"
  ADD CONSTRAINT "restaurant_reviews_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "restaurant_reviews"
  ADD CONSTRAINT "restaurant_reviews_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "restaurant_reviews"
  ADD CONSTRAINT "restaurant_reviews_restaurantId_fkey"
  FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
