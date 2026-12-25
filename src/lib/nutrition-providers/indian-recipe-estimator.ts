import type { NutrientPer100g, UsdaFoodDataClient } from "./usda-fdc";

export interface RecipeIngredientSpec {
  ingredient: string;
  grams: number;
}

export type DishMealType = "breakfast" | "lunch" | "dinner" | "snacks";

export interface RecipeNutritionEstimate {
  available: boolean;
  verificationStatus: "ESTIMATED" | "UNAVAILABLE";
  servingSize: number | null;
  servingUnit: string;
  servingLabel: string | null;
  caloriesKcal: number | null;
  proteinGrams: number | null;
  carbohydrateGrams: number | null;
  fatGrams: number | null;
  saturatedFatGrams: number | null;
  fiberGrams: number | null;
  sugarGrams: number | null;
  sodiumMg: number | null;
  ingredients: string[];
  dataSource: string;
  sourceReference: string;
  estimationMethod: string;
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW";
  confidenceScore: number;
  requiresManualReview: boolean;
  mealTypes: DishMealType[];
}

export function classifyDishMealTypes(dishName: string): DishMealType[] {
  const lower = dishName.toLowerCase();
  if (/dosa|idli|vada|upma|paratha/.test(lower)) {
    return /paratha/.test(lower)
      ? ["breakfast", "lunch", "dinner"]
      : ["breakfast", "snacks"];
  }
  if (/bhel|puri|pav|dabeli|chikki|brownie|jamun|rasmalai|custard/.test(lower)) {
    return ["snacks"];
  }
  if (/sprouts|quinoa salad|paneer tikka salad/.test(lower)) {
    return ["breakfast", "lunch", "snacks"];
  }
  if (/kathi roll|chole bhature/.test(lower)) {
    return ["breakfast", "lunch", "snacks"];
  }
  return ["lunch", "dinner"];
}

/**
 * Standard ingredient composition reference values (per 100g edible portion)
 * grounded in USDA FoodData Central SR Legacy & ICMR-NIN Indian Food Composition Tables.
 * Used as fallback only when USDA_FDC_API_KEY live lookup is not configured or uncached.
 */
export const STANDARD_INGREDIENT_COMPOSITION_PER_100G: Record<
  string,
  NutrientPer100g
