-- Add optional daily nutrition goals & timezone to user preferences
ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "dailyCalorieGoal" INTEGER,
  ADD COLUMN IF NOT EXISTS "dailyProteinGoal" INTEGER,
  ADD COLUMN IF NOT EXISTS "dailyCarbsGoal" INTEGER,
  ADD COLUMN IF NOT EXISTS "dailyFatGoal" INTEGER,
  ADD COLUMN IF NOT EXISTS "dailyFiberGoal" INTEGER,
  ADD COLUMN IF NOT EXISTS "dailySodiumGoal" INTEGER,
  ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- Add internal nutrition confidence, manual review flagging, and meal type tags
ALTER TABLE "dish_nutritions"
  ADD COLUMN IF NOT EXISTS "confidenceLevel" TEXT NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN IF NOT EXISTS "confidenceScore" DECIMAL(3, 2),
  ADD COLUMN IF NOT EXISTS "requiresManualReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mealTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS "dish_nutritions_requiresManualReview_idx" ON "dish_nutritions"("requiresManualReview");

-- Manual outside meal logs for Today's Nutrition Tracker
CREATE TABLE IF NOT EXISTS "daily_meal_logs" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "mealName" TEXT NOT NULL,
  "mealType" TEXT,
  "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "servingSize" TEXT,
  "caloriesKcal" DECIMAL(10, 2),
  "proteinGrams" DECIMAL(10, 2),
  "carbohydrateGrams" DECIMAL(10, 2),
  "fatGrams" DECIMAL(10, 2),
  "saturatedFatGrams" DECIMAL(10, 2),
  "fiberGrams" DECIMAL(10, 2),
  "sugarGrams" DECIMAL(10, 2),
  "sodiumMg" DECIMAL(10, 2),
  "sourceType" TEXT NOT NULL DEFAULT 'MANUAL',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "daily_meal_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "daily_meal_logs_userId_consumedAt_idx" ON "daily_meal_logs"("userId", "consumedAt");

ALTER TABLE "daily_meal_logs"
  DROP CONSTRAINT IF EXISTS "daily_meal_logs_userId_fkey";

ALTER TABLE "daily_meal_logs"
  ADD CONSTRAINT "daily_meal_logs_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
