import fs from "node:fs";
import path from "node:path";
import { NutritionStatus, Prisma } from "@prisma/client";
import { prisma } from "./db";
import {
  estimateIndianDishNutrition,
  type RecipeNutritionEstimate,
} from "./nutrition-providers/indian-recipe-estimator";
import { UsdaFoodDataClient } from "./nutrition-providers/usda-fdc";

export interface EnrichmentReport {
  timestamp: string;
  usdaApiConfigured: boolean;
  totalDishes: number;
  processedDishes: number;
  verifiedPreserved: number;
  resumedSkipped: number;
  newlyEstimated: number;
  newlyMarkedUnavailable: number;
  errorCount: number;
  errors: Array<{ dishId: string; dishName: string; message: string }>;
  catalogTotals: {
    verified: number;
    estimated: number;
    unavailable: number;
    unlinked: number;
    manualReviewRequired: number;
    coveragePercent: number;
  };
  verifiedNutritionRecords: number;
  estimatedNutritionRecords: number;
  dishesRequiringManualReview: number;
  dishesWithoutSufficientInfo: number;
  estimationMethods: Record<string, number>;
}

export interface BulkEnrichOptions {
  batchSize?: number;
  forceRefreshEstimates?: boolean;
  dishIds?: string[];
  usdaClient?: UsdaFoodDataClient;
  reportPath?: string;
}

function toDec(v: number | null | undefined): Prisma.Decimal | null {
  if (v === null || v === undefined) return null;
  return new Prisma.Decimal(v.toFixed(2));
}

/**
 * Repeatable, resumable, batched nutrition enrichment for seeded catalog dishes.
 * - Preserves VERIFIED records unconditionally.
 * - Caches per-dish-name recipe/USDA calculations across identical dish names.
 * - Logs failures safely without aborting the batch.
 */
export async function runBulkNutritionEnrichment(
  options: BulkEnrichOptions = {}
): Promise<EnrichmentReport> {
  const batchSize = Math.max(25, options.batchSize ?? 200);
  const forceRefresh = Boolean(options.forceRefreshEstimates);
  const usdaClient = options.usdaClient ?? new UsdaFoodDataClient();

  const whereClause = options.dishIds
    ? { id: { in: options.dishIds } }
    : undefined;

  const totalDishes = await prisma.dish.count({ where: whereClause });
  let verifiedPreserved = 0;
  let resumedSkipped = 0;
  let newlyEstimated = 0;
  let newlyMarkedUnavailable = 0;
  let processedDishes = 0;
  const errors: EnrichmentReport["errors"] = [];

  // Cache recipe/USDA calculation per exact dish name across restaurants
  const recipeResultCache = new Map<string, RecipeNutritionEstimate>();

  let cursorId: string | undefined;

  while (true) {
    const batch = await prisma.dish.findMany({
      where: whereClause,
      take: batchSize,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      orderBy: { id: "asc" },
      include: {
        nutrition: {
          select: {
            dishId: true,
            verificationStatus: true,
          },
        },
      },
    });

    if (batch.length === 0) break;
    cursorId = batch[batch.length - 1].id;

    for (const dish of batch) {
      processedDishes += 1;

      if (dish.nutrition?.verificationStatus === "VERIFIED") {
        verifiedPreserved += 1;
        continue;
      }

      if (dish.nutrition && !forceRefresh) {
        resumedSkipped += 1;
        continue;
      }

      try {
        let estimate = recipeResultCache.get(dish.name);
        if (!estimate) {
          estimate = await estimateIndianDishNutrition(dish.name, usdaClient);
          recipeResultCache.set(dish.name, estimate);
        }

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

        await prisma.dishNutrition.upsert({
          where: { dishId: dish.id },
          update: payload,
          create: {
            dishId: dish.id,
            ...payload,
          },
        });

        if (estimate.verificationStatus === "ESTIMATED") {
          newlyEstimated += 1;
        } else {
          newlyMarkedUnavailable += 1;
        }
      } catch (err) {
        errors.push({
          dishId: dish.id,
          dishName: dish.name,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const [verified, estimated, unavailable, manualReviewRequired, methodGroups] =
    await Promise.all([
      prisma.dishNutrition.count({ where: { verificationStatus: "VERIFIED" } }),
      prisma.dishNutrition.count({ where: { verificationStatus: "ESTIMATED" } }),
      prisma.dishNutrition.count({
        where: { verificationStatus: "UNAVAILABLE" },
      }),
      prisma.dishNutrition.count({ where: { requiresManualReview: true } }),
      prisma.dishNutrition.groupBy({
        by: ["estimationMethod"],
        _count: { _all: true },
      }),
    ]);

  const allDishesCount = await prisma.dish.count();
  const totalNutritionCount = verified + estimated + unavailable;
  const unlinked = Math.max(0, allDishesCount - totalNutritionCount);
  const estimationMethods: Record<string, number> = {};
  for (const g of methodGroups) {
    estimationMethods[g.estimationMethod ?? "UNSPECIFIED"] = g._count._all;
  }

  const coveragePercent =
    allDishesCount > 0
      ? Math.round(((verified + estimated) / allDishesCount) * 1000) / 10
      : 0;

  const report: EnrichmentReport = {
    timestamp: new Date().toISOString(),
    usdaApiConfigured: usdaClient.isConfigured(),
    totalDishes,
    processedDishes,
    verifiedPreserved,
    resumedSkipped,
    newlyEstimated,
    newlyMarkedUnavailable,
    errorCount: errors.length,
    errors,
    catalogTotals: {
      verified,
      estimated,
      unavailable,
      unlinked,
      manualReviewRequired,
      coveragePercent,
    },
    verifiedNutritionRecords: verified,
    estimatedNutritionRecords: estimated,
    dishesRequiringManualReview: manualReviewRequired,
    dishesWithoutSufficientInfo: unavailable + unlinked,
    estimationMethods,
  };

  if (options.reportPath) {
    fs.mkdirSync(path.dirname(options.reportPath), { recursive: true });
    fs.writeFileSync(options.reportPath, JSON.stringify(report, null, 2));
  }

  return report;
}