> = {
  "cooked basmati rice": {
    fdcId: 168878,
    description: "Rice, white, long-grain, regular, cooked",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #168878",
    caloriesKcal: 130,
    proteinGrams: 2.69,
    carbohydrateGrams: 28.17,
    fatGrams: 0.28,
    saturatedFatGrams: 0.08,
    fiberGrams: 0.4,
    sugarGrams: 0.05,
    sodiumMg: 1,
  },
  paneer: {
    description: "Paneer (fresh Indian cottage cheese, whole milk)",
    dataSource: "ICMR-NIN / USDA Dairy Reference",
    sourceReference: "FDC #173417 / ICMR #E004",
    caloriesKcal: 265,
    proteinGrams: 18.3,
    carbohydrateGrams: 3.4,
    fatGrams: 20.8,
    saturatedFatGrams: 13.1,
    fiberGrams: 0,
    sugarGrams: 2.6,
    sodiumMg: 24,
  },
  "chicken breast cooked": {
    fdcId: 171477,
    description: "Chicken, broilers or fryers, breast, meat only, cooked",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #171477",
    caloriesKcal: 165,
    proteinGrams: 31.02,
    carbohydrateGrams: 0,
    fatGrams: 3.57,
    saturatedFatGrams: 1.01,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 74,
  },
  "lamb/mutton cooked": {
    fdcId: 174372,
    description: "Lamb, domestic, leg, lean only, cooked",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #174372",
    caloriesKcal: 191,
    proteinGrams: 28.3,
    carbohydrateGrams: 0,
    fatGrams: 7.74,
    saturatedFatGrams: 2.76,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 68,
  },
  "boiled egg": {
    fdcId: 173424,
    description: "Egg, whole, cooked, hard-boiled",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #173424",
    caloriesKcal: 155,
    proteinGrams: 12.58,
    carbohydrateGrams: 1.12,
    fatGrams: 10.61,
    saturatedFatGrams: 3.27,
    fiberGrams: 0,
    sugarGrams: 1.12,
    sodiumMg: 124,
  },
  "fish fillet cooked": {
    fdcId: 175168,
    description: "Fish, sea bass / white fish, cooked, dry heat",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #175168",
    caloriesKcal: 124,
    proteinGrams: 23.6,
    carbohydrateGrams: 0,
    fatGrams: 2.56,
    saturatedFatGrams: 0.65,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 87,
  },
  "shrimp/prawn cooked": {
    fdcId: 175180,
    description: "Crustaceans, shrimp, cooked, moist heat",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #175180",
    caloriesKcal: 99,
    proteinGrams: 24.0,
    carbohydrateGrams: 0.2,
    fatGrams: 0.28,
    saturatedFatGrams: 0.09,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 111,
  },
  "crab cooked": {
    fdcId: 174208,
    description: "Crustaceans, crab, cooked, moist heat",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #174208",
    caloriesKcal: 97,
    proteinGrams: 19.4,
    carbohydrateGrams: 0,
    fatGrams: 1.54,
    saturatedFatGrams: 0.22,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 395,
  },
  "vegetable cooking oil": {
    fdcId: 171413,
    description: "Oil, soybean / sunflower, refined",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #171413",
    caloriesKcal: 884,
    proteinGrams: 0,
    carbohydrateGrams: 0,
    fatGrams: 100,
    saturatedFatGrams: 15.65,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 0,
  },
  ghee: {
    fdcId: 173430,
    description: "Butter oil, anhydrous (clarified butter / ghee)",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #173430",
    caloriesKcal: 876,
    proteinGrams: 0.28,
    carbohydrateGrams: 0,
    fatGrams: 99.48,
    saturatedFatGrams: 61.92,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 2,
  },
  butter: {
    fdcId: 173410,
    description: "Butter, salted",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #173410",
    caloriesKcal: 717,
    proteinGrams: 0.85,
    carbohydrateGrams: 0.06,
    fatGrams: 81.11,
    saturatedFatGrams: 51.37,
    fiberGrams: 0,
    sugarGrams: 0.06,
    sodiumMg: 643,
  },
  "heavy cream": {
    fdcId: 170859,
    description: "Cream, fluid, heavy whipping",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #170859",
    caloriesKcal: 340,
    proteinGrams: 2.84,
    carbohydrateGrams: 2.74,
    fatGrams: 36.1,
    saturatedFatGrams: 23.03,
    fiberGrams: 0,
    sugarGrams: 2.92,
    sodiumMg: 27,
  },
  "tomato puree": {
    fdcId: 170460,
    description: "Tomato products, canned, puree",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #170460",
    caloriesKcal: 38,
    proteinGrams: 1.65,
    carbohydrateGrams: 8.98,
    fatGrams: 0.21,
    saturatedFatGrams: 0.03,
    fiberGrams: 1.9,
    sugarGrams: 4.86,
    sodiumMg: 27,
  },
  "onion cooked": {
    fdcId: 170001,
    description: "Onions, cooked, boiled, drained",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #170001",
    caloriesKcal: 44,
    proteinGrams: 1.36,
    carbohydrateGrams: 10.15,
    fatGrams: 0.19,
    saturatedFatGrams: 0.03,
    fiberGrams: 1.4,
    sugarGrams: 4.73,
    sodiumMg: 3,
  },
  "potato boiled": {
    fdcId: 170030,
    description: "Potatoes, boiled, cooked without skin",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #170030",
    caloriesKcal: 86,
    proteinGrams: 1.71,
    carbohydrateGrams: 20.01,
    fatGrams: 0.1,
    saturatedFatGrams: 0.03,
    fiberGrams: 1.8,
    sugarGrams: 0.89,
    sodiumMg: 5,
  },
  "mixed vegetables cooked": {
    fdcId: 170497,
    description: "Vegetables, mixed, boiled, drained",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #170497",
    caloriesKcal: 65,
    proteinGrams: 2.86,
    carbohydrateGrams: 13.09,
    fatGrams: 0.15,
    saturatedFatGrams: 0.03,
    fiberGrams: 4.0,
    sugarGrams: 3.0,
    sodiumMg: 35,
  },
  "dosa/idli fermented batter": {
    description: "Fermented parboiled rice and black gram batter (3:1 ratio)",
    dataSource: "ICMR-NIN Indian Food Composition",
    sourceReference: "ICMR #A018 + #B003",
    caloriesKcal: 155,
    proteinGrams: 4.6,
    carbohydrateGrams: 31.2,
    fatGrams: 1.1,
    saturatedFatGrams: 0.25,
    fiberGrams: 1.8,
    sugarGrams: 0.4,
    sodiumMg: 145,
  },
  "cooked black urad/lentil dal": {
    fdcId: 174283,
    description: "Lentils, mature seeds, cooked, boiled",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #174283",
    caloriesKcal: 116,
    proteinGrams: 9.02,
    carbohydrateGrams: 20.13,
    fatGrams: 0.38,
    saturatedFatGrams: 0.05,
    fiberGrams: 7.9,
    sugarGrams: 1.8,
    sodiumMg: 2,
  },
  "chickpeas cooked": {
    fdcId: 173757,
    description: "Chickpeas (garbanzo beans), cooked, boiled",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #173757",
    caloriesKcal: 164,
    proteinGrams: 8.86,
    carbohydrateGrams: 27.42,
    fatGrams: 2.59,
    saturatedFatGrams: 0.27,
    fiberGrams: 7.6,
    sugarGrams: 4.8,
    sodiumMg: 7,
  },
  "whole wheat flour": {
    fdcId: 168936,
    description: "Wheat flour, whole-grain",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #168936",
    caloriesKcal: 340,
    proteinGrams: 13.21,
    carbohydrateGrams: 71.97,
    fatGrams: 2.5,
    saturatedFatGrams: 0.43,
    fiberGrams: 10.7,
    sugarGrams: 0.41,
    sodiumMg: 2,
  },
  "refined wheat flour/bread": {
    fdcId: 168893,
    description: "Wheat flour, white, all-purpose, enriched",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #168893",
    caloriesKcal: 364,
    proteinGrams: 10.33,
    carbohydrateGrams: 76.31,
    fatGrams: 0.98,
    saturatedFatGrams: 0.16,
    fiberGrams: 2.7,
    sugarGrams: 0.27,
    sodiumMg: 2,
  },
  "semolina (rava/sooji)": {
    fdcId: 168889,
    description: "Semolina, enriched",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #168889",
    caloriesKcal: 360,
    proteinGrams: 12.68,
    carbohydrateGrams: 72.83,
    fatGrams: 1.05,
    saturatedFatGrams: 0.15,
    fiberGrams: 3.9,
    sugarGrams: 1.2,
    sodiumMg: 1,
  },
  "quinoa cooked": {
    fdcId: 168917,
    description: "Quinoa, cooked",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #168917",
    caloriesKcal: 120,
    proteinGrams: 4.4,
    carbohydrateGrams: 21.3,
    fatGrams: 1.92,
    saturatedFatGrams: 0.23,
    fiberGrams: 2.8,
    sugarGrams: 0.87,
    sodiumMg: 7,
  },
  "millet cooked": {
    fdcId: 169703,
    description: "Millet, cooked",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #169703",
    caloriesKcal: 119,
    proteinGrams: 3.51,
    carbohydrateGrams: 23.67,
    fatGrams: 1.0,
    saturatedFatGrams: 0.17,
    fiberGrams: 1.3,
    sugarGrams: 0.13,
    sodiumMg: 2,
  },
  "cooked wheat noodles": {
    fdcId: 169738,
    description: "Pasta, cooked, enriched",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #169738",
    caloriesKcal: 158,
    proteinGrams: 5.8,
    carbohydrateGrams: 30.86,
    fatGrams: 0.93,
    saturatedFatGrams: 0.18,
    fiberGrams: 1.8,
    sugarGrams: 0.56,
    sodiumMg: 1,
  },
  "whole milk": {
    fdcId: 171265,
    description: "Milk, whole, 3.25% milkfat",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #171265",
    caloriesKcal: 61,
    proteinGrams: 3.15,
    carbohydrateGrams: 4.8,
    fatGrams: 3.25,
    saturatedFatGrams: 1.87,
    fiberGrams: 0,
    sugarGrams: 5.05,
    sodiumMg: 43,
  },
  "sugar/jaggery": {
    fdcId: 169655,
    description: "Sugars, granulated",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #169655",
    caloriesKcal: 387,
    proteinGrams: 0,
    carbohydrateGrams: 99.98,
    fatGrams: 0,
    saturatedFatGrams: 0,
    fiberGrams: 0,
    sugarGrams: 99.8,
    sodiumMg: 1,
  },
  "peanuts roasted": {
    fdcId: 172431,
    description: "Peanuts, all types, dry-roasted, without salt",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #172431",
    caloriesKcal: 587,
    proteinGrams: 24.35,
    carbohydrateGrams: 21.26,
    fatGrams: 49.66,
    saturatedFatGrams: 7.72,
    fiberGrams: 8.4,
    sugarGrams: 4.9,
    sodiumMg: 6,
  },
  "dark chocolate": {
    fdcId: 170273,
    description: "Chocolate, dark, 70-85% cacao solids",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #170273",
    caloriesKcal: 598,
    proteinGrams: 7.79,
    carbohydrateGrams: 45.9,
    fatGrams: 42.63,
    saturatedFatGrams: 24.49,
    fiberGrams: 10.9,
    sugarGrams: 23.99,
    sodiumMg: 20,
  },
  "table salt seasoning": {
    fdcId: 173468,
    description: "Salt, table (1g = 387.58mg sodium)",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #173468",
    caloriesKcal: 0,
    proteinGrams: 0,
    carbohydrateGrams: 0,
    fatGrams: 0,
    saturatedFatGrams: 0,
    fiberGrams: 0,
    sugarGrams: 0,
    sodiumMg: 38758,
  },
  "mixed fruit": {
    fdcId: 171688,
    description: "Apples / Bananas / Papaya average fruit mix",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #171688",
    caloriesKcal: 68,
    proteinGrams: 0.65,
    carbohydrateGrams: 16.5,
    fatGrams: 0.22,
    saturatedFatGrams: 0.05,
    fiberGrams: 2.3,
    sugarGrams: 11.4,
    sodiumMg: 2,
  },
  "mung bean sprouts": {
    fdcId: 170003,
    description: "Mung beans, mature seeds, sprouted, raw",
    dataSource: "USDA FoodData Central SR Legacy",
    sourceReference: "FDC #170003",
    caloriesKcal: 30,
    proteinGrams: 3.04,
    carbohydrateGrams: 5.94,
    fatGrams: 0.18,
    saturatedFatGrams: 0.05,
    fiberGrams: 1.8,
    sugarGrams: 4.13,
    sodiumMg: 6,
  },
};

