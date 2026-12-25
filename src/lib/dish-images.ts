export const DISH_FALLBACK_IMAGE_URL = "/images/dishes/fallback.jpg";

/**
 * Normalizes a catalog dish name by stripping size/bundle suffixes such as
 * "(Combo)", "(Large)", "(Regular)", or "(Special)" while keeping meaningful
 * descriptors like "Veg Thali (Coastal)".
 */
export function normalizeDishBaseName(name: string): string {
  return name
    .replace(/\s*\((?:Combo|Large|Regular|Special)\)\s*$/i, "")
    .trim();
}

export function dishNameToSlug(name: string): string {
  return normalizeDishBaseName(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const KNOWN_DISH_IMAGE_SLUGS = new Set<string>([
  "aloo-paratha",
  "bhel-puri",
  "butter-chicken",
  "chettinad-chicken",
  "chicken-kathi-roll",
  "chilli-paneer",
  "chocolate-brownie",
  "chole-bhature",
  "crab-masala",
  "dabeli",
  "dal-makhani",
  "egg-biryani",
  "egg-fried-rice",
  "fish-fry",
  "grilled-chicken-bowl",
  "gulab-jamun",
  "hyderabadi-chicken-biryani",
  "idli-sambar",
  "jeera-rice",
  "kadai-paneer",
  "kung-pao-chicken",
  "lemon-rice",
  "masala-dosa",
  "medu-vada",
  "millet-khichdi",
  "mutton-biryani",
  "mysore-masala-dosa",
  "paneer-butter-masala",
  "paneer-tikka-salad",
  "pani-puri",
  "pav-bhaji",
  "peanut-chikki",
  "prawn-curry",
  "quinoa-salad",
  "rasmalai",
  "rava-upma",
  "rogan-josh",
  "schezwan-fried-rice",
  "sprouts-chaat",
  "vada-pav",
  "veg-dum-biryani",
  "veg-hakka-noodles",
  "veg-manchurian",
  "veg-thali-coastal",
]);

/**
 * Resolves the persisted local food photograph URL for a dish.
 * Prefers a persisted non-empty DB `imageUrl`, otherwise maps the normalized
 * base dish name to its verified `/images/dishes/<slug>.jpg` asset, or falls
 * back to `/images/dishes/fallback.jpg`.
 */
export function resolveDishImageUrl(
  dishName: string,
  persistedImageUrl?: string | null
): string {
  if (persistedImageUrl && persistedImageUrl.trim().length > 0) {
    return persistedImageUrl.trim();
  }
  const slug = dishNameToSlug(dishName);
  if (KNOWN_DISH_IMAGE_SLUGS.has(slug)) {
    return `/images/dishes/${slug}.jpg`;
  }
  return DISH_FALLBACK_IMAGE_URL;
}
