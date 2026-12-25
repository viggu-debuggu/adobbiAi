# Nutrition-Aware Food Assistant (`docs/NUTRITION_ASSISTANT.md`)

## Architecture Overview

The Nutrition-Aware Assistant (`src/lib/nutrition-service.ts`) surfaces verified nutritional facts (calories, protein, carbs, fat, fiber, sugar, sodium, serving size, ingredients) and filters strictly safe dishes for authenticated users—without ever fabricating numbers for dishes lacking verified records.

- **Backend Service**: `src/lib/nutrition-service.ts` (`formatDishNutrition`, `upsertVerifiedDishNutrition`, `searchNutritionAwareDishes`)
- **REST API**: `GET /api/nutrition` (`verified_only`, `min_protein`, `max_calories`, `city`, `q`, `limit`) (`src/app/api/nutrition/route.ts`)
- **UI Component**: `src/components/NutritionModal.tsx` (`"Nutrition Details & Safe Filtering"`)
- **Genie Grounding**: `VERIFIED_NUTRITION_DATA` injected into agent context when nutrition/protein/calorie cues are detected, preserving strict non-medical framing.

## Database Schema & Dataset Truthfulness

Added optional `DishNutrition` (`dish_nutritions`) in `prisma/migrations/20261224172934_phase10_intelligent_features`:
- Optional nullable numeric fields: `calories`, `proteinG`, `carbsG`, `fatG`, `fiberG`, `sugarG`, `sodiumMg`
- Metadata: `servingSize`, `ingredients[]`, `isVerified`, `source`

**Dataset Inspection Finding**: The official Twiggy hackathon `data/dishes.json` contains **zero** nutrition records. Because Twiggy Genie prohibits generating or estimating missing nutrition values via Gemini or heuristics:
- Unverified or absent records return `{ available: false, isVerified: false, label: "Nutrition information not available" }`.
- Non-empty verified records appear whenever seeded/verified in `dish_nutritions` with `isVerified = true`.

## Safety & Non-Medical Guardrails

1. **Diet, Jain, Allergen & Open Enforcement**: `searchNutritionAwareDishes()` filters every candidate through `validateDishSafetyForUser()`. For example, a high-protein dish containing `peanut` is never surfaced to a peanut-allergic user even when `min_protein` matches.
2. **Zod Non-Negative Validation**: `UpsertNutritionSchema` rejects negative calories/macros.
3. **Non-Medical Disclaimer**: API responses and the modal display explicit non-medical guidance (`"Verified nutritional metrics only when available; not medical advice or dietary therapy."`).

## Limitations & Testing

- Until an external nutrition catalog or lab dataset is imported into `dish_nutritions` (`isVerified: true`), catalog queries default cleanly to `"Nutrition information not available"` for seeded dishes.
- Tested in [tests/integration/phase10-features.test.ts](../tests/integration/phase10-features.test.ts) and [tests/unit/frontend-ui.test.tsx](../tests/unit/frontend-ui.test.tsx).
