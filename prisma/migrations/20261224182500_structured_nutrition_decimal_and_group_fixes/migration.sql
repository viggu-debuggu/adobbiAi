-- DropIndex
DROP INDEX "group_participants_groupOrderId_idx";

-- Clear pre-existing non-verified mock rows before altering nutrient columns to DECIMAL(10,2)
DELETE FROM "dish_nutritions" WHERE "verificationStatus" <> 'VERIFIED';

-- AlterTable
ALTER TABLE "dish_nutritions" DROP COLUMN "calories",
DROP COLUMN "carbsG",
DROP COLUMN "fatG",
DROP COLUMN "fiberG",
DROP COLUMN "measurementUnit",
DROP COLUMN "proteinG",
DROP COLUMN "saturatedFatG",
DROP COLUMN "source",
DROP COLUMN "sugarG",
DROP COLUMN "updatedAt",
ADD COLUMN     "caloriesKcal" DECIMAL(10,2),
ADD COLUMN     "carbohydrateGrams" DECIMAL(10,2),
ADD COLUMN     "dataSource" TEXT,
ADD COLUMN     "estimationMethod" TEXT,
ADD COLUMN     "fatGrams" DECIMAL(10,2),
ADD COLUMN     "fiberGrams" DECIMAL(10,2),
ADD COLUMN     "lastUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "proteinGrams" DECIMAL(10,2),
ADD COLUMN     "saturatedFatGrams" DECIMAL(10,2),
ADD COLUMN     "servingLabel" TEXT,
ADD COLUMN     "servingUnit" TEXT NOT NULL DEFAULT 'g',
ADD COLUMN     "sourceReference" TEXT,
ADD COLUMN     "sugarGrams" DECIMAL(10,2),
ALTER COLUMN "sodiumMg" SET DATA TYPE DECIMAL(10,2),
DROP COLUMN "servingSize",
ADD COLUMN     "servingSize" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "group_order_items" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "group_participants" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "isParticipating" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "dish_nutritions_dataSource_idx" ON "dish_nutritions"("dataSource");

-- CreateIndex
CREATE UNIQUE INDEX "group_order_items_groupOrderId_participantId_dishId_key" ON "group_order_items"("groupOrderId", "participantId", "dishId");

-- CreateIndex
CREATE INDEX "group_participants_groupOrderId_isActive_idx" ON "group_participants"("groupOrderId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "group_participants_groupOrderId_userId_key" ON "group_participants"("groupOrderId", "userId");
