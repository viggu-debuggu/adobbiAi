# Nutrition Intelligence (`docs/NUTRITION_INTELLIGENCE.md`)

## Architecture & Provider Design

Nutrition Intelligence ([src/lib/nutrition-service.ts](../src/lib/nutrition-service.ts), [src/lib/nutrition-enrichment.ts](../src/lib/nutrition-enrichment.ts)) provides honest, audit-traceable nutrition tracking across individual dishes, carts, completed order checkout snapshots, and Genie queries—never fabricating values or treating generic guesses as lab-verified nutrition.

### Data Providers

1. **USDA FoodData Central API Adapter** (`src/lib/nutrition-providers/usda-fdc.ts`):
   - Connects to official `https://api.nal.usda.gov/fdc/v1/foods/search` (`SR Legacy` / `Foundation`) via server-side `USDA_FDC_API_KEY`.
   - Disk-backed JSON lookup cache (`data/cache/usda-fdc-cache.json`), request throttling, exponential retry on `429`/`5xx`, and zero duplicate API calls across matching dish ingredients.
2. **Standard Indian Dish Recipe Composition** (`src/lib/nutrition-providers/indian-recipe-estimator.ts`):
   - Computes nutrients strictly from documented ingredient weights in grams (`cooking oil`, `ghee`, `butter`, `cream`, `paneer`, `rice`, `lentils`, `vegetables`, `meat/seafood`, `salt`) paired with cached USDA FoodData Central / ICMR-NIN per-100g densities and explicit serving weights (`Regular`, `Large`, `Mini`, `Half`).
   - Records are marked **`ESTIMATED`** (`estimationMethod: "RECIPE_INGREDIENT_COMPOSITION_V1"` or `"USDA_FDC_RECIPE_COMPOSITION"`).
3. **Truthful `UNAVAILABLE` Handling**:
   - Multi-item combos and platters with undocumented constituent weights (`Veg Thali`, `Veg Thali (Coastal)`, `(Combo)`, `(Special)`) are strictly marked **`UNAVAILABLE`** (`estimationMethod: "INSUFFICIENT_INGREDIENT_SPEC"`) and display `"Nutrition information unavailable."` in UI and API outputs.

## Database Schema (`DECIMAL(10, 2)`)

Updated in `prisma/migrations/20261224182500_structured_nutrition_decimal_and_group_fixes`:
- `DishNutrition` (`dish_nutritions`): `dishId`, `servingSize Decimal(10,2)`, `servingUnit`, `servingLabel`, `caloriesKcal Decimal(10,2)`, `proteinGrams Decimal(10,2)`, `carbohydrateGrams Decimal(10,2)`, `fatGrams Decimal(10,2)`, `saturatedFatGrams Decimal(10,2)`, `fiberGrams Decimal(10,2)`, `sugarGrams Decimal(10,2)`, `sodiumMg Decimal(10,2)`, `verificationStatus` (`VERIFIED` | `ESTIMATED` | `UNAVAILABLE`), `dataSource`, `sourceReference`, `estimationMethod`, `lastUpdatedAt`.
- Checkout snapshots on `orders.nutritionSummaryJson` and `order_items.nutritionSnapshotJson`.

## Bulk Enrichment Script (`npm run nutrition:enrich`)

Executed via `scripts/enrich-nutrition.ts` (`runBulkNutritionEnrichment()`):
- Processes all 3,000 dataset dishes in batches (`batchSize: 200`), preserves official dish IDs (`D0001..D3000`), avoids duplicates via `upsert`, caches identical dish names, skips already-enriched records when resumed, and **never overwrites `VERIFIED` rows with `ESTIMATED` or `UNAVAILABLE`**.
- Latest dataset run report (`reports/nutrition-enrichment-report.json`):
  - `totalDishes`: `3,000`
  - `verified`: `0` (ready for verified ingestion via `POST /api/nutrition` with `x-admin-key`)
  - `estimated`: `1,782` (`RECIPE_INGREDIENT_COMPOSITION_V1`)
  - `unavailable`: `1,218` (`INSUFFICIENT_INGREDIENT_SPEC`)
  - `errors`: `0`

## Cart Calculations, Order Snapshots & Security

- **Cart Totals**: `aggregateCartOrOrderNutrition()` computes `Sum(nutrient_per_serving × quantity)` across cart lines. Whenever one or more dishes in a cart have `UNAVAILABLE` nutrition, `completeness` is `"PARTIAL"` (`isComplete: false`) and the missing dishes are listed explicitly—partial totals are never shown as complete totals.
- **Immutable Order Snapshots**: `placeOrderForUser()` freezes line-item and order nutrition inside PostgreSQL at checkout; subsequent admin updates to `DishNutrition` never mutate completed historical orders.
- **Admin Ingestion Guard**: `POST /api/nutrition` requires `ADMIN_API_KEY` (`x-admin-key` verified with `crypto.timingSafeEqual`).

## Testing

Covered in [tests/integration/nutrition-intelligence.test.ts](../tests/integration/nutrition-intelligence.test.ts) and [tests/unit/frontend-ui.test.tsx](../tests/unit/frontend-ui.test.tsx).