/**
 * Canonical recipe ingredient compositions (in grams for 1 standard Regular serving).
 * Multi-item mystery combos ("(Combo)", "(Special)", "Veg Thali") are deliberately omitted
 * so unspecified constituent weights stay UNAVAILABLE rather than fabricated.
 */
export const INDIAN_DISH_RECIPES: Record<
  string,
  {
    servingLabel: string;
    totalGrams: number;
    ingredients: RecipeIngredientSpec[];
  }
> = {
  "Aloo Paratha": {
    servingLabel: "1 stuffed paratha (180g)",
    totalGrams: 180,
    ingredients: [
      { ingredient: "whole wheat flour", grams: 75 },
      { ingredient: "potato boiled", grams: 85 },
      { ingredient: "ghee", grams: 12 },
      { ingredient: "onion cooked", grams: 7 },
      { ingredient: "table salt seasoning", grams: 1.1 },
    ],
  },
  "Bhel Puri": {
    servingLabel: "1 bowl (160g)",
    totalGrams: 160,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 85 },
      { ingredient: "potato boiled", grams: 35 },
      { ingredient: "onion cooked", grams: 20 },
      { ingredient: "peanuts roasted", grams: 10 },
      { ingredient: "vegetable cooking oil", grams: 6 },
      { ingredient: "sugar/jaggery", grams: 3 },
      { ingredient: "table salt seasoning", grams: 1.2 },
    ],
  },
  "Butter Chicken": {
    servingLabel: "1 bowl (280g)",
    totalGrams: 280,
    ingredients: [
      { ingredient: "chicken breast cooked", grams: 135 },
      { ingredient: "tomato puree", grams: 85 },
      { ingredient: "butter", grams: 22 },
      { ingredient: "heavy cream", grams: 25 },
      { ingredient: "onion cooked", grams: 10 },
      { ingredient: "sugar/jaggery", grams: 2 },
      { ingredient: "table salt seasoning", grams: 1.4 },
    ],
  },
  "Chettinad Chicken": {
    servingLabel: "1 bowl (260g)",
    totalGrams: 260,
    ingredients: [
      { ingredient: "chicken breast cooked", grams: 145 },
      { ingredient: "onion cooked", grams: 55 },
      { ingredient: "tomato puree", grams: 42 },
      { ingredient: "vegetable cooking oil", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.5 },
    ],
  },
  "Chicken Kathi Roll": {
    servingLabel: "1 roll (220g)",
    totalGrams: 220,
    ingredients: [
      { ingredient: "refined wheat flour/bread", grams: 70 },
      { ingredient: "chicken breast cooked", grams: 95 },
      { ingredient: "boiled egg", grams: 25 },
      { ingredient: "onion cooked", grams: 18 },
      { ingredient: "vegetable cooking oil", grams: 11 },
      { ingredient: "table salt seasoning", grams: 1.3 },
    ],
  },
  "Chilli Paneer": {
    servingLabel: "1 plate (240g)",
    totalGrams: 240,
    ingredients: [
      { ingredient: "paneer", grams: 120 },
      { ingredient: "mixed vegetables cooked", grams: 55 },
      { ingredient: "refined wheat flour/bread", grams: 22 },
      { ingredient: "onion cooked", grams: 25 },
      { ingredient: "vegetable cooking oil", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.8 },
    ],
  },
  "Chocolate Brownie": {
    servingLabel: "1 piece (85g)",
    totalGrams: 85,
    ingredients: [
      { ingredient: "dark chocolate", grams: 28 },
      { ingredient: "butter", grams: 18 },
      { ingredient: "sugar/jaggery", grams: 22 },
      { ingredient: "refined wheat flour/bread", grams: 16 },
      { ingredient: "table salt seasoning", grams: 0.2 },
    ],
  },
  "Chole Bhature": {
    servingLabel: "2 bhature + chole bowl (360g)",
    totalGrams: 360,
    ingredients: [
      { ingredient: "chickpeas cooked", grams: 165 },
      { ingredient: "refined wheat flour/bread", grams: 95 },
      { ingredient: "tomato puree", grams: 45 },
      { ingredient: "onion cooked", grams: 28 },
      { ingredient: "vegetable cooking oil", grams: 25 },
      { ingredient: "table salt seasoning", grams: 1.7 },
    ],
  },
  "Crab Masala": {
    servingLabel: "1 bowl (260g)",
    totalGrams: 260,
    ingredients: [
      { ingredient: "crab cooked", grams: 140 },
      { ingredient: "onion cooked", grams: 55 },
      { ingredient: "tomato puree", grams: 48 },
      { ingredient: "vegetable cooking oil", grams: 15 },
      { ingredient: "table salt seasoning", grams: 1.4 },
    ],
  },
  Dabeli: {
    servingLabel: "1 piece (150g)",
    totalGrams: 150,
    ingredients: [
      { ingredient: "refined wheat flour/bread", grams: 55 },
      { ingredient: "potato boiled", grams: 65 },
      { ingredient: "peanuts roasted", grams: 14 },
      { ingredient: "butter", grams: 10 },
      { ingredient: "sugar/jaggery", grams: 4 },
      { ingredient: "table salt seasoning", grams: 1.1 },
    ],
  },
  "Dal Makhani": {
    servingLabel: "1 bowl (260g)",
    totalGrams: 260,
    ingredients: [
      { ingredient: "cooked black urad/lentil dal", grams: 165 },
      { ingredient: "tomato puree", grams: 45 },
      { ingredient: "butter", grams: 20 },
      { ingredient: "heavy cream", grams: 28 },
      { ingredient: "table salt seasoning", grams: 1.4 },
    ],
  },
  "Egg Biryani": {
    servingLabel: "1 bowl (340g)",
    totalGrams: 340,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 205 },
      { ingredient: "boiled egg", grams: 85 },
      { ingredient: "onion cooked", grams: 32 },
      { ingredient: "ghee", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.6 },
    ],
  },
  "Egg Fried Rice": {
    servingLabel: "1 plate (300g)",
    totalGrams: 300,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 190 },
      { ingredient: "boiled egg", grams: 55 },
      { ingredient: "mixed vegetables cooked", grams: 40 },
      { ingredient: "vegetable cooking oil", grams: 13 },
      { ingredient: "table salt seasoning", grams: 1.8 },
    ],
  },
  "Fish Fry": {
    servingLabel: "1 plate (180g)",
    totalGrams: 180,
    ingredients: [
      { ingredient: "fish fillet cooked", grams: 150 },
      { ingredient: "refined wheat flour/bread", grams: 14 },
      { ingredient: "vegetable cooking oil", grams: 14 },
      { ingredient: "table salt seasoning", grams: 1.3 },
    ],
  },
  "Fruit Custard": {
    servingLabel: "1 bowl (180g)",
    totalGrams: 180,
    ingredients: [
      { ingredient: "whole milk", grams: 110 },
      { ingredient: "mixed fruit", grams: 55 },
      { ingredient: "sugar/jaggery", grams: 14 },
      { ingredient: "table salt seasoning", grams: 0.1 },
    ],
  },
  "Grilled Chicken Bowl": {
    servingLabel: "1 bowl (300g)",
    totalGrams: 300,
    ingredients: [
      { ingredient: "chicken breast cooked", grams: 140 },
      { ingredient: "quinoa cooked", grams: 95 },
      { ingredient: "mixed vegetables cooked", grams: 55 },
      { ingredient: "vegetable cooking oil", grams: 8 },
      { ingredient: "table salt seasoning", grams: 1.1 },
    ],
  },
  "Gulab Jamun": {
    servingLabel: "2 pieces (100g)",
    totalGrams: 100,
    ingredients: [
      { ingredient: "whole milk", grams: 38 },
      { ingredient: "refined wheat flour/bread", grams: 14 },
      { ingredient: "ghee", grams: 10 },
      { ingredient: "sugar/jaggery", grams: 38 },
    ],
  },
  "Hyderabadi Chicken Biryani": {
    servingLabel: "1 bowl (360g)",
    totalGrams: 360,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 205 },
      { ingredient: "chicken breast cooked", grams: 105 },
      { ingredient: "onion cooked", grams: 30 },
      { ingredient: "ghee", grams: 18 },
      { ingredient: "table salt seasoning", grams: 1.7 },
    ],
  },
  "Idli Sambar": {
    servingLabel: "3 idlis + sambar (280g)",
    totalGrams: 280,
    ingredients: [
      { ingredient: "dosa/idli fermented batter", grams: 165 },
      { ingredient: "cooked black urad/lentil dal", grams: 75 },
      { ingredient: "mixed vegetables cooked", grams: 33 },
      { ingredient: "vegetable cooking oil", grams: 5 },
      { ingredient: "table salt seasoning", grams: 1.3 },
    ],
  },
  "Jeera Rice": {
    servingLabel: "1 bowl (240g)",
    totalGrams: 240,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 225 },
      { ingredient: "ghee", grams: 13 },
      { ingredient: "table salt seasoning", grams: 1.0 },
    ],
  },
  "Kadai Paneer": {
    servingLabel: "1 bowl (260g)",
    totalGrams: 260,
    ingredients: [
      { ingredient: "paneer", grams: 120 },
      { ingredient: "tomato puree", grams: 65 },
      { ingredient: "onion cooked", grams: 35 },
      { ingredient: "mixed vegetables cooked", grams: 24 },
      { ingredient: "vegetable cooking oil", grams: 14 },
      { ingredient: "table salt seasoning", grams: 1.4 },
    ],
  },
  "Kung Pao Chicken": {
    servingLabel: "1 bowl (260g)",
    totalGrams: 260,
    ingredients: [
      { ingredient: "chicken breast cooked", grams: 140 },
      { ingredient: "mixed vegetables cooked", grams: 65 },
      { ingredient: "peanuts roasted", grams: 22 },
      { ingredient: "vegetable cooking oil", grams: 14 },
      { ingredient: "sugar/jaggery", grams: 8 },
      { ingredient: "table salt seasoning", grams: 1.9 },
    ],
  },
  "Lemon Rice": {
    servingLabel: "1 bowl (250g)",
    totalGrams: 250,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 215 },
      { ingredient: "peanuts roasted", grams: 16 },
      { ingredient: "vegetable cooking oil", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.3 },
    ],
  },
  "Masala Dosa": {
    servingLabel: "1 dosa with potato masala (240g)",
    totalGrams: 240,
    ingredients: [
      { ingredient: "dosa/idli fermented batter", grams: 135 },
      { ingredient: "potato boiled", grams: 75 },
      { ingredient: "onion cooked", grams: 15 },
      { ingredient: "ghee", grams: 12 },
      { ingredient: "table salt seasoning", grams: 1.3 },
    ],
  },
  "Medu Vada": {
    servingLabel: "2 vadas (140g)",
    totalGrams: 140,
    ingredients: [
      { ingredient: "cooked black urad/lentil dal", grams: 112 },
      { ingredient: "onion cooked", grams: 10 },
      { ingredient: "vegetable cooking oil", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.1 },
    ],
  },
  "Millet Khichdi": {
    servingLabel: "1 bowl (280g)",
    totalGrams: 280,
    ingredients: [
      { ingredient: "millet cooked", grams: 155 },
      { ingredient: "cooked black urad/lentil dal", grams: 70 },
      { ingredient: "mixed vegetables cooked", grams: 43 },
      { ingredient: "ghee", grams: 10 },
      { ingredient: "table salt seasoning", grams: 1.1 },
    ],
  },
  "Mutton Biryani": {
    servingLabel: "1 bowl (360g)",
    totalGrams: 360,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 205 },
      { ingredient: "lamb/mutton cooked", grams: 105 },
      { ingredient: "onion cooked", grams: 28 },
      { ingredient: "ghee", grams: 20 },
      { ingredient: "table salt seasoning", grams: 1.7 },
    ],
  },
  "Mysore Masala Dosa": {
    servingLabel: "1 dosa with red chutney & masala (260g)",
    totalGrams: 260,
    ingredients: [
      { ingredient: "dosa/idli fermented batter", grams: 140 },
      { ingredient: "potato boiled", grams: 80 },
      { ingredient: "onion cooked", grams: 20 },
      { ingredient: "ghee", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.5 },
    ],
  },
  "Paneer Biryani": {
    servingLabel: "1 bowl (340g)",
    totalGrams: 340,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 205 },
      { ingredient: "paneer", grams: 85 },
      { ingredient: "onion cooked", grams: 30 },
      { ingredient: "ghee", grams: 18 },
      { ingredient: "table salt seasoning", grams: 1.6 },
    ],
  },
  "Paneer Butter Masala": {
    servingLabel: "1 bowl (270g)",
    totalGrams: 270,
    ingredients: [
      { ingredient: "paneer", grams: 120 },
      { ingredient: "tomato puree", grams: 80 },
      { ingredient: "butter", grams: 24 },
      { ingredient: "heavy cream", grams: 32 },
      { ingredient: "sugar/jaggery", grams: 4 },
      { ingredient: "table salt seasoning", grams: 1.4 },
    ],
  },
  "Paneer Tikka Salad": {
    servingLabel: "1 bowl (240g)",
    totalGrams: 240,
    ingredients: [
      { ingredient: "paneer", grams: 95 },
      { ingredient: "mixed vegetables cooked", grams: 115 },
      { ingredient: "onion cooked", grams: 20 },
      { ingredient: "vegetable cooking oil", grams: 8 },
      { ingredient: "table salt seasoning", grams: 1.0 },
    ],
  },
  "Pani Puri": {
    servingLabel: "6 puris with potato & water (160g)",
    totalGrams: 160,
    ingredients: [
      { ingredient: "refined wheat flour/bread", grams: 42 },
      { ingredient: "potato boiled", grams: 65 },
      { ingredient: "chickpeas cooked", grams: 40 },
      { ingredient: "vegetable cooking oil", grams: 11 },
      { ingredient: "table salt seasoning", grams: 1.5 },
    ],
  },
  "Pav Bhaji": {
    servingLabel: "2 pavs + bhaji bowl (320g)",
    totalGrams: 320,
    ingredients: [
      { ingredient: "refined wheat flour/bread", grams: 90 },
      { ingredient: "potato boiled", grams: 95 },
      { ingredient: "mixed vegetables cooked", grams: 75 },
      { ingredient: "tomato puree", grams: 35 },
      { ingredient: "butter", grams: 22 },
      { ingredient: "table salt seasoning", grams: 1.6 },
    ],
  },
  "Peanut Chikki": {
    servingLabel: "2 bars (60g)",
    totalGrams: 60,
    ingredients: [
      { ingredient: "peanuts roasted", grams: 36 },
      { ingredient: "sugar/jaggery", grams: 24 },
    ],
  },
  "Prawn Curry": {
    servingLabel: "1 bowl (260g)",
    totalGrams: 260,
    ingredients: [
      { ingredient: "shrimp/prawn cooked", grams: 135 },
      { ingredient: "onion cooked", grams: 55 },
      { ingredient: "tomato puree", grams: 52 },
      { ingredient: "vegetable cooking oil", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.4 },
    ],
  },
  "Quinoa Salad": {
    servingLabel: "1 bowl (240g)",
    totalGrams: 240,
    ingredients: [
      { ingredient: "quinoa cooked", grams: 130 },
      { ingredient: "mixed vegetables cooked", grams: 85 },
      { ingredient: "chickpeas cooked", grams: 15 },
      { ingredient: "vegetable cooking oil", grams: 8 },
      { ingredient: "table salt seasoning", grams: 0.9 },
    ],
  },
  Rasmalai: {
    servingLabel: "2 pieces with milk (140g)",
    totalGrams: 140,
    ingredients: [
      { ingredient: "paneer", grams: 48 },
      { ingredient: "whole milk", grams: 70 },
      { ingredient: "sugar/jaggery", grams: 22 },
    ],
  },
  "Rava Upma": {
    servingLabel: "1 bowl (220g)",
    totalGrams: 220,
    ingredients: [
      { ingredient: "semolina (rava/sooji)", grams: 120 },
      { ingredient: "mixed vegetables cooked", grams: 45 },
      { ingredient: "onion cooked", grams: 20 },
      { ingredient: "peanuts roasted", grams: 10 },
      { ingredient: "ghee", grams: 12 },
      { ingredient: "table salt seasoning", grams: 1.2 },
    ],
  },
  "Rogan Josh": {
    servingLabel: "1 bowl (270g)",
    totalGrams: 270,
    ingredients: [
      { ingredient: "lamb/mutton cooked", grams: 145 },
      { ingredient: "onion cooked", grams: 55 },
      { ingredient: "tomato puree", grams: 45 },
      { ingredient: "ghee", grams: 22 },
      { ingredient: "table salt seasoning", grams: 1.5 },
    ],
  },
  "Schezwan Fried Rice": {
    servingLabel: "1 plate (300g)",
    totalGrams: 300,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 205 },
      { ingredient: "mixed vegetables cooked", grams: 60 },
      { ingredient: "onion cooked", grams: 18 },
      { ingredient: "vegetable cooking oil", grams: 15 },
      { ingredient: "table salt seasoning", grams: 2.0 },
    ],
  },
  "Sprouts Chaat": {
    servingLabel: "1 bowl (180g)",
    totalGrams: 180,
    ingredients: [
      { ingredient: "mung bean sprouts", grams: 115 },
      { ingredient: "potato boiled", grams: 35 },
      { ingredient: "onion cooked", grams: 20 },
      { ingredient: "peanuts roasted", grams: 8 },
      { ingredient: "table salt seasoning", grams: 1.1 },
    ],
  },
  "Vada Pav": {
    servingLabel: "1 piece (140g)",
    totalGrams: 140,
    ingredients: [
      { ingredient: "refined wheat flour/bread", grams: 60 },
      { ingredient: "potato boiled", grams: 62 },
      { ingredient: "vegetable cooking oil", grams: 16 },
      { ingredient: "table salt seasoning", grams: 1.2 },
    ],
  },
  "Veg Dum Biryani": {
    servingLabel: "1 bowl (330g)",
    totalGrams: 330,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 205 },
      { ingredient: "mixed vegetables cooked", grams: 80 },
      { ingredient: "onion cooked", grams: 28 },
      { ingredient: "ghee", grams: 15 },
      { ingredient: "table salt seasoning", grams: 1.5 },
    ],
  },
  "Veg Hakka Noodles": {
    servingLabel: "1 plate (290g)",
    totalGrams: 290,
    ingredients: [
      { ingredient: "cooked wheat noodles", grams: 195 },
      { ingredient: "mixed vegetables cooked", grams: 62 },
      { ingredient: "onion cooked", grams: 18 },
      { ingredient: "vegetable cooking oil", grams: 13 },
      { ingredient: "table salt seasoning", grams: 1.8 },
    ],
  },
  "Veg Manchurian": {
    servingLabel: "1 plate (240g)",
    totalGrams: 240,
    ingredients: [
      { ingredient: "mixed vegetables cooked", grams: 140 },
      { ingredient: "refined wheat flour/bread", grams: 48 },
      { ingredient: "onion cooked", grams: 30 },
      { ingredient: "vegetable cooking oil", grams: 18 },
      { ingredient: "sugar/jaggery", grams: 3 },
      { ingredient: "table salt seasoning", grams: 1.9 },
    ],
  },
  "Veg Thali (Coastal)": {
    servingLabel: "1 coastal veg thali platter (420g)",
    totalGrams: 420,
    ingredients: [
      { ingredient: "cooked basmati rice", grams: 185 },
      { ingredient: "cooked black urad/lentil dal", grams: 105 },
      { ingredient: "mixed vegetables cooked", grams: 95 },
      { ingredient: "onion cooked", grams: 20 },
      { ingredient: "ghee", grams: 12 },
      { ingredient: "table salt seasoning", grams: 2.1 },
    ],
  },
};

