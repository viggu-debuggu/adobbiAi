import {
  ALLERGEN_CATEGORIES,
  DietPreference,
  normalizeAllergenList,
  normalizeAllergenName,
  VegType,
} from "@twiggy/shared";

const KNOWN_ALLERGEN_SET = new Set<string>(ALLERGEN_CATEGORIES);

export interface SafetyValidationResult {
  valid: boolean;
  code?:
    | "RESTAURANT_CLOSED"
    | "DIET_VIOLATION"
    | "JAIN_VIOLATION"
    | "ALLERGEN_VIOLATION"
    | "UNKNOWN_ALLERGEN_DATA"
    | "UNVERIFIED_ALLERGEN_SAFETY"
    | "BUDGET_EXCEEDED";
  reason?: string;
  details?: Record<string, unknown>;
}

export interface DishSafetySubject {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[] | null | undefined;
  allergensVerified?: boolean;
}

export interface RestaurantAvailabilitySubject {
  id: string;
  name: string;
  isOpen: boolean;
}

export function validateRestaurantAvailability(
  restaurant: RestaurantAvailabilitySubject
): SafetyValidationResult {
  if (!restaurant.isOpen) {
    return {
      valid: false,
      code: "RESTAURANT_CLOSED",
      reason: `Restaurant ${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
    };
  }
  return { valid: true };
}

export function validateDiet(
  dish: Pick<DishSafetySubject, "id" | "name" | "vegType">,
  userDiet: DietPreference
): SafetyValidationResult {
  if (userDiet === "veg" && dish.vegType !== "veg") {
    return {
      valid: false,
      code: "DIET_VIOLATION",
      reason: `Dish "${dish.name}" (${dish.id}) is classified as '${dish.vegType}', which violates a 'veg' diet.`,
    };
  }

  if (userDiet === "jain" && dish.vegType !== "veg") {
    return {
      valid: false,
      code: "DIET_VIOLATION",
      reason: `Dish "${dish.name}" (${dish.id}) is classified as '${dish.vegType}', which violates a 'jain' diet.`,
    };
  }

  if (userDiet === "eggetarian" && dish.vegType === "nonveg") {
    return {
      valid: false,
      code: "DIET_VIOLATION",
      reason: `Dish "${dish.name}" (${dish.id}) is classified as 'nonveg', which violates an 'eggetarian' diet.`,
    };
  }

  return { valid: true };
}

export function validateJainEligibility(
  dish: Pick<DishSafetySubject, "id" | "name" | "vegType" | "jainFriendly">,
  userDiet: DietPreference
): SafetyValidationResult {
  if (userDiet === "jain" && (!dish.jainFriendly || dish.vegType !== "veg")) {
    return {
      valid: false,
      code: "JAIN_VIOLATION",
      reason: `Dish "${dish.name}" (${dish.id}) is not verified as Jain-friendly.`,
    };
  }
  return { valid: true };
}

export function validateAllergens(
  dish: Pick<DishSafetySubject, "id" | "name" | "allergens" | "allergensVerified">,
  userAllergens: string[]
): SafetyValidationResult {
  const normalizedUserAllergens = normalizeAllergenList(userAllergens);

  // Never treat missing or unverified allergen metadata as safe.
  if (dish.allergensVerified === false || !Array.isArray(dish.allergens)) {
    return {
      valid: false,
      code: "UNKNOWN_ALLERGEN_DATA",
      reason: `Dish "${dish.name}" (${dish.id}) lacks verified allergen information and cannot be assumed safe.`,
    };
  }

  const normalizedDishAllergens: string[] = [];
  for (const rawToken of dish.allergens) {
    if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
      return {
        valid: false,
        code: "UNKNOWN_ALLERGEN_DATA",
        reason: `Dish "${dish.name}" (${dish.id}) has invalid allergen entries and cannot be verified as safe.`,
      };
    }
    const token = normalizeAllergenName(rawToken);
    if (!KNOWN_ALLERGEN_SET.has(token)) {
      return {
        valid: false,
        code: "UNKNOWN_ALLERGEN_DATA",
        reason: `Dish "${dish.name}" (${dish.id}) contains unrecognized allergen tag '${rawToken}'.`,
      };
    }
    normalizedDishAllergens.push(token);
  }

  for (const userAllergen of normalizedUserAllergens) {
    if (!KNOWN_ALLERGEN_SET.has(userAllergen)) {
      return {
        valid: false,
        code: "UNVERIFIED_ALLERGEN_SAFETY",
        reason: `Dataset cannot establish safety for untracked allergen '${userAllergen}'.`,
      };
    }
  }

  const dishSet = new Set(normalizedDishAllergens);
  const matched = normalizedUserAllergens.filter((a) => dishSet.has(a));
  if (matched.length > 0) {
    return {
      valid: false,
      code: "ALLERGEN_VIOLATION",
      reason: `Dish "${dish.name}" (${dish.id}) contains restricted allergen(s): ${matched.join(", ")}.`,
      details: { matchedAllergens: matched },
    };
  }

  return { valid: true };
}

export function validateBudget(
  totalAmount: number,
  budgetLimit: number | null | undefined
): SafetyValidationResult {
  if (budgetLimit != null && totalAmount > budgetLimit) {
    return {
      valid: false,
      code: "BUDGET_EXCEEDED",
      reason: `Order total ₹${totalAmount} exceeds configured budget ₹${budgetLimit}.`,
      details: { totalAmount, budgetLimit },
    };
  }
  return { valid: true };
}

export function validateDishSafetyForUser(
  dish: DishSafetySubject,
  restaurant: RestaurantAvailabilitySubject,
  preferences: { diet: DietPreference; allergens: string[] }
): SafetyValidationResult {
  const openCheck = validateRestaurantAvailability(restaurant);
  if (!openCheck.valid) return openCheck;

  const dietCheck = validateDiet(dish, preferences.diet);
  if (!dietCheck.valid) return dietCheck;

  const jainCheck = validateJainEligibility(dish, preferences.diet);
  if (!jainCheck.valid) return jainCheck;

  const allergenCheck = validateAllergens(dish, preferences.allergens);
  if (!allergenCheck.valid) return allergenCheck;

  return { valid: true };
}
