import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DishRecordSchema,
  IntentRecordSchema,
  RestaurantRecordSchema,
} from "@twiggy/shared";
import { DISH_FALLBACK_IMAGE_URL, resolveDishImageUrl } from "@/lib/dish-images";

const dataDir = path.resolve(process.cwd(), "data");

describe("Official Twiggy Genie dataset invariants & Zod validation", () => {
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf-8")
  ) as unknown[];

  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf-8")
  ) as unknown[];

  const rawIntents = JSON.parse(
    fs.readFileSync(path.join(dataDir, "intents.json"), "utf-8")
  ) as unknown[];

  it("validates every restaurant, dish, and intent record with Zod", () => {
    const restaurants = rawRestaurants.map((r) => RestaurantRecordSchema.parse(r));
    const dishes = rawDishes.map((d) => DishRecordSchema.parse(d));
    const intents = rawIntents.map((i) => IntentRecordSchema.parse(i));

    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);
    expect(intents).toHaveLength(40);
  });

  it("preserves duplicate dish names within the same restaurant", () => {
    const dishes = rawDishes.map((d) => DishRecordSchema.parse(d));
    const seen = new Set<string>();
    let duplicateCount = 0;
    for (const d of dishes) {
      const key = `${d.restaurant_id}::${d.name}`;
      if (seen.has(key)) duplicateCount++;
      seen.add(key);
    }
    expect(duplicateCount).toBeGreaterThan(0);
  });

  it("contains only the 7 expected allergen categories", () => {
    const dishes = rawDishes.map((d) => DishRecordSchema.parse(d));
    const tokens = new Set<string>();
    for (const d of dishes) {
      for (const a of d.allergens) tokens.add(a);
    }
    expect([...tokens].sort()).toEqual([
      "dairy",
      "egg",
      "gluten",
      "peanut",
      "shellfish",
      "soy",
      "tree_nut",
    ]);
  });

  it("maps every dish to an existing local food photograph or verified fallback asset", () => {
    const dishes = rawDishes.map((d) => DishRecordSchema.parse(d));
    const publicDir = path.resolve(process.cwd(), "public");
    const verifiedDiskPaths = new Set<string>();
    let exactCount = 0;
    let fallbackCount = 0;

    for (const d of dishes) {
      const imageUrl = resolveDishImageUrl(d.name);
      const diskPath = path.join(publicDir, imageUrl.replace(/^\//, ""));
      if (!verifiedDiskPaths.has(diskPath)) {
        expect(fs.existsSync(diskPath)).toBe(true);
        expect(fs.statSync(diskPath).size).toBeGreaterThan(2000);
        verifiedDiskPaths.add(diskPath);
      }
      if (imageUrl === DISH_FALLBACK_IMAGE_URL) fallbackCount++;
      else exactCount++;
    }

    expect(exactCount).toBe(2869);
    expect(fallbackCount).toBe(131);
    expect(exactCount + fallbackCount).toBe(3000);
  });
});