const PORTION_SCALE_BY_SUFFIX: Record<string, number | undefined> = {
  regular: 1.0,
  large: 1.3,
  combo: 1.35,
  special: 1.15,
  mini: 0.7,
  small: 0.7,
  half: 0.6,
};

function selectCategoryFallbackSpec(baseName: string): {
  categoryLabel: string;
  recipe: { servingLabel: string; totalGrams: number; ingredients: RecipeIngredientSpec[] };
} {
  const lower = baseName.toLowerCase();
  if (/biryani|pulao|rice|khichdi/.test(lower)) {
    return {
      categoryLabel: "rice_platter",
      recipe: INDIAN_DISH_RECIPES["Veg Dum Biryani"],
    };
  }
  if (/chicken|mutton|lamb|fish|prawn|crab|egg/.test(lower)) {
    return {
      categoryLabel: "nonveg_entree",
      recipe: INDIAN_DISH_RECIPES["Chettinad Chicken"],
    };
  }
  if (/noodle|manchurian/.test(lower)) {
    return {
      categoryLabel: "indo_chinese",
      recipe: INDIAN_DISH_RECIPES["Veg Hakka Noodles"],
    };
  }
  if (/brownie|jamun|rasmalai|custard|chikki|halwa|sweet/.test(lower)) {
    return {
      categoryLabel: "dessert",
      recipe: INDIAN_DISH_RECIPES["Gulab Jamun"],
    };
  }
  if (/salad|bowl|quinoa|sprout/.test(lower)) {
    return {
      categoryLabel: "healthy_bowl",
      recipe: INDIAN_DISH_RECIPES["Quinoa Salad"],
    };
  }
  if (/dosa|idli|vada|upma|chaat|puri|pav|dabeli/.test(lower)) {
    return {
      categoryLabel: "tiffin_snack",
      recipe: INDIAN_DISH_RECIPES["Masala Dosa"],
    };
  }
  return {
    categoryLabel: "indian_curry_entree",
    recipe: INDIAN_DISH_RECIPES["Kadai Paneer"],
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Estimates nutrition from explicit recipe ingredient weights and USDA/ICMR per-100g densities.
 * For combos, specials, thalis, or dishes lacking direct recipe weights, uses a documented
 * dish-category & serving-size estimation method flagged internally as LOW confidence for review.
 */
export async function estimateIndianDishNutrition(
  dishName: string,
  usdaClient?: UsdaFoodDataClient | null
): Promise<RecipeNutritionEstimate> {
  const portionMatch = dishName.match(
    /\s*\((Regular|Large|Combo|Special|Mini|Small|Half)\)\s*$/i
  );
  const suffix = portionMatch?.[1]?.trim().toLowerCase() ?? "";
  const baseName = portionMatch
    ? dishName.slice(0, portionMatch.index).trim()
    : dishName.trim();

  let isCategoryFallback = false;
  let fallbackCategoryLabel = "";
  let recipe =
    INDIAN_DISH_RECIPES[baseName] ??
    INDIAN_DISH_RECIPES[baseName.replace(/\s*\([^)]+\)\s*$/g, "").trim()];

  if (!recipe) {
    isCategoryFallback = true;
    const cat = selectCategoryFallbackSpec(baseName);
    fallbackCategoryLabel = cat.categoryLabel;
    recipe = cat.recipe;
  }

  const isComboOrSpecial = suffix === "combo" || suffix === "special";
  const isThali = baseName.toLowerCase().includes("thali");
  const scale = suffix ? (PORTION_SCALE_BY_SUFFIX[suffix] ?? 1.0) : 1.0;

  let caloriesKcal = 0;
  let proteinGrams = 0;
  let carbohydrateGrams = 0;
  let fatGrams = 0;
  let saturatedFatGrams = 0;
  let fiberGrams = 0;
  let sugarGrams = 0;
  let sodiumMg = 0;
  let usedLiveUsda = false;
  const refs = new Set<string>();
  const ingredientNames: string[] = [];

  for (const item of recipe.ingredients) {
    let comp = usdaClient?.getCached(item.ingredient) ?? null;
    if (!comp && usdaClient?.isConfigured()) {
      comp = await usdaClient.lookupIngredientPer100g(item.ingredient);
    }
    if (comp) {
      usedLiveUsda = true;
    } else {
      comp = STANDARD_INGREDIENT_COMPOSITION_PER_100G[item.ingredient];
    }

    if (!comp) {
      throw new Error(
        `Missing ingredient composition specification for ${item.ingredient}`
      );
    }

    const scaledGrams = item.grams * scale;
    const factor = scaledGrams / 100;
    caloriesKcal += comp.caloriesKcal * factor;
    proteinGrams += comp.proteinGrams * factor;
    carbohydrateGrams += comp.carbohydrateGrams * factor;
    fatGrams += comp.fatGrams * factor;
    saturatedFatGrams += comp.saturatedFatGrams * factor;
    fiberGrams += comp.fiberGrams * factor;
    sugarGrams += comp.sugarGrams * factor;
    sodiumMg += comp.sodiumMg * factor;

    refs.add(comp.sourceReference);
    ingredientNames.push(`${item.ingredient} (${Math.round(scaledGrams)}g)`);
  }

  const totalServingGrams = round2(recipe.totalGrams * scale);
  const servingLabel =
    scale === 1
      ? recipe.servingLabel
      : suffix === "combo"
        ? `Combo platter estimate (~${Math.round(totalServingGrams)}g)`
        : suffix === "special"
          ? `Special portion estimate (~${Math.round(totalServingGrams)}g)`
          : `${suffix.charAt(0).toUpperCase() + suffix.slice(1)} portion (${Math.round(totalServingGrams)}g)`;

  const requiresManualReview =
    isCategoryFallback || isComboOrSpecial || isThali;
  const confidenceLevel: "HIGH" | "MEDIUM" | "LOW" = requiresManualReview
    ? "LOW"
    : "MEDIUM";
  const confidenceScore = isCategoryFallback
    ? 0.4
    : suffix === "combo"
      ? 0.48
      : isThali || suffix === "special"
        ? 0.58
        : usedLiveUsda
          ? 0.85
          : 0.78;

  const estimationMethod = isCategoryFallback
    ? `DISH_CATEGORY_FALLBACK_${fallbackCategoryLabel.toUpperCase()}`
    : suffix === "combo"
      ? "DISH_CATEGORY_COMBO_ESTIMATE"
      : suffix === "special"
        ? "DISH_CATEGORY_SPECIAL_ESTIMATE"
        : isThali
          ? "DISH_CATEGORY_THALI_ESTIMATE"
          : usedLiveUsda
            ? "USDA_FDC_RECIPE_COMPOSITION"
            : "RECIPE_INGREDIENT_COMPOSITION_V1";

  return {
    available: true,
    verificationStatus: "ESTIMATED",
    servingSize: totalServingGrams,
    servingUnit: "g",
    servingLabel,
    caloriesKcal: round2(caloriesKcal),
    proteinGrams: round2(proteinGrams),
    carbohydrateGrams: round2(carbohydrateGrams),
    fatGrams: round2(fatGrams),
    saturatedFatGrams: round2(saturatedFatGrams),
    fiberGrams: round2(fiberGrams),
    sugarGrams: round2(sugarGrams),
    sodiumMg: round2(sodiumMg),
    ingredients: ingredientNames,
    dataSource: usedLiveUsda
      ? "USDA FoodData Central API + Recipe Composition"
      : isCategoryFallback || isComboOrSpecial || isThali
        ? "Documented Dish-Category & USDA SR Legacy Composition Estimate"
        : "USDA SR Legacy / ICMR-NIN Ingredient Composition",
    sourceReference: isCategoryFallback
      ? `Category (${fallbackCategoryLabel}): ${[...refs].slice(0, 3).join("; ")}`
      : [...refs].slice(0, 5).join("; "),
    estimationMethod,
    confidenceLevel,
    confidenceScore,
    requiresManualReview,
    mealTypes: classifyDishMealTypes(baseName),
  };
}
