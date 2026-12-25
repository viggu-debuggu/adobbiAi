-- CreateEnum
CREATE TYPE "NutritionStatus" AS ENUM ('VERIFIED', 'ESTIMATED', 'UNAVAILABLE');

-- AlterTable
ALTER TABLE "dish_nutritions" ADD COLUMN     "measurementUnit" TEXT NOT NULL DEFAULT 'per serving',
ADD COLUMN     "saturatedFatG" DOUBLE PRECISION,
ADD COLUMN     "verificationStatus" "NutritionStatus" NOT NULL DEFAULT 'UNAVAILABLE';

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "nutritionSnapshotJson" JSONB;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "nutritionSummaryJson" JSONB;

-- CreateIndex
CREATE INDEX "dish_nutritions_verificationStatus_idx" ON "dish_nutritions"("verificationStatus");
