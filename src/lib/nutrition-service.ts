import { Prisma } from "@prisma/client";
import { DietPreference, UpsertNutritionSchema } from "@twiggy/shared";
import type { AuthenticatedUser } from "./auth";
import { ensureCatalogNutritionPopulatedIfSparse } from "./city-dish-coverage";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { DomainError } from "./errors";
import {
  classifyDishMealTypes,
  type DishMealType,
} from "./nutrition-providers/indian-recipe-estimator";
import { validateDishSafetyForUser } from "./safety";

export type NutritionVerificationStatus =
  | "VERIFIED"
  | "ESTIMATED"
  | "UNAVAILABLE";

type DecimalLike = Prisma.Decimal | number | string | null | undefined;

function toNum(v: DecimalLike): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

function toDec(v: number | null | undefined): Prisma.Decimal | null {
  if (v === null || v === undefined) return null;
  return new Prisma.Decimal(v.toFixed(2));
}

export interface FormattedDishNutrition {
  available: boolean;
  isVerified: boolean;
  isEstimated: boolean;
  verificationStatus: NutritionVerificationStatus;
  label: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  saturatedFatG: number | null;
  fiberG: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
  servingSize: string | null;
  servingSizeGrams: number | null;
  servingUnit: string;
  measurementUnit: string;
  ingredients: string[];
  source: string | null;
  dataSource: string | null;
  sourceReference: string | null;
  estimationMethod: string | null;
  updatedAt: string | null;
  lastUpdatedAt: string | null;
}

export interface NutritionTotals {
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  saturatedFatG: number | null;
  fiberG: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
}

export interface NutritionAggregateSummary {
  completeness: "COMPLETE" | "PARTIAL" | "UNAVAILABLE";
  isComplete: boolean;
  hasEstimatedValues: boolean;
  statusLabel: string;
  coveredDishCount: number;
  totalDishCount: number;
  coveredItemCount: number;
  totalItemCount: number;
  missingDishes: string[];
  totals: NutritionTotals;
  disclaimer: string;
}

