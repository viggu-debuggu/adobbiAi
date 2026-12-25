-- Add verified local food photograph path to catalog dishes without modifying IDs or dish metadata
ALTER TABLE "dishes" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;
