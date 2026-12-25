import fs from "node:fs";
import path from "node:path";

/**
 * Per-100g nutrient density retrieved from USDA FoodData Central or documented reference tables.
 */
export interface NutrientPer100g {
  fdcId?: number;
  description: string;
  dataSource: string;
  sourceReference: string;
  caloriesKcal: number;
  proteinGrams: number;
  carbohydrateGrams: number;
  fatGrams: number;
  saturatedFatGrams: number;
  fiberGrams: number;
  sugarGrams: number;
  sodiumMg: number;
}

interface UsdaFoodNutrient {
  nutrientNumber?: string;
  nutrientName?: string;
  unitName?: string;
  value?: number;
  nutrient?: {
    number?: string;
    name?: string;
    unitName?: string;
  };
  amount?: number;
}

interface UsdaSearchFood {
  fdcId: number;
  description: string;
  dataType?: string;
  foodNutrients?: UsdaFoodNutrient[];
}

export interface UsdaClientOptions {
  apiKey?: string;
  cachePath?: string;
  minIntervalMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

function readNutrientValue(
  nutrients: UsdaFoodNutrient[],
  numbers: string[],
  fallbackNameRegex?: RegExp
): number {
  for (const n of nutrients) {
    const num = n.nutrientNumber ?? n.nutrient?.number ?? "";
    const val = n.value ?? n.amount;
    if (numbers.includes(num) && typeof val === "number" && Number.isFinite(val)) {
      return Math.max(0, Math.round(val * 100) / 100);
    }
  }
  if (fallbackNameRegex) {
    for (const n of nutrients) {
      const name = n.nutrientName ?? n.nutrient?.name ?? "";
      const val = n.value ?? n.amount;
      if (
        fallbackNameRegex.test(name) &&
        typeof val === "number" &&
        Number.isFinite(val)
      ) {
        return Math.max(0, Math.round(val * 100) / 100);
      }
    }
  }
  return 0;
}

/**
 * Rate-limited, caching client for the official USDA FoodData Central v1 REST API:
 * https://fdc.nal.usda.gov/api-guide.html
 */
export class UsdaFoodDataClient {
  private readonly apiKey: string | null;
  private readonly cachePath: string;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly fetchFn: typeof fetch;
  private cache: Record<string, NutrientPer100g> = {};
  private lastRequestAt = 0;

  constructor(options: UsdaClientOptions = {}) {
    this.apiKey = options.apiKey?.trim() || process.env.USDA_FDC_API_KEY?.trim() || null;
    this.cachePath =
      options.cachePath ??
      path.resolve(process.cwd(), "data", "cache", "usda-fdc-cache.json");
    this.minIntervalMs = options.minIntervalMs ?? 350;
    this.maxRetries = options.maxRetries ?? 3;
    this.fetchFn = options.fetchImpl ?? fetch;

    if (fs.existsSync(this.cachePath)) {
      try {
        this.cache = JSON.parse(fs.readFileSync(this.cachePath, "utf-8"));
      } catch {
        this.cache = {};
      }
    }
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public getCached(queryKey: string): NutrientPer100g | null {
    return this.cache[queryKey.toLowerCase()] ?? null;
  }

  private saveCache(): void {
    fs.mkdirSync(path.dirname(this.cachePath), { recursive: true });
    fs.writeFileSync(this.cachePath, JSON.stringify(this.cache, null, 2));
  }

  private async throttle(): Promise<void> {
    const elapsed = Date.now() - this.lastRequestAt;
    if (elapsed < this.minIntervalMs) {
      await new Promise((r) => setTimeout(r, this.minIntervalMs - elapsed));
    }
    this.lastRequestAt = Date.now();
  }

  /**
   * Looks up a single standardized ingredient in USDA FoodData Central (SR Legacy / Foundation).
   * Returns null if apiKey is missing or no clean ingredient match exists.
   */
  public async lookupIngredientPer100g(
    query: string
  ): Promise<NutrientPer100g | null> {
    const normalizedKey = query.trim().toLowerCase();
    if (!normalizedKey) return null;
    if (this.cache[normalizedKey]) {
      return this.cache[normalizedKey];
    }
    if (!this.apiKey) {
      return null;
    }

    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(
      this.apiKey
    )}`;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      await this.throttle();
      try {
        const res = await this.fetchFn(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            query: query.trim(),
            dataType: ["SR Legacy", "Foundation"],
            pageSize: 5,
          }),
        });

        if (res.status === 429 || res.status >= 500) {
          if (attempt === this.maxRetries) return null;
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          continue;
        }
        if (!res.ok) return null;

        const data = (await res.json()) as { foods?: UsdaSearchFood[] };
        const best = data.foods?.[0];
        if (!best || !Array.isArray(best.foodNutrients)) {
          return null;
        }

        const record: NutrientPer100g = {
          fdcId: best.fdcId,
          description: best.description,
          dataSource: "USDA FoodData Central",
          sourceReference: `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${best.fdcId}/nutrients`,
          caloriesKcal: readNutrientValue(best.foodNutrients, ["208", "957", "958"], /^energy$/i),
          proteinGrams: readNutrientValue(best.foodNutrients, ["203"], /^protein$/i),
          carbohydrateGrams: readNutrientValue(
            best.foodNutrients,
            ["205"],
            /carbohydrate/i
          ),
          fatGrams: readNutrientValue(best.foodNutrients, ["204"], /total lipid/i),
          saturatedFatGrams: readNutrientValue(
            best.foodNutrients,
            ["606"],
            /saturated/i
          ),
          fiberGrams: readNutrientValue(best.foodNutrients, ["291"], /fiber/i),
          sugarGrams: readNutrientValue(best.foodNutrients, ["269"], /sugars/i),
          sodiumMg: readNutrientValue(best.foodNutrients, ["307"], /sodium/i),
        };

        this.cache[normalizedKey] = record;
        this.saveCache();
        return record;
      } catch {
        if (attempt === this.maxRetries) return null;
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }

    return null;
  }
}
