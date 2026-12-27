import fs from "node:fs";
import path from "node:path";
import { NutritionStatus, Prisma, PrismaClient, VegType } from "@prisma/client";
import { resolveDishImageUrl } from "../src/lib/dish-images";
import type { RecipeNutritionEstimate } from "../src/lib/nutrition-providers/indian-recipe-estimator";
import {
  ALLERGEN_CATEGORIES,
  DishRecord,
  DishRecordSchema,
  IntentRecordSchema,
  RestaurantRecord,
  RestaurantRecordSchema,
} from "@twiggy/shared";

const prisma = new PrismaClient();

function parseCsvRows(rawCsv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < rawCsv.length; i++) {
    const ch = rawCsv[i];
    if (inQuotes) {
      if (ch === '"') {
        if (rawCsv[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (rawCsv[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

function parseCsvRestaurants(csvPath: string): RestaurantRecord[] {
  const rows = parseCsvRows(fs.readFileSync(csvPath, "utf-8"));
  const [header, ...dataRows] = rows;
  if (!header || header[0] !== "id") {
    throw new Error(`Invalid restaurants.csv header: ${header?.join(",")}`);
  }

  return dataRows.map((cols, index) => {
    const raw = {
      id: cols[0],
      name: cols[1],
      city: cols[2],
      cuisine: cols[3],
      description: cols[4] ?? "",
      lat: Number(cols[5]),
      lng: Number(cols[6]),
      rating: Number(cols[7]),
      open_hours: cols[8],
      is_open: cols[9]?.toLowerCase() === "true",
      price_band: Number(cols[10]),
    };
    const parsed = RestaurantRecordSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `restaurants.csv validation failed at row ${index + 2}: ${parsed.error.message}`
      );
    }
    return parsed.data;
  });
}

function parseCsvDishes(csvPath: string): DishRecord[] {
  const rows = parseCsvRows(fs.readFileSync(csvPath, "utf-8"));
  const [header, ...dataRows] = rows;
  if (!header || header[0] !== "id") {
    throw new Error(`Invalid dishes.csv header: ${header?.join(",")}`);
  }

  return dataRows.map((cols, index) => {
    const rawAllergens = (cols[6] ?? "")
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const raw = {
      id: cols[0],
      restaurant_id: cols[1],
      name: cols[2],
      veg_type: cols[3],
      jain_friendly: cols[4]?.toLowerCase() === "true",
      spice_level: Number(cols[5]),
      allergens: rawAllergens,
      price: Number(cols[7]),
      prep_minutes: Number(cols[8]),
      rating: Number(cols[9]),
    };
    const parsed = DishRecordSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `dishes.csv validation failed at row ${index + 2}: ${parsed.error.message}`
      );
    }
    return parsed.data;
  });
}

function loadAndValidateDataset(dataDir: string): {
  restaurants: RestaurantRecord[];
  dishes: DishRecord[];
  duplicateDishNameCount: number;
} {
  const rawRestaurantsJson: unknown[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf-8")
  );
  const rawDishesJson: unknown[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf-8")
  );
  const rawIntentsJson: unknown[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "intents.json"), "utf-8")
  );

  const jsonRestaurants = rawRestaurantsJson.map((item, idx) =>
    RestaurantRecordSchema.parse(item, {
      errorMap: (issue) => ({
        message: `restaurants.json[${idx}]: ${issue.message}`,
      }),
    })
  );
  const jsonDishes = rawDishesJson.map((item, idx) =>
    DishRecordSchema.parse(item, {
      errorMap: (issue) => ({
        message: `dishes.json[${idx}]: ${issue.message}`,
      }),
    })
  );
  rawIntentsJson.forEach((item, idx) =>
    IntentRecordSchema.parse(item, {
      errorMap: (issue) => ({
        message: `intents.json[${idx}]: ${issue.message}`,
      }),
    })
  );

  const csvRestaurants = parseCsvRestaurants(
    path.join(dataDir, "restaurants.csv")
  );
  const csvDishes = parseCsvDishes(path.join(dataDir, "dishes.csv"));

  if (jsonRestaurants.length !== csvRestaurants.length) {
    throw new Error(
      `Restaurant count mismatch JSON=${jsonRestaurants.length} CSV=${csvRestaurants.length}`
    );
  }
  if (jsonDishes.length !== csvDishes.length) {
    throw new Error(
      `Dish count mismatch JSON=${jsonDishes.length} CSV=${csvDishes.length}`
    );
  }

  for (let i = 0; i < jsonRestaurants.length; i++) {
    if (
      JSON.stringify(jsonRestaurants[i]) !== JSON.stringify(csvRestaurants[i])
    ) {
      throw new Error(
        `Restaurant JSON vs CSV mismatch for ${jsonRestaurants[i].id}`
      );
    }
  }

  for (let i = 0; i < jsonDishes.length; i++) {
    if (JSON.stringify(jsonDishes[i]) !== JSON.stringify(csvDishes[i])) {
      throw new Error(`Dish JSON vs CSV mismatch for ${jsonDishes[i].id}`);
    }
  }

  // Verify foreign-key integrity and track preserved duplicate dish names
  const restaurantIds = new Set(jsonRestaurants.map((r) => r.id));
  const seenNamePairs = new Set<string>();
  let duplicateDishNameCount = 0;
  const allergenSet = new Set<string>();

  for (const dish of jsonDishes) {
    if (!restaurantIds.has(dish.restaurant_id)) {
      throw new Error(
        `Orphan dish ${dish.id} references unknown restaurant ${dish.restaurant_id}`
      );
    }
    const pair = `${dish.restaurant_id}::${dish.name}`;
    if (seenNamePairs.has(pair)) {
      duplicateDishNameCount++;
    }
    seenNamePairs.add(pair);
    for (const allergen of dish.allergens) {
      allergenSet.add(allergen);
    }
  }

  for (const expectedAllergen of ALLERGEN_CATEGORIES) {
    if (!allergenSet.has(expectedAllergen)) {
      throw new Error(
        `Missing expected allergen category '${expectedAllergen}' in dataset`
      );
    }
  }

  return {
    restaurants: jsonRestaurants,
    dishes: jsonDishes,
    duplicateDishNameCount,
  };
}

export async function runDatasetImport(): Promise<{
  restaurants: number;
  dishes: number;
  duplicateDishNameCount: number;
}> {
  const dataDir = path.resolve(process.cwd(), "data");
  const { restaurants, dishes, duplicateDishNameCount } =
    loadAndValidateDataset(dataDir);

  const restaurantBatchSize = 50;
  for (let i = 0; i < restaurants.length; i += restaurantBatchSize) {
    const batch = restaurants.slice(i, i + restaurantBatchSize);
    await prisma.$transaction(
      batch.map((r) =>
        prisma.restaurant.upsert({
          where: { id: r.id },
          update: {
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
          },
          create: {
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
          },
        })
      )
    );
  }

  const batchSize = 100;
  for (let i = 0; i < dishes.length; i += batchSize) {
    const batch = dishes.slice(i, i + batchSize);
    await prisma.$transaction(
      batch.map((d) =>
        prisma.dish.upsert({
          where: { id: d.id },
          update: {
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type as VegType,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: d.allergens,
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
            imageUrl: resolveDishImageUrl(d.name),
          },
          create: {
            id: d.id,
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type as VegType,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: d.allergens,
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
            imageUrl: resolveDishImageUrl(d.name),
          },
        })
      )
    );
  }

  // Seed documented USDA SR Legacy / ICMR-NIN nutrition estimates for all dishes
  // without overwriting any administrator-verified nutrition rows.
  const nutritionPath = path.resolve(dataDir, "dish-nutrition.json");
  if (fs.existsSync(nutritionPath)) {
    const precomputed = JSON.parse(
      fs.readFileSync(nutritionPath, "utf-8")
    ) as Record<string, RecipeNutritionEstimate>;
    const existingVerified = new Set(
      (
        await prisma.dishNutrition.findMany({
          where: { verificationStatus: "VERIFIED" },
          select: { dishId: true },
        })
      ).map((r) => r.dishId)
    );
    const toDec = (v: number | null | undefined) =>
      v === null || v === undefined ? null : new Prisma.Decimal(v.toFixed(2));
    const nutrEntries = Object.entries(precomputed).filter(
      ([dishId]) => !existingVerified.has(dishId)
    );
    for (let i = 0; i < nutrEntries.length; i += batchSize) {
      const batch = nutrEntries.slice(i, i + batchSize);
      await prisma.$transaction(
        batch.map(([dishId, estimate]) => {
          const payload = {
            servingSize: toDec(estimate.servingSize),
            servingUnit: estimate.servingUnit,
            servingLabel: estimate.servingLabel,
            caloriesKcal: toDec(estimate.caloriesKcal),
            proteinGrams: toDec(estimate.proteinGrams),
            carbohydrateGrams: toDec(estimate.carbohydrateGrams),
            fatGrams: toDec(estimate.fatGrams),
            saturatedFatGrams: toDec(estimate.saturatedFatGrams),
            fiberGrams: toDec(estimate.fiberGrams),
            sugarGrams: toDec(estimate.sugarGrams),
            sodiumMg: toDec(estimate.sodiumMg),
            ingredients: estimate.ingredients,
            isVerified: false,
            verificationStatus:
              estimate.verificationStatus === "ESTIMATED"
                ? NutritionStatus.ESTIMATED
                : NutritionStatus.UNAVAILABLE,
            dataSource: estimate.dataSource,
            sourceReference: estimate.sourceReference,
            estimationMethod: estimate.estimationMethod,
            confidenceLevel: estimate.confidenceLevel,
            confidenceScore: toDec(estimate.confidenceScore),
            requiresManualReview: estimate.requiresManualReview,
            mealTypes: estimate.mealTypes,
          };
          return prisma.dishNutrition.upsert({
            where: { dishId },
            update: payload,
            create: { dishId, ...payload },
          });
        })
      );
    }
  }

  const [restaurantCount, dishCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
  ]);

  return {
    restaurants: restaurantCount,
    dishes: dishCount,
    duplicateDishNameCount,
  };
}

const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve("prisma/seed.ts");

if (isDirectExecution) {
  runDatasetImport()
    .then((summary) => {
      console.log(
        `Seed completed cleanly: ${summary.restaurants} restaurants, ${summary.dishes} dishes (${summary.duplicateDishNameCount} duplicate dish names within restaurants preserved).`
      );
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
