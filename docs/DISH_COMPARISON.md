# AI Dish Comparison (`docs/DISH_COMPARISON.md`)

## Architecture Overview

AI Dish Comparison (`src/lib/dish-comparison.ts`) lets users compare **2 to 3** real PostgreSQL dishes side-by-side across price, inclusive estimated order total (5% GST + delivery threshold), prep time, cuisine, spice level, vegetarian/Jain eligibility, allergen safety, and verified nutritional values.

- **Backend Service**: `src/lib/dish-comparison.ts` (`compareDishesForUser`)
- **REST API**: `POST /api/dishes/compare` (`CompareDishesRequestSchema` in `packages/shared/src/schemas/domain.ts`) (`src/app/api/dishes/compare/route.ts`)
- **UI Component**: `src/components/DishCompareModal.tsx` (`"Compare Dishes"`, 2–3 column comparison layout with `Add to Cart`)
- **Genie Grounding**: `VERIFIED_DISH_COMPARISON` injected into agent context when comparison queries (e.g., `"Compare Paneer Biryani and Mushroom Biryani under ₹250"`) appear.

## Supported Fields & Truthfulness Rules

Each compared column returns only database-backed values:
- `dishId`, `name`, `restaurantName`, `restaurantCity`, `restaurantIsOpen`, `cuisine`
- `price` (verified unit price) and `estimatedOrderTotal` (inclusive total computed via `calculateCartTotal`)
- `prepMinutes`, `spiceLevel`, `rating`, `vegType`, `jainFriendly`, `allergens`
- `dietCompatible`, `allergenSafe`, `withinBudget`, `eligibleForCart`, `safetyReasons[]`
- `nutrition`: verified `DishNutrition` values or `label: "Nutrition information not available"` / `"Not available"` when missing.

## Guardrails & Validation

1. **Maximum 3 Dishes**: `CompareDishesRequestSchema` and `compareDishesForUser()` reject requests exceeding 3 dishes (`400 TOO_MANY_DISHES`).
2. **Backend Safety Evaluation**: Every compared entry runs `validateDiet`, `validateJainEligibility`, `validateAllergens`, `validateRestaurantAvailability`, and `withinBudget` check against `maxPrice` (or user's `budgetLimit`).
3. **Safe Recommendation Only**: Only `eligibleForCart === true` dishes can be picked as `recommendedDishId`; unsafe or over-budget items are never recommended and `Add to Cart` is disabled for ineligible columns.

## Testing

Tested in [tests/integration/phase10-features.test.ts](../tests/integration/phase10-features.test.ts) and [tests/unit/frontend-ui.test.tsx](../tests/unit/frontend-ui.test.tsx) covering >3 dish rejection (`400`), missing nutrition `"Not available"`, allergen incompatibility, and safe recommendation selection.