export interface RawDishNutritionInput {
  caloriesKcal?: DecimalLike;
  calories?: DecimalLike;
  proteinGrams?: DecimalLike;
  proteinG?: DecimalLike;
  carbohydrateGrams?: DecimalLike;
  carbsG?: DecimalLike;
  fatGrams?: DecimalLike;
  fatG?: DecimalLike;
  saturatedFatGrams?: DecimalLike;
  saturatedFatG?: DecimalLike;
  fiberGrams?: DecimalLike;
  fiberG?: DecimalLike;
  sugarGrams?: DecimalLike;
  sugarG?: DecimalLike;
  sodiumMg?: DecimalLike;
  servingSize?: DecimalLike;
  servingUnit?: string | null;
  servingLabel?: string | null;
  measurementUnit?: string | null;
  ingredients?: string[];
  isVerified?: boolean;
  verificationStatus?: NutritionVerificationStatus | null;
  dataSource?: string | null;
  source?: string | null;
  sourceReference?: string | null;
  estimationMethod?: string | null;
  lastUpdatedAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

export function formatDishNutrition(
  row?: RawDishNutritionInput | null
): FormattedDishNutrition {
  if (!row) {
    return {
      available: false,
      isVerified: false,
      isEstimated: false,
      verificationStatus: "UNAVAILABLE",
      label: "Nutrition information unavailable.",
      calories: null,
      proteinG: null,
      carbsG: null,
      fatG: null,
      saturatedFatG: null,
      fiberG: null,
      sugarG: null,
      sodiumMg: null,
      servingSize: null,
      servingSizeGrams: null,
      servingUnit: "g",
      measurementUnit: "per serving",
      ingredients: [],
      source: null,
      dataSource: null,
      sourceReference: null,
      estimationMethod: null,
      updatedAt: null,
      lastUpdatedAt: null,
    };
  }

  const effectiveStatus: NutritionVerificationStatus =
    row.verificationStatus ?? (row.isVerified ? "VERIFIED" : "UNAVAILABLE");

  const calories = toNum(row.caloriesKcal ?? row.calories);
  const proteinG = toNum(row.proteinGrams ?? row.proteinG);
  const carbsG = toNum(row.carbohydrateGrams ?? row.carbsG);
  const fatG = toNum(row.fatGrams ?? row.fatG);
  const saturatedFatG = toNum(row.saturatedFatGrams ?? row.saturatedFatG);
  const fiberG = toNum(row.fiberGrams ?? row.fiberG);
  const sugarG = toNum(row.sugarGrams ?? row.sugarG);
  const sodiumMg = toNum(row.sodiumMg);

  const rawServingSizeNumeric =
    typeof row.servingSize === "number" ||
    (row.servingSize && typeof row.servingSize === "object") ||
    (typeof row.servingSize === "string" && /^\d+(\.\d+)?$/.test(row.servingSize.trim()))
      ? toNum(row.servingSize)
      : null;

  const servingUnit = row.servingUnit ?? row.measurementUnit ?? "g";
  const servingLabel =
    row.servingLabel ??
    (typeof row.servingSize === "string" && !/^\d+(\.\d+)?$/.test(row.servingSize.trim())
      ? row.servingSize
      : rawServingSizeNumeric != null
        ? `${rawServingSizeNumeric}${servingUnit}`
        : null);

  const dataSource = row.dataSource ?? row.source ?? null;
  const rawDate = row.lastUpdatedAt ?? row.updatedAt ?? null;
  const updatedIso =
    rawDate instanceof Date ? rawDate.toISOString() : (rawDate ?? null);

  const hasAnyMetric =
    calories != null ||
    proteinG != null ||
    carbsG != null ||
    fatG != null ||
    saturatedFatG != null ||
    fiberG != null ||
    sugarG != null ||
    sodiumMg != null;

  if (effectiveStatus === "UNAVAILABLE" || !hasAnyMetric) {
    return {
      available: false,
      isVerified: false,
      isEstimated: false,
      verificationStatus: "UNAVAILABLE",
      label: "Nutrition information unavailable.",
      calories: null,
      proteinG: null,
      carbsG: null,
      fatG: null,
      saturatedFatG: null,
      fiberG: null,
      sugarG: null,
      sodiumMg: null,
      servingSize: null,
      servingSizeGrams: null,
      servingUnit,
      measurementUnit: row.measurementUnit ?? servingUnit,
      ingredients: row.ingredients ?? [],
      source: dataSource,
      dataSource,
      sourceReference: row.sourceReference ?? null,
      estimationMethod: row.estimationMethod ?? null,
      updatedAt: updatedIso,
      lastUpdatedAt: updatedIso,
    };
  }

  const isVerified = effectiveStatus === "VERIFIED";
  const isEstimated = effectiveStatus === "ESTIMATED";

  return {
    available: true,
    isVerified,
    isEstimated,
    verificationStatus: effectiveStatus,
    label: isVerified
      ? dataSource
        ? `Verified (${dataSource})`
        : "Verified nutritional data"
      : dataSource
        ? `Estimated (${dataSource})`
        : "Estimated nutritional data",
    calories,
    proteinG,
    carbsG,
    fatG,
    saturatedFatG,
    fiberG,
    sugarG,
    sodiumMg,
    servingSize: servingLabel,
    servingSizeGrams: rawServingSizeNumeric,
    servingUnit,
    measurementUnit: row.measurementUnit ?? servingUnit,
    ingredients: row.ingredients ?? [],
    source: dataSource,
    dataSource,
    sourceReference: row.sourceReference ?? null,
    estimationMethod: row.estimationMethod ?? null,
    updatedAt: updatedIso,
    lastUpdatedAt: updatedIso,
  };
}

function roundNutrient(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Deterministically aggregates per-serving nutrition across ordered/cart quantities.
 * Strictly marks partial or estimated totals rather than presenting incomplete numbers as complete.
 */
export function aggregateCartOrOrderNutrition(
  lines: Array<{
    dishName: string;
    quantity: number;
    nutrition: FormattedDishNutrition;
  }>
): NutritionAggregateSummary {
  const disclaimer =
    "Nutrition totals equal per-serving values × quantity. Missing or estimated records are explicitly disclosed; not medical advice.";

  if (lines.length === 0) {
    return {
      completeness: "UNAVAILABLE",
      isComplete: false,
      hasEstimatedValues: false,
      statusLabel: "Nutrition information unavailable.",
      coveredDishCount: 0,
      totalDishCount: 0,
      coveredItemCount: 0,
      totalItemCount: 0,
      missingDishes: [],
      totals: {
        calories: null,
        proteinG: null,
        carbsG: null,
        fatG: null,
        saturatedFatG: null,
        fiberG: null,
        sugarG: null,
        sodiumMg: null,
      },
      disclaimer,
    };
  }

  let coveredDishCount = 0;
  let coveredItemCount = 0;
  let totalItemCount = 0;
  let hasEstimatedValues = false;
  const missingDishes: string[] = [];

  const sumAccumulator = {
    calories: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    saturatedFatG: 0,
    fiberG: 0,
    sugarG: 0,
    sodiumMg: 0,
  };
  const hasField = {
    calories: false,
    proteinG: false,
    carbsG: false,
    fatG: false,
    saturatedFatG: false,
    fiberG: false,
    sugarG: false,
    sodiumMg: false,
  };

  for (const line of lines) {
    const qty = Math.max(0, line.quantity);
    totalItemCount += qty;
    if (!line.nutrition.available) {
      missingDishes.push(line.dishName);
      continue;
    }

    coveredDishCount += 1;
    coveredItemCount += qty;
    if (line.nutrition.isEstimated) {
      hasEstimatedValues = true;
    }

    const n = line.nutrition;
    if (n.calories != null) {
      hasField.calories = true;
      sumAccumulator.calories += n.calories * qty;
    }
    if (n.proteinG != null) {
      hasField.proteinG = true;
      sumAccumulator.proteinG += n.proteinG * qty;
    }
    if (n.carbsG != null) {
      hasField.carbsG = true;
      sumAccumulator.carbsG += n.carbsG * qty;
    }
    if (n.fatG != null) {
      hasField.fatG = true;
      sumAccumulator.fatG += n.fatG * qty;
    }
    if (n.saturatedFatG != null) {
      hasField.saturatedFatG = true;
      sumAccumulator.saturatedFatG += n.saturatedFatG * qty;
    }
    if (n.fiberG != null) {
      hasField.fiberG = true;
      sumAccumulator.fiberG += n.fiberG * qty;
    }
    if (n.sugarG != null) {
      hasField.sugarG = true;
      sumAccumulator.sugarG += n.sugarG * qty;
    }
    if (n.sodiumMg != null) {
      hasField.sodiumMg = true;
      sumAccumulator.sodiumMg += n.sodiumMg * qty;
    }
  }

  const totalDishCount = lines.length;
  const completeness: NutritionAggregateSummary["completeness"] =
    coveredDishCount === 0
      ? "UNAVAILABLE"
      : coveredDishCount === totalDishCount
        ? "COMPLETE"
        : "PARTIAL";

  const isComplete = completeness === "COMPLETE";

  const statusLabel =
    completeness === "UNAVAILABLE"
      ? "Nutrition information unavailable."
      : completeness === "PARTIAL"
        ? `Incomplete nutrition total (${coveredDishCount} of ${totalDishCount} dishes have data; missing: ${missingDishes.join(", ")})`
        : hasEstimatedValues
          ? "Complete order coverage (includes estimated nutrition values)"
          : "Complete verified nutrition totals";

  return {
    completeness,
    isComplete,
    hasEstimatedValues,
    statusLabel,
    coveredDishCount,
    totalDishCount,
    coveredItemCount,
    totalItemCount,
    missingDishes,
    totals: {
      calories: hasField.calories ? Math.round(sumAccumulator.calories) : null,
      proteinG: hasField.proteinG ? roundNutrient(sumAccumulator.proteinG) : null,
      carbsG: hasField.carbsG ? roundNutrient(sumAccumulator.carbsG) : null,
      fatG: hasField.fatG ? roundNutrient(sumAccumulator.fatG) : null,
      saturatedFatG: hasField.saturatedFatG
        ? roundNutrient(sumAccumulator.saturatedFatG)
        : null,
      fiberG: hasField.fiberG ? roundNutrient(sumAccumulator.fiberG) : null,
      sugarG: hasField.sugarG ? roundNutrient(sumAccumulator.sugarG) : null,
      sodiumMg: hasField.sodiumMg ? roundNutrient(sumAccumulator.sodiumMg) : null,
    },
    disclaimer,
  };
}

export async function upsertVerifiedDishNutrition(rawInput: unknown) {
  const parsed = UpsertNutritionSchema.parse(rawInput);

  const dish = await prisma.dish.findUnique({ where: { id: parsed.dishId } });
  if (!dish) {
    throw new DomainError(
      "DISH_NOT_FOUND",
      `Dish '${parsed.dishId}' not found`,
      404
    );
  }

  const effectiveStatus: NutritionVerificationStatus =
    parsed.verificationStatus ??
    (parsed.isVerified ? "VERIFIED" : "UNAVAILABLE");
  const isVerifiedBool = effectiveStatus === "VERIFIED";

  const existing = await prisma.dishNutrition.findUnique({
    where: { dishId: dish.id },
    select: { verificationStatus: true },
  });

  // Never overwrite a VERIFIED record with an ESTIMATED/UNAVAILABLE enrichment automatically
  if (
    existing?.verificationStatus === "VERIFIED" &&
    effectiveStatus !== "VERIFIED"
  ) {
    const preserved = await prisma.dishNutrition.findUniqueOrThrow({
      where: { dishId: dish.id },
    });
    return formatDishNutrition(preserved);
  }

  const caloriesVal = parsed.caloriesKcal ?? parsed.calories ?? null;
  const proteinVal = parsed.proteinGrams ?? parsed.proteinG ?? null;
  const carbsVal = parsed.carbohydrateGrams ?? parsed.carbsG ?? null;
  const fatVal = parsed.fatGrams ?? parsed.fatG ?? null;
  const satFatVal = parsed.saturatedFatGrams ?? parsed.saturatedFatG ?? null;
  const fiberVal = parsed.fiberGrams ?? parsed.fiberG ?? null;
  const sugarVal = parsed.sugarGrams ?? parsed.sugarG ?? null;

  let servingNum: number | null = parsed.servingSizeGrams ?? null;
  let servingLabel: string | null = parsed.servingLabel ?? null;
  if (typeof parsed.servingSize === "number") {
    servingNum = parsed.servingSize;
  } else if (typeof parsed.servingSize === "string") {
    servingLabel = servingLabel ?? parsed.servingSize;
    const m = parsed.servingSize.match(/(\d+(?:\.\d+)?)\s*(?:g|ml)\b/i);
    if (m && servingNum == null) servingNum = Number(m[1]);
  }

  const dataSourceVal = parsed.dataSource ?? parsed.source ?? null;

  const payload = {
    caloriesKcal: toDec(caloriesVal),
    proteinGrams: toDec(proteinVal),
    carbohydrateGrams: toDec(carbsVal),
    fatGrams: toDec(fatVal),
    saturatedFatGrams: toDec(satFatVal),
    fiberGrams: toDec(fiberVal),
    sugarGrams: toDec(sugarVal),
    sodiumMg: toDec(parsed.sodiumMg ?? null),
    servingSize: toDec(servingNum),
    servingUnit: parsed.servingUnit ?? parsed.measurementUnit ?? "g",
    servingLabel,
    ingredients: parsed.ingredients ?? [],
    isVerified: isVerifiedBool,
    verificationStatus: effectiveStatus,
    dataSource: dataSourceVal,
    sourceReference: parsed.sourceReference ?? null,
    estimationMethod:
      parsed.estimationMethod ??
      (isVerifiedBool ? "ADMIN_VERIFIED" : "RECIPE_INGREDIENT_COMPOSITION_V1"),
  };

  const saved = await prisma.dishNutrition.upsert({
    where: { dishId: dish.id },
    update: payload,
    create: {
      dishId: dish.id,
      ...payload,
    },
  });

  return formatDishNutrition(saved);
}

export interface NutritionSearchFilters {
  verifiedOnly?: boolean;
  minCalories?: number;
  maxCalories?: number;
  minProteinG?: number;
  maxCarbsG?: number;
  maxFatG?: number;
  minFiberG?: number;
  maxSodiumMg?: number;
  maxPrice?: number;
  dietFilter?: DietPreference | "all";
  allowOrderDietSwitch?: boolean;
  mealType?: DishMealType;
  restaurantId?: string;
  restaurantQuery?: string;
  city?: string;
  query?: string;
  limit?: number;
}

/**
 * Queries real dishes with optional verified/estimated nutrition filtering.
 * Strictly preserves user dietary & allergen restrictions and never invents nutrition figures.
 */
export async function searchNutritionAwareDishes(
  user: AuthenticatedUser,
  filters: NutritionSearchFilters = {}
) {
  await ensureCatalogNutritionPopulatedIfSparse();

  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  const city = filters.city ?? user.profile?.defaultCity ?? "Bengaluru";

  const requestedDiet = filters.dietFilter;
  const effectiveDiet: DietPreference =
    filters.allowOrderDietSwitch && requestedDiet
      ? requestedDiet === "all"
        ? "nonveg"
        : requestedDiet
      : userDiet;

  const hasNutrientConstraint =
    Boolean(filters.verifiedOnly) ||
    filters.minCalories != null ||
    filters.maxCalories != null ||
    filters.minProteinG != null ||
    filters.maxCarbsG != null ||
    filters.maxFatG != null ||
    filters.minFiberG != null ||
    filters.maxSodiumMg != null;

  const nutritionWhere = hasNutrientConstraint
    ? {
        verificationStatus: filters.verifiedOnly
          ? ("VERIFIED" as const)
          : { in: ["VERIFIED" as const, "ESTIMATED" as const] },
        ...(filters.minCalories != null || filters.maxCalories != null
          ? {
              caloriesKcal: {
                ...(filters.minCalories != null ? { gte: filters.minCalories } : {}),
                ...(filters.maxCalories != null ? { lte: filters.maxCalories } : {}),
              },
            }
          : {}),
        ...(filters.minProteinG != null
          ? { proteinGrams: { gte: filters.minProteinG } }
          : {}),
        ...(filters.maxCarbsG != null
          ? { carbohydrateGrams: { lte: filters.maxCarbsG } }
          : {}),
        ...(filters.maxFatG != null
          ? { fatGrams: { lte: filters.maxFatG } }
          : {}),
        ...(filters.minFiberG != null
          ? { fiberGrams: { gte: filters.minFiberG } }
          : {}),
        ...(filters.maxSodiumMg != null
          ? { sodiumMg: { lte: filters.maxSodiumMg } }
          : {}),
      }
    : undefined;

  const vegTypeClause =
    effectiveDiet === "veg"
      ? { vegType: "veg" as const }
      : effectiveDiet === "jain"
        ? { vegType: "veg" as const, jainFriendly: true }
        : effectiveDiet === "eggetarian"
          ? { vegType: { in: ["veg" as const, "egg" as const] } }
          : requestedDiet === "nonveg"
            ? { vegType: { in: ["egg" as const, "nonveg" as const] } }
            : {};

  const [verifiedTotalCount, estimatedTotalCount, rawDishes] =
    await Promise.all([
      prisma.dishNutrition.count({ where: { verificationStatus: "VERIFIED" } }),
      prisma.dishNutrition.count({ where: { verificationStatus: "ESTIMATED" } }),
      prisma.dish.findMany({
        where: {
          restaurant: {
            isOpen: true,
            city,
            ...(filters.restaurantId ? { id: filters.restaurantId } : {}),
            ...(filters.restaurantQuery
              ? {
                  name: {
                    contains: filters.restaurantQuery.trim(),
                    mode: "insensitive",
                  },
                }
              : {}),
          },
          ...vegTypeClause,
          ...(filters.maxPrice != null ? { price: { lte: filters.maxPrice } } : {}),
          ...(filters.query
            ? { name: { contains: filters.query.trim(), mode: "insensitive" } }
            : {}),
          ...(nutritionWhere ? { nutrition: nutritionWhere } : {}),
        },
        include: {
          restaurant: true,
          nutrition: true,
        },
        orderBy:
          filters.minProteinG != null && filters.maxCalories == null
            ? [{ nutrition: { proteinGrams: "desc" } }, { rating: "desc" }]
            : filters.maxCalories != null && filters.minProteinG == null
              ? [{ nutrition: { caloriesKcal: "asc" } }, { rating: "desc" }]
              : [{ rating: "desc" }],
        take: 120,
      }),
    ]);

  const safeDishes = rawDishes
    .filter((d) => {
      if (
        !validateDishSafetyForUser(d, d.restaurant, {
          diet: effectiveDiet,
          allergens: userAllergens,
        }).valid
      ) {
        return false;
      }

      if (filters.mealType) {
        const types = classifyDishMealTypes(d.name);
        if (!types.includes(filters.mealType)) return false;
      }

      if (hasNutrientConstraint) {
        const formatted = formatDishNutrition(d.nutrition);
        if (!formatted.available) return false;
        if (filters.minCalories != null && (formatted.calories == null || formatted.calories < filters.minCalories)) return false;
        if (filters.maxCalories != null && (formatted.calories == null || formatted.calories > filters.maxCalories)) return false;
        if (filters.minProteinG != null && (formatted.proteinG == null || formatted.proteinG < filters.minProteinG)) return false;
        if (filters.maxCarbsG != null && (formatted.carbsG == null || formatted.carbsG > filters.maxCarbsG)) return false;
        if (filters.maxFatG != null && (formatted.fatG == null || formatted.fatG > filters.maxFatG)) return false;
        if (filters.minFiberG != null && (formatted.fiberG == null || formatted.fiberG < filters.minFiberG)) return false;
        if (filters.maxSodiumMg != null && (formatted.sodiumMg == null || formatted.sodiumMg > filters.maxSodiumMg)) return false;
      }

      return true;
    })
    .slice(0, filters.limit ?? 15)
    .map((d) => ({
      dishId: d.id,
      name: d.name,
      restaurantId: d.restaurantId,
      restaurantName: d.restaurant.name,
      restaurantCity: d.restaurant.city,
      cuisine: d.restaurant.cuisine,
      price: d.price,
      prepMinutes: d.prepMinutes,
      spiceLevel: d.spiceLevel,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      allergens: d.allergens,
      mealTypes: classifyDishMealTypes(d.name),
      imageUrl: resolveDishImageUrl(d.name, d.imageUrl),
      nutrition: formatDishNutrition(d.nutrition),
    }));

  return {
    city,
    effectiveDiet,
    verifiedDishesInCatalog: verifiedTotalCount,
    estimatedDishesInCatalog: estimatedTotalCount,
    disclaimer:
      "Nutrition values come from USDA FoodData Central or documented ingredient/category compositions when available. Never medically endorsed or claimed exact restaurant nutrition.",
    dishes: safeDishes,
  };
}
