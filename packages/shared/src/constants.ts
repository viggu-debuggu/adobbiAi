export const SUPPORTED_DIETS = [
  "veg",
  "jain",
  "eggetarian",
  "nonveg",
] as const;
export type DietPreference = (typeof SUPPORTED_DIETS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const ALLERGEN_CATEGORIES = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type AllergenCategory = (typeof ALLERGEN_CATEGORIES)[number];

export const ALLERGEN_ALIAS_MAP: Record<string, AllergenCategory> = {
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  butter: "dairy",
  ghee: "dairy",
  egg: "egg",
  eggs: "egg",
  gluten: "gluten",
  wheat: "gluten",
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  shellfish: "shellfish",
  shellfishes: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  "tree-nut": "tree_nut",
  "tree-nuts": "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
};

export function normalizeAllergenName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (cleaned in ALLERGEN_ALIAS_MAP) {
    return ALLERGEN_ALIAS_MAP[cleaned];
  }
  const underscored = cleaned.replace(/[\s-]+/g, "_");
  if (underscored in ALLERGEN_ALIAS_MAP) {
    return ALLERGEN_ALIAS_MAP[underscored];
  }
  return cleaned;
}

export function normalizeAllergenList(rawList: string[]): string[] {
  const seen = new Set<string>();
  for (const item of rawList) {
    const normalized = normalizeAllergenName(item);
    if (normalized.length > 0) {
      seen.add(normalized);
    }
  }
  return [...seen];
}

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
] as const;
export type SupportedCity = (typeof CITIES)[number];

export const ORDER_STATUSES = [
  "PLACED",
  "CONFIRMED",
  "ACCEPTED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const EXACT_MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;
export type McpToolName = (typeof EXACT_MCP_TOOL_NAMES)[number];
