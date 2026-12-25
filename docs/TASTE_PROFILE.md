# AI Taste Profile (`docs/TASTE_PROFILE.md`)

## Architecture Overview

AI Taste Profile (`src/lib/taste-profile.ts`) builds a deterministic, user-isolated preference summary from real completed/active orders and explicit dish feedback (`Like`, `Dislike`, `Favorite`, `Remove favorite`), plus full preference reset capability.

- **Backend Service**: `src/lib/taste-profile.ts` (`getUserTasteProfile`, `recordDishFeedback`, `resetUserTasteProfile`)
- **REST APIs**:
  - `GET /api/taste-profile`, `DELETE /api/taste-profile` (`src/app/api/taste-profile/route.ts`)
  - `POST /api/taste-profile/feedback` (`LIKE`, `DISLIKE`, `CLEAR_SENTIMENT`, `FAVORITE`, `UNFAVORITE`) (`src/app/api/taste-profile/feedback/route.ts`)
- **UI Component**: `src/components/TasteProfileModal.tsx` (`"My Taste Profile"`)
- **Genie Grounding**: `VERIFIED_TASTE_PROFILE` injected on taste/preference/usual-cuisine cues.

## Database Schema

Added in `prisma/migrations/20261224172934_phase10_intelligent_features`:
- `DishFeedback` (`dish_feedbacks`): composite unique `(userId, dishId)`, `sentiment` (`LIKE` | `DISLIKE` | null), `isFavorite` (`boolean`)
- `UserPreference.tasteResetAt` (`DateTime?`): records the timestamp of the user's latest taste reset so historical `Order` rows remain intact for auditing/billing while learned cuisine/spice weights start fresh after `tasteResetAt`.

## Deterministic Preference Scoring & Privacy

1. **Cuisine & Spice Scoring**: Aggregates cuisines, dish categories, spice levels, and frequent open restaurants only from orders with `createdAt >= tasteResetAt` (ignoring `CANCELLED` orders and dishes marked `DISLIKE`).
2. **Explicit Guardrails Always Win**: Recommendations are ranked against learned cuisine/spice signals ONLY **after** passing `validateDishSafetyForUser` (`veg`, `jain`, `eggetarian`, allergens, `isOpen`) and excluding `DISLIKE` items. Learned signals never weaken explicit dietary or allergen rules.
3. **User Isolation & Reset**: `GET/DELETE /api/taste-profile` and `POST /api/taste-profile/feedback` operate strictly on the verified JWT `user.id`. `DELETE /api/taste-profile` removes all `DishFeedback` rows for that user and updates `tasteResetAt = now()` without deleting historical `Order` records.

## Testing

Tested in [tests/integration/phase10-features.test.ts](../tests/integration/phase10-features.test.ts) and [tests/unit/frontend-ui.test.tsx](../tests/unit/frontend-ui.test.tsx) covering order-derived cuisine weighting, explicit feedback actions, user isolation, and post-reset order preservation.
